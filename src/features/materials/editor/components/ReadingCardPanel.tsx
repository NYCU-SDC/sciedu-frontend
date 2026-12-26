import { useId } from "react";
import { Badge, Button, Select } from "@mantine/core";
import { Plus } from "lucide-react";
import type {
    PageInput,
    ReadingChildNode,
    ReadingGroupNode,
    SimulationId,
} from "../../types";
import { LIMITS, READING_GROUP_REQUIRED } from "../../validation";
import { useEditor } from "../EditorContext";
import {
    addChild,
    deleteChild,
    deleteNode,
    moveChild,
    setText,
    updateChild,
} from "../state/commands";
import type { EditorState, Selection } from "../state/editorState";
import {
    excerpt,
    resourceIdOf,
    savingIssues,
    SIMULATION_LABELS,
} from "../state/selectors";
import ImageEditor from "./ImageEditor";
import InfoTip from "./InfoTip";
import ItemActions from "./ItemActions";
import MarkdownEditor from "./MarkdownEditor";
import { Controls, FieldLabel, Messages, SelectedHeading } from "./PanelParts";
import styles from "./EditorPanel.module.css";

const KINDS: Record<ReadingChildNode["kind"], string> = {
    text: "文字",
    image: "圖片",
    simulation: "模擬",
};

function childSummary(
    state: EditorState,
    page: PageInput,
    child: ReadingChildNode
): string {
    if (child.kind === "simulation")
        return SIMULATION_LABELS[child.simulationId];
    const resourceId = resourceIdOf(page, child.blockId) ?? "";
    if (child.kind === "text")
        return (
            excerpt((state.texts[resourceId] ?? "").replace(/[#*]/g, "")) ||
            "（空白）"
        );
    const media = state.media[resourceId];
    switch (media?.status) {
        case "missing":
            return "尚未選擇";
        case "uploading":
            return "上傳中⋯";
        case "failed":
            return "上傳失敗";
        case "unsupported":
            return "檔案不符";
        default:
            return excerpt(child.alt) || media?.fileName || "圖片";
    }
}

function ChildEditor({
    page,
    child,
    at,
}: {
    page: PageInput;
    child: ReadingChildNode;
    at: Selection;
}) {
    const { state, issues, run } = useEditor();
    const id = useId();
    const own = issues.filter((issue) => issue.childId === child.id);

    switch (child.kind) {
        case "text":
            return (
                <div>
                    <FieldLabel htmlFor={id}>文字內容</FieldLabel>
                    <MarkdownEditor
                        id={id}
                        value={
                            state.texts[
                                resourceIdOf(page, child.blockId) ?? ""
                            ] ?? ""
                        }
                        invalid={own.length > 0}
                        onChange={(content) =>
                            run((current) => setText(current, at, content))
                        }
                    />
                    <Messages issues={own} />
                </div>
            );
        case "image":
            return (
                <ImageEditor page={page} child={child} at={at} issues={own} />
            );
        case "simulation":
            return (
                <div>
                    <FieldLabel
                        htmlFor={id}
                        info="模擬的說明由系統內建，不需要另外填寫。"
                    >
                        選擇模擬
                    </FieldLabel>
                    <Select
                        id={id}
                        allowDeselect={false}
                        disabled={state.readOnly}
                        data={Object.entries(SIMULATION_LABELS).map(
                            ([value, label]) => ({
                                value: value as SimulationId,
                                label: `${label}（${value}）`,
                            })
                        )}
                        value={child.simulationId}
                        onChange={(simulationId) =>
                            simulationId &&
                            run((current) =>
                                updateChild(current, at, { simulationId })
                            )
                        }
                    />
                    <Messages issues={own} />
                </div>
            );
    }
}

export default function ReadingCardPanel({
    page,
    node,
}: {
    page: PageInput;
    node: ReadingGroupNode;
}) {
    const { state, store, issues, run, confirm } = useEditor();
    const { children } = node;
    const select = (childId: string): Selection => ({
        pageId: page.id,
        nodeId: node.id,
        childId,
    });
    const selected = children.find(({ id }) => id === state.selection.childId);
    const invalid = new Set(savingIssues(issues).map((issue) => issue.childId));
    const cardIssues = savingIssues(issues).filter(
        (issue) => issue.nodeId === node.id && issue.childId === null
    );
    const textCount = children.filter(({ kind }) => kind === "text").length;
    const simulationFull =
        children.filter(({ kind }) => kind === "simulation").length >=
        LIMITS.readingSimulations;
    const firstVisual = children.findIndex(({ kind }) => kind !== "text");
    const splitReorders =
        page.presentation.layout.reading === "split" &&
        firstVisual >= 0 &&
        children.slice(firstVisual).some(({ kind }) => kind === "text");

    const askDelete = () =>
        confirm({
            title: "刪除圖文卡",
            confirmLabel: "刪除",
            body: (
                <>
                    <p>
                        圖文卡裡的文字、圖片和模擬會一起刪除，這頁只剩題目區。之後需要時可以再新增。
                    </p>
                    {READING_GROUP_REQUIRED && (
                        <p>
                            目前規定有內容的頁面都要有圖文卡。刪除後，整份教材要等這頁補回圖文卡才能儲存。
                        </p>
                    )}
                </>
            ),
            onConfirm: () =>
                run((current) => deleteNode(current, page.id, node.id)),
        });

    return (
        <div className={styles.panel}>
            <SelectedHeading title="圖文卡" note="閱讀區 · 本頁第 1 個內容" />
            <Messages issues={cardIssues} />
            <Controls>
                <section className={styles.section}>
                    <h3>
                        卡片內容
                        <InfoTip about="卡片內容">
                            至少要有一段文字；圖片和模擬可以不放。上下排列時照這裡的順序顯示；左右分欄時文字在左、圖片和模擬在右。排法在「頁面設定」的版型。
                        </InfoTip>
                    </h3>
                    <ol className={styles.list}>
                        {children.map((child, index) => (
                            <li
                                key={child.id}
                                className={styles.item}
                                data-active={child === selected || undefined}
                                data-error={invalid.has(child.id) || undefined}
                            >
                                <button
                                    type="button"
                                    className={styles.itemSelect}
                                    aria-pressed={child === selected}
                                    onClick={() =>
                                        store.select(select(child.id))
                                    }
                                >
                                    <Badge
                                        className={styles.kind}
                                        size="sm"
                                        variant="light"
                                        color={
                                            invalid.has(child.id)
                                                ? "red"
                                                : undefined
                                        }
                                    >
                                        {KINDS[child.kind]}
                                    </Badge>
                                    <span>
                                        {childSummary(state, page, child)}
                                    </span>
                                </button>
                                <ItemActions
                                    name={`第 ${index + 1} 項`}
                                    index={index}
                                    count={children.length}
                                    onMove={(to) =>
                                        run((current) =>
                                            moveChild(
                                                current,
                                                select(child.id),
                                                to
                                            )
                                        )
                                    }
                                    onDelete={() =>
                                        run((current) =>
                                            deleteChild(
                                                current,
                                                select(child.id)
                                            )
                                        )
                                    }
                                    deleteBlocked={
                                        child.kind === "text" && textCount === 1
                                            ? "圖文卡至少要有一段文字"
                                            : undefined
                                    }
                                />
                            </li>
                        ))}
                    </ol>
                    <div className={styles.row}>
                        {(["text", "image", "simulation"] as const).map(
                            (kind) => (
                                <Button
                                    key={kind}
                                    size="compact-sm"
                                    variant="default"
                                    disabled={
                                        kind === "simulation" && simulationFull
                                    }
                                    leftSection={
                                        <Plus size={14} aria-hidden="true" />
                                    }
                                    onClick={() =>
                                        run((current) =>
                                            addChild(
                                                current,
                                                page.id,
                                                node.id,
                                                kind
                                            )
                                        )
                                    }
                                >
                                    {KINDS[kind]}
                                </Button>
                            )
                        )}
                    </div>
                    {splitReorders && (
                        <p className={styles.hint}>
                            目前是左右分欄：文字集中在左邊，圖片和模擬集中在右邊。要讓圖文交錯，請到「頁面設定」改成上下排列。
                        </p>
                    )}
                    {simulationFull && (
                        <p className={styles.hint}>
                            {`一張圖文卡最多 ${LIMITS.readingSimulations} 個模擬。`}
                        </p>
                    )}
                </section>
                <section className={styles.section}>
                    {selected ? (
                        <>
                            <h3>{KINDS[selected.kind]}</h3>
                            <ChildEditor
                                key={selected.id}
                                page={page}
                                child={selected}
                                at={select(selected.id)}
                            />
                        </>
                    ) : (
                        <p className={styles.hint}>點選上方項目來編輯內容。</p>
                    )}
                </section>
                <section className={styles.section}>
                    <div>
                        <Button
                            size="xs"
                            variant="outline"
                            color="red"
                            onClick={askDelete}
                        >
                            刪除圖文卡
                        </Button>
                    </div>
                </section>
            </Controls>
        </div>
    );
}
