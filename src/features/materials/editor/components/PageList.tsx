import { useState, type DragEvent } from "react";
import { Button } from "@mantine/core";
import { GripVertical, MessageCircle, Plus } from "lucide-react";
import { DRAG_TYPE, useEditor } from "../EditorContext";
import { addPage, deletePage, movePage } from "../state/commands";
import { pageSelection } from "../state/editorState";
import {
    layoutLabel,
    questionNodes,
    referencesTo,
    savingIssues,
} from "../state/selectors";
import ItemActions from "./ItemActions";
import styles from "./PageList.module.css";

type Drop = { pageId: string; after: boolean };

export default function PageList() {
    const { state, store, issues, run, confirm } = useEditor();
    const { document, selection, readOnly } = state;
    const { pages } = document;
    const [draggedId, setDraggedId] = useState<string | null>(null);
    const [drop, setDrop] = useState<Drop | null>(null);
    const blocking = savingIssues(issues);

    const endDrag = () => {
        setDraggedId(null);
        setDrop(null);
    };

    const dropTarget = (event: DragEvent, pageId: string): Drop => {
        const box = event.currentTarget.getBoundingClientRect();
        return { pageId, after: event.clientY >= box.top + box.height / 2 };
    };

    const onDrop = (event: DragEvent, pageId: string) => {
        if (!draggedId) return;
        event.preventDefault();
        const { after } = dropTarget(event, pageId);
        const from = pages.findIndex(({ id }) => id === draggedId);
        let to = pages.findIndex(({ id }) => id === pageId) + (after ? 1 : 0);
        if (from < to) to -= 1;
        run((current) => movePage(current, draggedId, to));
        endDrag();
    };

    const askDelete = (pageId: string, index: number) => {
        const page = pages[index];
        const references = referencesTo(
            document,
            (reference) => reference.pageId === pageId
        ).length;
        confirm({
            title: "刪除頁面",
            confirmLabel: "刪除",
            body: (
                <>
                    <p>
                        確定要刪除第 {index + 1} 頁「
                        {page.title || "（未命名）"}
                        」？頁面上的圖文卡、先前回答與{" "}
                        {questionNodes(page).length} 題會一起刪除。
                    </p>
                    {references > 0 && (
                        <p>
                            其他頁有 {references}{" "}
                            處先前回答引用這頁的題目，刪除後會一併移除這些引用。
                        </p>
                    )}
                </>
            ),
            onConfirm: () => run((current) => deletePage(current, pageId)),
        });
    };

    return (
        <nav className={styles.pages} aria-label="頁面">
            <h2>
                頁面 <small>共 {pages.length} 頁</small>
            </h2>
            <ol>
                {pages.map((page, index) => {
                    const count = blocking.filter(
                        (issue) => issue.pageId === page.id
                    ).length;
                    const title = page.title.trim() || "（未命名）";
                    const name = `第 ${index + 1} 頁`;
                    const active = page.id === selection.pageId;
                    return (
                        <li
                            key={page.id}
                            className={styles.page}
                            data-active={active || undefined}
                            data-dragging={page.id === draggedId || undefined}
                            data-drop={
                                drop?.pageId === page.id &&
                                draggedId !== page.id
                                    ? drop.after
                                        ? "after"
                                        : "before"
                                    : undefined
                            }
                            draggable={!readOnly}
                            onDragStart={(event) => {
                                setDraggedId(page.id);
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
                                setDrop(dropTarget(event, page.id));
                            }}
                            onDrop={(event) => onDrop(event, page.id)}
                            onDragEnd={endDrag}
                        >
                            {!readOnly && (
                                <GripVertical
                                    className={styles.grip}
                                    aria-hidden="true"
                                />
                            )}
                            <button
                                type="button"
                                className={styles.select}
                                aria-current={active ? "page" : undefined}
                                onClick={() =>
                                    store.select(pageSelection(page.id))
                                }
                            >
                                <span className={styles.number}>
                                    {index + 1}
                                </span>
                                <span className={styles.text}>
                                    <span className={styles.title}>
                                        <span>{title}</span>
                                        {page.presentation.chatEnabled && (
                                            <MessageCircle
                                                role="img"
                                                aria-label="已開啟 LLM 聊天"
                                            />
                                        )}
                                    </span>
                                    <span className={styles.meta}>
                                        {layoutLabel(page.presentation.layout)}{" "}
                                        · {questionNodes(page).length} 題
                                    </span>
                                </span>
                                {count > 0 && (
                                    <span
                                        className={styles.badge}
                                        aria-label={`${count} 個問題`}
                                    >
                                        {count}
                                    </span>
                                )}
                            </button>
                            {!readOnly && (
                                <span className={styles.actions}>
                                    <ItemActions
                                        name={name}
                                        index={index}
                                        count={pages.length}
                                        onMove={(to) =>
                                            run((current) =>
                                                movePage(current, page.id, to)
                                            )
                                        }
                                        onDelete={() =>
                                            askDelete(page.id, index)
                                        }
                                        deleteBlocked={
                                            pages.length === 1
                                                ? "教材至少要有一頁"
                                                : undefined
                                        }
                                    />
                                </span>
                            )}
                        </li>
                    );
                })}
            </ol>
            {!readOnly && (
                <Button
                    variant="default"
                    className={styles.add}
                    leftSection={<Plus size={16} aria-hidden="true" />}
                    onClick={() => run(addPage)}
                >
                    新增頁面
                </Button>
            )}
        </nav>
    );
}
