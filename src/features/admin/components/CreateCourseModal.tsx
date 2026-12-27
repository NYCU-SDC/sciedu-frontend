import { useRef, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
    Button,
    Group,
    Modal,
    Stack,
    Text,
    TextInput,
    Textarea,
} from "@mantine/core";
import { useNavigate } from "react-router";

import { ApiError, newIdempotencyKey } from "../../../shared/utils/api";
import { isCodeConflict } from "../courseLabels";
import { createCourse } from "../services/courseRepository";
import styles from "./AddParticipantModal.module.css";
import courseStyles from "../pages/CourseAdmin.module.css";

type Props = {
    onClose: () => void;
};

export default function CreateCourseModal({ onClose }: Props) {
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const [code, setCode] = useState("");
    const [title, setTitle] = useState("");
    const [description, setDescription] = useState("");
    // One key per logical request; editing the form starts a new one.
    const keyRef = useRef(newIdempotencyKey());

    const mutation = useMutation({
        mutationFn: () =>
            createCourse({ code, title, description }, keyRef.current),
        onSuccess: async (course) => {
            await queryClient.invalidateQueries({
                queryKey: ["admin", "courses"],
            });
            onClose();
            navigate(`/admin/courses/${course.id}/edit`);
        },
    });

    // Closing cannot undo a request already sent, so wait for its result.
    const isCreating = mutation.isPending;
    const close = () => {
        if (!isCreating) onClose();
    };

    const edit = (setter: (value: string) => void) => (value: string) => {
        setter(value);
        keyRef.current = newIdempotencyKey();
        if (mutation.isError) mutation.reset();
    };

    const codeError =
        mutation.isError && isCodeConflict(mutation.error)
            ? "這個教材代碼已被使用，請換一個。"
            : undefined;
    const formError =
        mutation.isError && !codeError
            ? mutation.error instanceof ApiError
                ? mutation.error.message
                : "建立教材失敗，請稍後再試。"
            : undefined;
    const canSubmit = code.trim() !== "" && title.trim() !== "" && !isCreating;

    return (
        <Modal
            opened
            onClose={close}
            closeOnClickOutside={!isCreating}
            closeOnEscape={!isCreating}
            withCloseButton={!isCreating}
            title="新增教材"
            centered
            size="lg"
            radius="lg"
            overlayProps={{ backgroundOpacity: 0.72, blur: 1 }}
            classNames={{
                content: styles.modal,
                header: styles.header,
                body: courseStyles.createBody,
            }}
        >
            <form
                onSubmit={(event) => {
                    event.preventDefault();
                    if (canSubmit) mutation.mutate();
                }}
            >
                <Stack gap="sm">
                    <TextInput
                        autoFocus
                        required
                        label="教材代碼"
                        description="唯一代碼，建立後用來辨識教材，例如 GEN-03"
                        maxLength={100}
                        readOnly={isCreating}
                        value={code}
                        error={codeError}
                        onChange={(event) =>
                            edit(setCode)(event.currentTarget.value)
                        }
                    />
                    <TextInput
                        required
                        label="教材名稱"
                        maxLength={200}
                        readOnly={isCreating}
                        value={title}
                        onChange={(event) =>
                            edit(setTitle)(event.currentTarget.value)
                        }
                    />
                    <Textarea
                        label="教材說明"
                        maxLength={4000}
                        readOnly={isCreating}
                        rows={3}
                        value={description}
                        onChange={(event) =>
                            edit(setDescription)(event.currentTarget.value)
                        }
                    />
                    {formError && (
                        <Text role="alert" c="red" size="sm">
                            {formError}
                        </Text>
                    )}
                    <Group justify="flex-end" gap="sm">
                        <Button
                            variant="default"
                            disabled={isCreating}
                            onClick={close}
                        >
                            取消
                        </Button>
                        <Button
                            type="submit"
                            loading={isCreating}
                            disabled={!canSubmit}
                        >
                            建立並開始編輯
                        </Button>
                    </Group>
                </Stack>
            </form>
        </Modal>
    );
}
