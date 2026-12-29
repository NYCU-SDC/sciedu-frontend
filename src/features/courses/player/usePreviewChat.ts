import { useState } from "react";
import type { MessageView } from "../../chat/types/chat";
import type { CourseChatController } from "../genetics/components/useCourseChatController";

const OPENING = "【示範回覆】學生打開這一頁時，AI 會在這裡先提出問題。";
const REPLY =
    "【示範回覆】這是預覽，訊息不會傳送給 AI。學生會在這裡看到真正的回覆。";

const message = (
    index: number,
    role: MessageView["role"],
    content: string
): MessageView => ({
    id: `preview-${index}`,
    role,
    content,
    status: "completed",
    createdAt: new Date().toISOString(),
});

const nothing = () => {};
const nothingLater = async () => {};

/** Chat panel for the editor preview: canned replies, no requests. */
export function usePreviewChat(
    title: string,
    /** Students see the AI speak first on this page. */
    opensByItself: boolean
): CourseChatController {
    const opening = () =>
        opensByItself ? [message(0, "assistant", OPENING)] : [];
    const [messages, setMessages] = useState<MessageView[]>(opening);
    const [draft, setDraft] = useState("");

    return {
        title,
        messages,
        draft,
        setDraft,
        // Editing and regenerating have nothing to act on here.
        busy: true,
        handleSend: async (text) => {
            const content = text.trim();
            if (!content) return;
            setMessages((previous) => [
                ...previous,
                message(previous.length, "user", content),
                message(previous.length + 1, "assistant", REPLY),
            ]);
            setDraft("");
        },
        handleRefresh: () => {
            setMessages(opening());
            setDraft("");
        },
        chat: {
            chat: undefined,
            messages,
            status: "idle",
            error: null,
            sendMessage: nothingLater,
            resend: nothingLater,
            editAndSend: nothingLater,
            switchBranch: nothing,
            getBranchState: () => ({
                currentIndex: 0,
                total: 1,
                canGoPrev: false,
                canGoNext: false,
            }),
            streamingMessageId: null,
            recoveryMessage: null,
            uncertain: false,
            reloadResult: async () => true,
            abort: nothing,
        },
        creating: false,
        looking: false,
        unavailable: false,
        restartDisabled: false,
        startupUncertain: false,
        editingMessageId: null,
        editingDraft: "",
        setEditingDraft: nothing,
        errorMessage: null,
        kickingOff: false,
        kickoffFailed: false,
        canKickoff: false,
        handleKickoff: nothingLater,
        handleRecover: nothingLater,
        handleEdit: nothing,
        handleSubmitEdit: nothingLater,
        handleCancelEdit: nothing,
        handleRegenerate: nothingLater,
    };
}
