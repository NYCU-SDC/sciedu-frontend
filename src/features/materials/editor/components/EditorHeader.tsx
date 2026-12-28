import { ActionIcon, Button, Loader } from "@mantine/core";
import { ArrowLeft, Eye } from "lucide-react";
import type { CourseStatus } from "../../types";
import { useEditor } from "../EditorContext";
import { saveStatus } from "../state/selectors";
import styles from "./EditorHeader.module.css";

const STATUS_LABELS: Record<CourseStatus, string> = {
    DRAFT: "草稿",
    PUBLISHED: "已發布",
    ARCHIVED: "已封存",
};

type Props = {
    onBack: () => void;
    onOpenInfo: () => void;
    onPreview: () => void;
    onPublish: () => void;
};

export default function EditorHeader({
    onBack,
    onOpenInfo,
    onPreview,
    onPublish,
}: Props) {
    const { state, issues } = useEditor();
    const { document, readOnly } = state;
    const status = saveStatus(state, issues);

    return (
        <header className={styles.header}>
            <ActionIcon
                variant="subtle"
                color="gray"
                aria-label="返回教材列表"
                onClick={onBack}
            >
                <ArrowLeft size={18} aria-hidden="true" />
            </ActionIcon>
            <div className={styles.title}>
                <h1>{document.title || "（未命名教材）"}</h1>
                <span>
                    {document.code || "（沒有代碼）"} ·{" "}
                    {STATUS_LABELS[state.status]}
                </span>
            </div>
            <Button variant="default" size="xs" onClick={onOpenInfo}>
                教材資訊
            </Button>
            <div className={styles.actions}>
                {readOnly ? (
                    <span className={styles.status}>唯讀</span>
                ) : (
                    <span
                        className={styles.status}
                        data-tone={status.tone}
                        role="status"
                        title={
                            state.saveProblem?.kind === "retrying"
                                ? state.saveProblem.message
                                : undefined
                        }
                    >
                        {status.tone === "saving" ? (
                            <Loader size={12} color="orange" />
                        ) : (
                            <i aria-hidden="true" />
                        )}
                        {status.text}
                    </span>
                )}
                <Button
                    variant="default"
                    disabled={state.document.pages.length === 0}
                    leftSection={<Eye size={16} aria-hidden="true" />}
                    onClick={onPreview}
                >
                    預覽
                </Button>
                {!readOnly && (
                    <Button
                        disabled={state.status !== "DRAFT"}
                        onClick={onPublish}
                    >
                        {state.status === "PUBLISHED" ? "已發布" : "發布"}
                    </Button>
                )}
            </div>
        </header>
    );
}
