import {
    useEffect,
    useRef,
    useState,
    type DragEvent,
    type ReactNode,
} from "react";
import { Button, Menu } from "@mantine/core";
import { Check, Plus, TriangleAlert } from "lucide-react";
import type { PageInput, PageNode, QuestionNode } from "../../types";
import { READING_GROUP_REQUIRED } from "../../validation";
import { DRAG_TYPE, useEditor } from "../EditorContext";
import {
    addAnswerReference,
    addQuestion,
    addReadingGroup,
    hasEarlierQuestions,
    moveQuestion,
} from "../state/commands";
import { pageSelection } from "../state/editorState";
import {
    answerReference,
    layoutLabel,
    questionNodes,
    readingGroup,
    savingIssues,
} from "../state/selectors";
import AnswerReferenceView from "./AnswerReferenceView";
import QuestionView from "./QuestionView";
import ReadingCardView from "./ReadingCardView";
import SelectOverlay from "./SelectOverlay";
import styles from "./EditorCanvas.module.css";

type InsertOption = {
    label: string;
    hint: string;
    disabled?: boolean;
    insert: () => void;
};

function InsertGap({
    options,
    always = false,
}: {
    options: InsertOption[];
    always?: boolean;
}) {
    return (
        <Menu position="bottom" width={280} withinPortal>
            <div className={styles.gap} data-always={always || undefined}>
                <Menu.Target>
                    <Button
                        size="compact-xs"
                        radius="xl"
                        variant="outline"
                        leftSection={<Plus size={12} aria-hidden="true" />}
                    >
                        插入
                    </Button>
                </Menu.Target>
            </div>
            <Menu.Dropdown>
                {options.map(({ label, hint, disabled, insert }) => (
                    <Menu.Item key={label} disabled={disabled} onClick={insert}>
                        {label}
                        <small className={styles.menuHint}>{hint}</small>
                    </Menu.Item>
                ))}
            </Menu.Dropdown>
        </Menu>
    );
}

type DropSide = { nodeId: string; after: boolean };

function CanvasNode({
    page,
    node,
    name,
    summary,
    children,
}: {
    page: PageInput;
    node: PageNode;
    name: string;
    summary?: string;
    children: ReactNode;
}) {
    const { state, store, issues } = useEditor();
    const selected = state.selection.nodeId === node.id;
    const own = savingIssues(issues).filter(
        (issue) => issue.pageId === page.id && issue.nodeId === node.id
    );
    const ref = useRef<HTMLDivElement>(null);
    // Selection can come from the issue list or an insert, off screen.
    useEffect(() => {
        if (selected) ref.current?.scrollIntoView({ block: "nearest" });
    }, [selected]);

    return (
        <div
            ref={ref}
            className={styles.node}
            data-selected={selected || undefined}
            data-error={own.length > 0 || undefined}
        >
            {selected && <span className={styles.tag}>{name}</span>}
            <SelectOverlay
                label={`選取${name}${summary ? `：${summary}` : ""}`}
                selected={selected}
                onSelect={() =>
                    store.select({
                        pageId: page.id,
                        nodeId: node.id,
                        childId: null,
                    })
                }
            />
            {children}
            {own.length > 0 && (
                <p className={styles.nodeError}>
                    <TriangleAlert aria-hidden="true" />
                    {own[0].message}
                    {own.length > 1 && `（另有 ${own.length - 1} 項）`}
                </p>
            )}
        </div>
    );
}

function QuestionList({
    page,
    questions,
}: {
    page: PageInput;
    questions: QuestionNode[];
}) {
    const { state, run } = useEditor();
    const [draggedId, setDraggedId] = useState<string | null>(null);
    const [drop, setDrop] = useState<DropSide | null>(null);
    const row = page.presentation.layout.questions === "row";
    const draggable = !state.readOnly && questions.length > 1;

    const endDrag = () => {
        setDraggedId(null);
        setDrop(null);
    };
    const sideOf = (event: DragEvent, nodeId: string): DropSide => {
        const box = event.currentTarget.getBoundingClientRect();
        return {
            nodeId,
            after: row
                ? event.clientX >= box.left + box.width / 2
                : event.clientY >= box.top + box.height / 2,
        };
    };
    const onDrop = (event: DragEvent, nodeId: string) => {
        if (!draggedId) return;
        event.preventDefault();
        const { after } = sideOf(event, nodeId);
        const from = questions.findIndex(({ id }) => id === draggedId);
        let to =
            questions.findIndex(({ id }) => id === nodeId) + (after ? 1 : 0);
        if (from < to) to -= 1;
        run((current) => moveQuestion(current, page.id, draggedId, to));
        endDrag();
    };

    return (
        <div
            className={styles.questions}
            data-direction={page.presentation.layout.questions}
        >
            {questions.map((node, index) => (
                <div
                    key={node.id}
                    className={styles.question}
                    draggable={draggable}
                    data-dragging={draggedId === node.id || undefined}
                    data-drop={
                        drop?.nodeId === node.id && draggedId !== node.id
                            ? drop.after
                                ? "after"
                                : "before"
                            : undefined
                    }
                    onDragStart={(event) => {
                        setDraggedId(node.id);
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData(DRAG_TYPE, "item");
                    }}
                    // Entering a child also has to be accepted, or a quick drop is lost.
                    onDragEnter={(event) => {
                        if (draggedId) event.preventDefault();
                    }}
                    onDragOver={(event) => {
                        if (!draggedId) return;
                        event.preventDefault();
                        setDrop(sideOf(event, node.id));
                    }}
                    onDrop={(event) => onDrop(event, node.id)}
                    onDragEnd={endDrag}
                >
                    <CanvasNode
                        page={page}
                        node={node}
                        name={`題目 ${index + 1}`}
                    >
                        <QuestionView page={page} node={node} index={index} />
                    </CanvasNode>
                </div>
            ))}
        </div>
    );
}

type Props = {
    page: PageInput;
    index: number;
    onOpenIssues: () => void;
    onReferenceAdded: () => void;
};

export default function EditorCanvas({
    page,
    index,
    onOpenIssues,
    onReferenceAdded,
}: Props) {
    const { state, store, issues, run } = useEditor();
    const { readOnly } = state;
    const reading = readingGroup(page);
    const reference = answerReference(page);
    const questions = questionNodes(page);
    const issueCount = savingIssues(issues).length;
    const empty = !reference && questions.length === 0;

    const insertQuestion = (at?: number): InsertOption => ({
        label: "題目",
        hint: "新增一題",
        insert: () => run((current) => addQuestion(current, page.id, at)),
    });
    const canReference = hasEarlierQuestions(state.document, page.id);
    const insertReference: InsertOption = {
        label: "先前回答",
        hint: canReference
            ? "顯示學生在前面頁面的回答"
            : "前面的頁面沒有題目可以引用",
        disabled: !canReference,
        insert: () => {
            run((current) => addAnswerReference(current, page.id));
            onReferenceAdded();
        },
    };

    return (
        <div className={styles.canvas}>
            <div className={styles.toolbar}>
                <h2>
                    第 {index + 1} 頁 · {page.title.trim() || "（未命名）"}
                </h2>
                <span>{layoutLabel(page.presentation.layout)}</span>
                <Button
                    size="compact-sm"
                    variant="default"
                    className={issueCount ? styles.issuesButton : undefined}
                    leftSection={
                        issueCount ? (
                            <TriangleAlert size={14} aria-hidden="true" />
                        ) : (
                            <Check size={14} aria-hidden="true" />
                        )
                    }
                    onClick={onOpenIssues}
                >
                    {issueCount ? `${issueCount} 個問題` : "沒有問題"}
                </Button>
            </div>
            {/* A pointer shortcut for 「返回頁面設定」, which keyboards can reach. */}
            <div
                className={styles.surface}
                onClick={(event) => {
                    // Clicks inside the insert menu bubble here through its
                    // portal; only the background itself clears the selection.
                    const target = event.target as Element;
                    if (
                        event.currentTarget.contains(target) &&
                        !target.closest("button")
                    )
                        store.select(pageSelection(page.id));
                }}
            >
                <section className={styles.zone} data-zone="reading">
                    <h3>
                        閱讀區{" "}
                        <small>
                            圖文卡{READING_GROUP_REQUIRED ? "" : "（選填）"}
                            ：文字、圖片、模擬
                        </small>
                    </h3>
                    {reading ? (
                        <CanvasNode page={page} node={reading} name="圖文卡">
                            <ReadingCardView page={page} node={reading} />
                        </CanvasNode>
                    ) : (
                        <>
                            <p className={styles.empty}>
                                這頁沒有圖文卡。需要放文字、圖片或模擬時再新增。
                            </p>
                            {!readOnly && (
                                <InsertGap
                                    always
                                    options={[
                                        {
                                            label: "圖文卡",
                                            hint: "放文字、圖片或模擬，固定在最上方",
                                            insert: () =>
                                                run((current) =>
                                                    addReadingGroup(
                                                        current,
                                                        page.id
                                                    )
                                                ),
                                        },
                                    ]}
                                />
                            )}
                        </>
                    )}
                </section>
                <section className={styles.zone} data-zone="answer">
                    <h3>
                        題目區{" "}
                        <small>
                            先前回答（選填）與題目
                            {questions.length > 1 &&
                                !readOnly &&
                                "，可拖曳題目調整順序"}
                        </small>
                    </h3>
                    {!readOnly && !reference && (
                        <InsertGap
                            always={empty}
                            options={[insertReference, insertQuestion(0)]}
                        />
                    )}
                    {reference && (
                        <CanvasNode
                            page={page}
                            node={reference}
                            name="先前回答"
                        >
                            <AnswerReferenceView node={reference} />
                        </CanvasNode>
                    )}
                    {!readOnly && reference && (
                        <InsertGap
                            always={questions.length === 0}
                            options={[insertQuestion(0)]}
                        />
                    )}
                    {questions.length > 0 && (
                        <QuestionList page={page} questions={questions} />
                    )}
                    {!readOnly && questions.length > 0 && (
                        <InsertGap options={[insertQuestion()]} />
                    )}
                    {empty && (
                        <p className={styles.empty}>
                            還沒有先前回答或題目
                            {!readOnly && "，用上方的「插入」新增"}。
                        </p>
                    )}
                </section>
            </div>
        </div>
    );
}
