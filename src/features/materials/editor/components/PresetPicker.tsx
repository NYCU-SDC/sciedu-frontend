import { useId } from "react";
import { Button, Select, Text } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import { ApiError } from "../../../../shared/utils/api";
import { useEditor } from "../EditorContext";
import { listChatPresets } from "../services/editorRepository";
import { setPreset } from "../state/commands";
import { currentPreset } from "../state/selectors";
import { FieldLabel } from "./PanelParts";
import styles from "./EditorPanel.module.css";

/** Chooses who the students talk to. Shared by all chat pages of the course. */
export default function PresetPicker() {
    const { state, run } = useEditor();
    const id = useId();
    const presets = useQuery({
        queryKey: ["chat-presets"],
        queryFn: listChatPresets,
        staleTime: 60_000,
        retry: 1,
    });
    const selected = currentPreset(state);
    const items = presets.data ?? [];
    const current = items.find((preset) => preset.id === selected);
    // Never mistake a failed request for an empty list.
    const removed = selected !== null && presets.isSuccess && !current;
    const ids = items.map((preset) => preset.id);

    return (
        <div>
            <FieldLabel
                htmlFor={id}
                required
                info="決定和學生對話的 AI 角色與引導方式。整份教材共用一個，在任何一頁修改都會套用到所有開啟 LLM 聊天的頁面。"
            >
                AI 設定（整份教材共用）
            </FieldLabel>
            <Select
                id={id}
                searchable
                clearable
                disabled={state.readOnly}
                placeholder={presets.isPending ? "正在讀取 AI 設定⋯" : "請選擇"}
                nothingFoundMessage={
                    presets.isSuccess ? "沒有符合的 AI 設定" : undefined
                }
                data={selected !== null && !current ? [selected, ...ids] : ids}
                renderOption={({ option }) => (
                    <div>
                        <Text size="sm">{option.label}</Text>
                        <Text size="xs" c="dimmed">
                            {
                                items.find(({ id }) => id === option.value)
                                    ?.description
                            }
                        </Text>
                    </div>
                )}
                value={selected}
                error={removed}
                onChange={(value) => run((editor) => setPreset(editor, value))}
            />
            {current?.description && (
                <p className={styles.hint}>{current.description}</p>
            )}
            {removed && (
                <p className={styles.message}>
                    <TriangleAlert aria-hidden="true" />
                    這個 AI 設定已下架，學生無法使用聊天，請重新選擇。
                </p>
            )}
            {presets.isError && (
                <div role="alert">
                    <p className={styles.message}>
                        <TriangleAlert aria-hidden="true" />
                        {presets.error instanceof ApiError
                            ? presets.error.message
                            : "無法連線到伺服器，讀取不到 AI 設定。"}
                    </p>
                    <Button
                        size="xs"
                        variant="default"
                        loading={presets.isFetching}
                        onClick={() => void presets.refetch()}
                    >
                        重新讀取
                    </Button>
                </div>
            )}
        </div>
    );
}
