import { decodeMaterialMessage, materialChatTitle } from "./materialChat";
import { api } from "../utils/api";
import type {
    GetChatResponse,
    ListChatsResponse,
    Message,
} from "../../features/chat/types/chat";
import { openRealStream } from "./chatStream";
import type { OpenStreamHandlers } from "./chatStream";
export type { OpenStreamHandlers } from "./chatStream";
export const CHAT_MOCK_ENABLED = import.meta.env.VITE_CHAT_MODE === "mock";
const mock = () => import("../../features/chat/services/mockChat");

export type {
    ChatSummary,
    ListChatsResponse,
} from "../../features/chat/types/chat";

/** React Query key for the paginated chat-history list. */
export const CHAT_HISTORY_QUERY_KEY = ["chat-history"] as const;

/** The all-zero UUID the backend emits for a message with no parent. */
const NIL_UUID = "00000000-0000-0000-0000-000000000000";

/**
 * Collapse the backend's "no parent" sentinels to `undefined` so a root message
 * keys to the branch tree's root. The branch resolver treats only `undefined`
 * as root (`toBranchKey`), but the API serializes an absent parent as either an
 * empty string or the nil UUID rather than omitting the field.
 */
function normalizeMessage(message: Message): Message {
    const decoded =
        message.role === "user" ? decodeMaterialMessage(message.content) : null;
    if (decoded)
        message = {
            ...message,
            content: decoded.text,
            materialContext: decoded.context,
        };
    if (message.previousID && message.previousID !== NIL_UUID) {
        return message;
    }
    const { previousID: _previousID, ...rest } = message;
    return rest;
}

// ---------------------------------------------------------------------------
// REST
// ---------------------------------------------------------------------------

export type CreateChatResponse = {
    chatID: string;
};

/** Backends before sciedu-api#29 return `chatID`; newer ones return `chatId`. */
type CreateChatWireResponse = { chatId?: string; chatID?: string };

/** One course page in one experiment. The backend keeps one chat per student. */
export type CourseChatContext = {
    experimentId: string;
    courseId: string;
    pageId: string;
};

/**
 * POST /api/chat — create a new chat session. With a course context, returns
 * the student's existing chat for that page if there is one.
 */
export async function createChat(
    courseContext?: CourseChatContext
): Promise<CreateChatResponse> {
    if (CHAT_MOCK_ENABLED) return (await mock()).createMockChat();
    const response = await api<CreateChatWireResponse>("/api/chat", {
        method: "POST",
        ...(courseContext && { body: JSON.stringify({ courseContext }) }),
    });
    const chatID = response.chatId ?? response.chatID;
    if (!chatID) throw new Error("建立聊天室失敗：伺服器未回傳聊天室 ID。");
    return { chatID };
}

/** GET /api/chat/course — the student's chat for a course page, or null. */
export async function findCourseChat({
    experimentId,
    courseId,
    pageId,
}: CourseChatContext): Promise<string | null> {
    if (CHAT_MOCK_ENABLED) return null;
    const params = new URLSearchParams({ experimentId, courseId, pageId });
    const { chatId } = await api<{ chatId: string | null }>(
        `/api/chat/course?${params}`
    );
    return chatId;
}

export type CreateMessageResponse = {
    message: Message;
    replyMessageID: string;
};

/** POST /api/chat/:chatId — send a message and get the pending reply's id. */
export async function createMessage(
    chatID: string,
    content: string,
    previousID?: string,
    preset: string | undefined = import.meta.env.VITE_CHAT_PRESET || undefined
): Promise<CreateMessageResponse> {
    if (CHAT_MOCK_ENABLED)
        return (await mock()).createMockMessage(chatID, content, previousID);
    const context = decodeMaterialMessage(content)?.context;
    const response = await api<CreateMessageResponse>(`/api/chat/${chatID}`, {
        method: "POST",
        body: JSON.stringify({
            content,
            previousID,
            // A context without a preset belongs to a course that has its own.
            preset: context ? context.preset : preset,
        }),
    });
    return { ...response, message: normalizeMessage(response.message) };
}

/** GET /api/chat/:chatId — the chat plus all of its messages. */
export async function getChat(chatID: string): Promise<GetChatResponse> {
    if (CHAT_MOCK_ENABLED) return (await mock()).getMockChat(chatID);
    const response = await api<GetChatResponse>(`/api/chat/${chatID}`, {
        method: "GET",
    });
    return {
        ...response,
        title: materialChatTitle(response.title ?? ""),
        messages: response.messages.map(normalizeMessage),
    };
}

/** GET /api/chat — paginated list of the user's chats. */
export async function listChats(
    page = 1,
    pageSize = 20
): Promise<ListChatsResponse> {
    if (CHAT_MOCK_ENABLED) return (await mock()).listMockChats(page, pageSize);
    const params = new URLSearchParams({
        page: String(page),
        pageSize: String(pageSize),
    });
    const response = await api<ListChatsResponse>(`/api/chat?${params}`, {
        method: "GET",
    });
    return {
        ...response,
        items: response.items.map((item) => ({
            ...item,
            title: materialChatTitle(item.title),
        })),
    };
}

/** DELETE /api/chat/:chatId. */
export async function deleteChat(chatID: string): Promise<void> {
    if (CHAT_MOCK_ENABLED) return (await mock()).deleteMockChat(chatID);
    await api<unknown>(`/api/chat/${chatID}`, {
        method: "DELETE",
    });
}

// ---------------------------------------------------------------------------
// SSE
// ---------------------------------------------------------------------------

export function openStream(
    messageID: string,
    handlers: OpenStreamHandlers
): () => void {
    if (!CHAT_MOCK_ENABLED) return openRealStream(messageID, handlers);
    let closed = false;
    let cleanup: (() => void) | undefined;
    void mock()
        .then((module) => {
            if (!closed) cleanup = module.openMockStream(messageID, handlers);
        })
        .catch((error) => {
            if (!closed) handlers.onEnded(error);
        });
    return () => {
        closed = true;
        cleanup?.();
    };
}
