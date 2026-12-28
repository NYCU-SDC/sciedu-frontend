import { useEffect, useState } from "react";
import { Badge, Button, Group, Loader, Modal } from "@mantine/core";
import type { EditorDocument } from "../../types";
import { useEditor } from "../EditorContext";
import { loadEditorDocument } from "../services/editorRepository";
import {
    compareDocuments,
    type PageDifference,
    type PartDifference,
} from "../state/differences";
import styles from "./ConflictDialog.module.css";

const KINDS: Record<PageDifference["kind"], string> = {
    mine: "只在你的版本",
    theirs: "只在最新版本",
    changed: "內容不同",
    moved: "順序不同",
};

function Parts({ parts }: { parts: PartDifference[] }) {
    if (parts.length === 0) return null;
    return (
        <table className={styles.parts}>
            <thead>
                <tr>
                    <th>項目</th>
                    <th>你的版本</th>
                    <th>最新版本</th>
                </tr>
            </thead>
            <tbody>
                {parts.map(({ label, mine, theirs }) => (
                    <tr key={label}>
                        <th scope="row">{label}</th>
                        <td>{mine || "（沒有）"}</td>
                        <td>{theirs || "（沒有）"}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

type Props = {
    /** Continue from the server's version and drop the local changes. */
    onDiscard: (latest: EditorDocument) => void;
    onSaveCopy: () => void;
    onClose: () => void;
};

/** Someone else saved first. Nothing is overwritten without a decision here. */
export default function ConflictDialog({
    onDiscard,
    onSaveCopy,
    onClose,
}: Props) {
    const { state } = useEditor();
    const [latest, setLatest] = useState<EditorDocument | null>(null);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [discarding, setDiscarding] = useState(false);

    useEffect(() => {
        let current = true;
        loadEditorDocument(state.courseId).then(
            (document) => {
                if (current) setLatest(document);
            },
            () => {
                if (current) setFailed(true);
            }
        );
        return () => {
            current = false;
        };
    }, [state.courseId, attempt]);

    const difference = latest && compareDocuments(state, latest);
    const same =
        difference &&
        difference.course.length === 0 &&
        difference.pages.length === 0;

    return (
        <Modal
            opened
            onClose={onClose}
            title="教材已被其他人修改"
            centered
            size="xl"
            radius="lg"
        >
            <p className={styles.lead}>
                你編輯的時候，有人先儲存了新的版本。為了不蓋掉對方的內容，你的變更還沒有存到伺服器。
            </p>
            {failed ? (
                <p role="alert">
                    無法讀取最新版本。{" "}
                    <Button
                        size="compact-sm"
                        variant="default"
                        onClick={() => {
                            setFailed(false);
                            setAttempt((count) => count + 1);
                        }}
                    >
                        重試
                    </Button>
                </p>
            ) : !difference ? (
                <p role="status">
                    <Loader size={12} /> 讀取最新版本中⋯
                </p>
            ) : (
                <section className={styles.differences} aria-label="版本差異">
                    {same && <p>兩個版本的內容相同，可以直接載入最新版本。</p>}
                    {difference.course.length > 0 && (
                        <article>
                            <h3>教材資訊</h3>
                            <Parts parts={difference.course} />
                        </article>
                    )}
                    {difference.pages.map((page) => (
                        <article key={page.pageId}>
                            <h3>
                                {page.title || "（未命名頁面）"}
                                <Badge variant="light" color="gray" size="sm">
                                    {KINDS[page.kind]}
                                </Badge>
                            </h3>
                            <Parts parts={page.parts} />
                        </article>
                    ))}
                </section>
            )}
            {discarding && latest ? (
                <div role="alert" className={styles.confirm}>
                    <p>你的變更會永久刪除，無法復原。確定要載入最新版本嗎？</p>
                    <Group justify="flex-end" gap="sm">
                        <Button
                            variant="default"
                            onClick={() => setDiscarding(false)}
                        >
                            取消
                        </Button>
                        <Button color="red" onClick={() => onDiscard(latest)}>
                            刪除我的變更
                        </Button>
                    </Group>
                </div>
            ) : (
                <Group justify="flex-end" gap="sm" mt="md">
                    <Button variant="subtle" color="gray" onClick={onClose}>
                        稍後決定
                    </Button>
                    <Button
                        variant="default"
                        disabled={!latest}
                        onClick={() =>
                            same ? onDiscard(latest!) : setDiscarding(true)
                        }
                    >
                        載入最新版本
                    </Button>
                    <Button onClick={onSaveCopy}>把我的版本另存副本</Button>
                </Group>
            )}
        </Modal>
    );
}
