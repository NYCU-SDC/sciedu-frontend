import { Alert, Badge, Drawer } from "@mantine/core";
import { Check, ChevronRight } from "lucide-react";
import type { PageInput } from "../../types";
import { useEditor } from "../EditorContext";
import { findNode, questionNodes, type EditorIssue } from "../state/selectors";
import styles from "./IssueDrawer.module.css";

function place(page: PageInput | undefined, issue: EditorIssue): string {
    if (!page) return "教材資訊";
    const node = findNode(page, issue.nodeId);
    switch (node?.kind) {
        case "reading-group":
            return "圖文卡";
        case "answer-reference":
            return "先前回答";
        case "question":
            return `題目 ${questionNodes(page).indexOf(node) + 1}`;
        default:
            return "頁面設定";
    }
}

function IssueGroup({
    title,
    page,
    issues,
    onSelect,
}: {
    title: string;
    page?: PageInput;
    issues: EditorIssue[];
    onSelect: (issue: EditorIssue) => void;
}) {
    if (issues.length === 0) return null;
    return (
        <section className={styles.group}>
            <h3>{title}</h3>
            <ul>
                {issues.map((issue) => (
                    <li key={`${issue.path} ${issue.code}`}>
                        <button type="button" onClick={() => onSelect(issue)}>
                            <span className={styles.message}>
                                {issue.severity === "incomplete" && (
                                    <Badge
                                        size="sm"
                                        variant="light"
                                        color="yellow"
                                    >
                                        未完成
                                    </Badge>
                                )}
                                {issue.severity === "publish" && (
                                    <Badge
                                        size="sm"
                                        variant="light"
                                        color="gray"
                                    >
                                        發布時檢查
                                    </Badge>
                                )}
                                {issue.message}
                            </span>
                            <span className={styles.place}>
                                {place(page, issue)}
                                <ChevronRight aria-hidden="true" />
                            </span>
                        </button>
                    </li>
                ))}
            </ul>
        </section>
    );
}

/** Stays open while the author works through the list. */
export default function IssueDrawer({
    opened,
    blocked,
    onClose,
    onOpenInfo,
}: {
    opened: boolean;
    /** What the author tried to do that these issues prevent. */
    blocked?: "發布" | "預覽";
    onClose: () => void;
    onOpenInfo: () => void;
}) {
    const { state, store, issues } = useEditor();
    const { pages } = state.document;
    const select = ({ pageId, nodeId, childId }: EditorIssue) => {
        if (pageId) store.select({ pageId, nodeId, childId });
        else onOpenInfo();
    };

    return (
        <Drawer
            opened={opened}
            onClose={onClose}
            title="問題清單"
            position="right"
            size={400}
            withOverlay={false}
            lockScroll={false}
            trapFocus={false}
            closeOnClickOutside={false}
            closeButtonProps={{ "aria-label": "關閉問題清單" }}
            classNames={{ content: styles.drawer, title: styles.title }}
        >
            {blocked && issues.length > 0 && (
                <Alert color="red" radius="md" mb="sm" role="alert">
                    {blocked}前請先修正以下問題。
                </Alert>
            )}
            <p className={styles.hint}>點選問題會跳到對應的頁面與內容。</p>
            {issues.length === 0 && (
                <Badge
                    variant="light"
                    leftSection={<Check size={12} aria-hidden="true" />}
                >
                    沒有問題
                </Badge>
            )}
            <IssueGroup
                title="整份教材"
                issues={issues.filter((issue) => issue.pageId === null)}
                onSelect={select}
            />
            {pages.map((page, index) => (
                <IssueGroup
                    key={page.id}
                    title={`第 ${index + 1} 頁 · ${page.title.trim() || "（未命名）"}`}
                    page={page}
                    issues={issues.filter((issue) => issue.pageId === page.id)}
                    onSelect={select}
                />
            ))}
        </Drawer>
    );
}
