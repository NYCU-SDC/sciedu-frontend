import type { QueryClient } from "@tanstack/react-query";
import type { GetChatResponse } from "../types/chat";
import {
    createChat,
    createMessage,
    type CourseChatContext,
} from "../../../shared/network/chat";
import { chatQueryKey } from "./useChatMessages";

export type StartChatResult = {
    chatID: string;
    replyMessageID: string;
};

/**
 * New-chat handoff: create the chat, post the first message, and prime the
 * `["chat", chatID]` cache so the detail page mounts with data already present
 * (no flash-refetch) and can immediately open the stream for `replyMessageID`.
 */
export async function startChat(
    queryClient: QueryClient,
    content: string,
    options: {
        account?: string;
        /** Creates the chat of this course page instead of a general one. */
        courseContext?: CourseChatContext;
        onCreated?: (id: string) => void;
    } = {}
): Promise<StartChatResult> {
    const { chatID } = await createChat(options.courseContext);
    options.onCreated?.(chatID);
    const { message, replyMessageID } = await createMessage(chatID, content);

    const now = new Date().toISOString();
    const optimistic: GetChatResponse = {
        id: chatID,
        title: message.content.slice(0, 40),
        createdAt: now,
        updatedAt: now,
        messages: [
            message,
            {
                id: replyMessageID,
                content: "",
                previousID: message.id,
                role: "assistant",
                status: "streaming",
                createdAt: now,
            },
        ],
    };
    const queryKey = chatQueryKey(chatID, options.account);
    // `onCreated` may have started loading the chat while it was still empty.
    // Drop that read, or its late result would hide the first message.
    await queryClient.cancelQueries({ queryKey, exact: true });
    queryClient.setQueryData(queryKey, optimistic);

    return { chatID, replyMessageID };
}
