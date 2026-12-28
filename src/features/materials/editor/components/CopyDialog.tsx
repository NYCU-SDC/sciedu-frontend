import { useState } from "react";
import { Button, Group, Modal, Stack, Text, TextInput } from "@mantine/core";
import { ApiError } from "../../../../shared/utils/api";
import { isCodeConflict } from "../../../admin/courseLabels";
import { LIMITS } from "../../validation";
import type { CopyInput } from "../services/localCopy";

type Props = {
    title: string;
    description: string;
    initial: CopyInput;
    /** Rejects when copying failed; the form then stays open. */
    onCopy: (input: CopyInput) => Promise<void>;
    onClose: () => void;
};

/** Asks for the code and title of the new draft. */
export default function CopyDialog({
    title: heading,
    description,
    initial,
    onCopy,
    onClose,
}: Props) {
    const [code, setCode] = useState(initial.code);
    const [title, setTitle] = useState(initial.title);
    const [copying, setCopying] = useState(false);
    const [error, setError] = useState<unknown>(null);

    const codeTaken = isCodeConflict(error);
    // Closing cannot undo a request already sent, so wait for its result.
    const close = () => {
        if (!copying) onClose();
    };
    const submit = async () => {
        setCopying(true);
        setError(null);
        try {
            await onCopy({ code: code.trim(), title: title.trim() });
        } catch (reason) {
            setError(reason);
            setCopying(false);
        }
    };

    return (
        <Modal
            opened
            onClose={close}
            withCloseButton={!copying}
            title={heading}
            centered
            size="lg"
            radius="lg"
        >
            <form
                onSubmit={(event) => {
                    event.preventDefault();
                    void submit();
                }}
            >
                <Stack gap="sm">
                    <Text size="sm">{description}</Text>
                    <TextInput
                        label="新教材代碼"
                        required
                        readOnly={copying}
                        maxLength={LIMITS.code}
                        value={code}
                        error={codeTaken && "這個教材代碼已被使用，請換一個。"}
                        onChange={(event) => setCode(event.currentTarget.value)}
                    />
                    <TextInput
                        label="新教材名稱"
                        required
                        readOnly={copying}
                        maxLength={LIMITS.title}
                        value={title}
                        onChange={(event) =>
                            setTitle(event.currentTarget.value)
                        }
                    />
                    {error !== null && !codeTaken && (
                        <Text role="alert" c="red" size="sm">
                            {error instanceof ApiError
                                ? error.message
                                : "無法連線到伺服器，請稍後再按一次。不會重複建立教材。"}
                        </Text>
                    )}
                    <Group justify="flex-end" gap="sm">
                        <Button
                            variant="default"
                            disabled={copying}
                            onClick={close}
                        >
                            取消
                        </Button>
                        <Button
                            type="submit"
                            loading={copying}
                            disabled={!code.trim() || !title.trim()}
                        >
                            建立副本並開啟
                        </Button>
                    </Group>
                </Stack>
            </form>
        </Modal>
    );
}
