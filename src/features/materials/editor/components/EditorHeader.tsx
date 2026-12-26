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
    onSave: () => void;
};

export default function EditorHeader({ onBack, onOpenInfo, onSave }: Props) {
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
                    disabled
                    leftSection={<Eye size={16} aria-hidden="true" />}
                    title="學生視角預覽即將開放"
                >
                    預覽
                </Button>
                {!readOnly && (
                    <Button
                        variant="default"
                        disabled={status.tone === "saved"}
                        loading={state.saving}
                        onClick={onSave}
                    >
                        儲存
                    </Button>
                )}
                <Button disabled title="發布功能即將開放">
                    發布
                </Button>
            </div>
        </header>
    );
}
