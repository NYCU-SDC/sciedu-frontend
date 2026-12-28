import { useState } from "react";
import {
    Button,
    Group,
    Modal,
    Select,
    Stack,
    Textarea,
    TextInput,
} from "@mantine/core";
import type { CourseProfile } from "../../types";
import { LIMITS } from "../../validation";
import { useEditor } from "../EditorContext";
import { updateCourseInfo } from "../state/commands";

const PROFILES: { value: CourseProfile; label: string }[] = [
    { value: "general", label: "一般" },
    { value: "sciarg", label: "科學論證" },
    { value: "ccm", label: "CCM" },
];

/** Edits course information as a draft; nothing changes until it is applied. */
export default function CourseInfoModal({ onClose }: { onClose: () => void }) {
    const { state, run } = useEditor();
    const { document, readOnly } = state;
    const [code, setCode] = useState(document.code);
    const [title, setTitle] = useState(document.title);
    const [description, setDescription] = useState(document.description ?? "");
    const [profile, setProfile] = useState(document.presentation.profile);

    const apply = () => {
        const changed =
            code !== document.code ||
            title !== document.title ||
            description !== (document.description ?? "") ||
            profile !== document.presentation.profile;
        if (changed)
            run((current) =>
                updateCourseInfo(current, { code, title, description, profile })
            );
        onClose();
    };

    return (
        <Modal
            opened
            onClose={onClose}
            title="教材資訊"
            centered
            size="lg"
            radius="lg"
        >
            <form
                onSubmit={(event) => {
                    event.preventDefault();
                    apply();
                }}
            >
                <Stack gap="sm">
                    <TextInput
                        label="教材代碼"
                        required
                        disabled={readOnly}
                        maxLength={LIMITS.code}
                        value={code}
                        onChange={(event) => setCode(event.currentTarget.value)}
                    />
                    <TextInput
                        label="教材名稱"
                        required
                        disabled={readOnly}
                        maxLength={LIMITS.title}
                        value={title}
                        onChange={(event) =>
                            setTitle(event.currentTarget.value)
                        }
                    />
                    <Textarea
                        label="教材說明"
                        rows={3}
                        disabled={readOnly}
                        maxLength={LIMITS.description}
                        value={description}
                        onChange={(event) =>
                            setDescription(event.currentTarget.value)
                        }
                    />
                    <Select
                        label="教材類型"
                        disabled={readOnly}
                        allowDeselect={false}
                        data={PROFILES}
                        value={profile}
                        onChange={(value) => value && setProfile(value)}
                    />
                    <Group justify="flex-end" gap="sm">
                        <Button variant="default" onClick={onClose}>
                            {readOnly ? "關閉" : "取消"}
                        </Button>
                        {!readOnly && (
                            <Button
                                type="submit"
                                disabled={!code.trim() || !title.trim()}
                            >
                                套用
                            </Button>
                        )}
                    </Group>
                </Stack>
            </form>
        </Modal>
    );
}
