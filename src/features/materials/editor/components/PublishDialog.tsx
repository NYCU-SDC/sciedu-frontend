import { useState } from "react";
import { Alert, Button, Group, Modal, Text } from "@mantine/core";
import { toast } from "sonner";
import type { Warning } from "../../types";
import { warningMessage } from "../../warnings";
import { useEditor } from "../EditorContext";
import type { PublishResult } from "../services/saveQueue";

type Props = {
    onPublish: () => Promise<PublishResult>;
    /** The course changed on the server; show that version first. */
    onConflict: () => void;
    onClose: () => void;
};

export default function PublishDialog({
    onPublish,
    onConflict,
    onClose,
}: Props) {
    const { state } = useEditor();
    const [publishing, setPublishing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [warnings, setWarnings] = useState<Warning[] | null>(null);

    // Closing cannot undo a request already sent, so wait for its result.
    const close = () => {
        if (!publishing) onClose();
    };
    const publish = async () => {
        setPublishing(true);
        setError(null);
        const result = await onPublish();
        setPublishing(false);
        switch (result.kind) {
            case "published":
                if (result.warnings.length > 0) setWarnings(result.warnings);
                else {
                    toast.success("教材已發布");
                    onClose();
                }
                return;
            case "conflict":
                onConflict();
                return;
            case "failed":
                setError(result.message);
        }
    };

    return (
        <Modal
            opened
            onClose={close}
            withCloseButton={!publishing}
            title={warnings ? "教材已發布" : "發布教材？"}
            centered
            radius="lg"
        >
            {warnings ? (
                <>
                    <Text size="sm">教材已經發布，但有以下提醒：</Text>
                    <ul>
                        {warnings.map((warning) => (
                            <li key={warning.code}>
                                {warningMessage(warning)}
                            </li>
                        ))}
                    </ul>
                </>
            ) : (
                <>
                    <Text size="sm">
                        「{state.document.title}」共{" "}
                        {state.document.pages.length}{" "}
                        頁。發布後就能加入實驗；在實驗正式使用之前仍然可以修改，修改會直接更新已發布的內容。
                    </Text>
                    <Text size="sm" mt="xs">
                        實驗開始正式使用後，教材就會鎖定，要修改必須複製成新草稿。
                    </Text>
                </>
            )}
            {error && (
                <Alert color="red" radius="lg" mt="sm" role="alert">
                    {error}
                </Alert>
            )}
            <Group justify="flex-end" gap="sm" mt="md">
                {warnings ? (
                    <Button onClick={onClose}>知道了</Button>
                ) : (
                    <>
                        <Button
                            variant="default"
                            disabled={publishing}
                            onClick={close}
                        >
                            取消
                        </Button>
                        <Button
                            loading={publishing}
                            onClick={() => void publish()}
                        >
                            {error ? "再試一次" : "確認發布"}
                        </Button>
                    </>
                )}
            </Group>
        </Modal>
    );
}
