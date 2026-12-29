import { useEffect, useEffectEvent, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";

import { ApiError } from "../../../../shared/utils/api";
import {
    readCourseChat,
    saveCourseChat,
    type CourseChatScope,
} from "../../../../shared/auth/courseChatStorage";
import useChat from "../../../chat/services/useChat";
import { startChat } from "../../../chat/services/startChat";
import {
    CHAT_HISTORY_QUERY_KEY,
    findCourseChat,
} from "../../../../shared/network/chat";
import {
    isChatReadOnly,
    isUnknownSendResult,
} from "../../../../shared/network/chatErrors";
import { problemMessage } from "../../../../shared/utils/problemMessage";
import { KICKOFF_TEXT } from "../../../../shared/network/materialChat";

type SendOptions = {
    /** The page sends this opening message; the student did not type it. */
    kickoff?: boolean;
    /** Begin a new conversation in the same chat instead of continuing. */
    fromStart?: boolean;
};
export type PrepareCourseMessage = (
    text: string,
    options?: Pick<SendOptions, "kickoff">
) => Promise<string>;

function lookupErrorMessage(error: Error): string {
    const status = error instanceof ApiError ? error.status : undefined;
    if (status === 403) return "只有學生身分的帳號可以使用教材聊天。";
    if (status === 404)
        return "目前無法使用這一頁的聊天，請確認實驗是否正在進行。";
    return error instanceof ApiError
        ? error.message
        : "無法連線到伺服器，請重新載入。";
}

export function useCourseChatController(
    scope?: CourseChatScope,
    title = "教材討論",
    active = true,
    prepareMessage?: PrepareCourseMessage,
    autoStart = false,
    /**
     * v2 courses: the backend keeps one chat per student, experiment and page,
     * so it is looked up there and never stored in this browser.
     */
    bound = false
) {
    const queryClient = useQueryClient();
    const [localChatID, setLocalChatID] = useState<string | null>(() =>
        bound ? null : readCourseChat(scope)
    );
    const courseContext =
        bound && scope?.account
            ? {
                  experimentId: scope.experimentId,
                  courseId: scope.courseId,
                  pageId: scope.pageId,
              }
            : undefined;
    const lookupKey = ["course-chat", scope?.account, courseContext];
    const lookup = useQuery({
        queryKey: lookupKey,
        queryFn: () => findCourseChat(courseContext!),
        enabled: active && courseContext !== undefined,
        // Asked once per visit; another device may have started the chat since.
        staleTime: Infinity,
        gcTime: 0,
        retry: (count, error) =>
            count < 1 && !(error instanceof ApiError && error.status < 500),
    });
    const chatID = bound ? (lookup.data ?? null) : localChatID;
    const setChatID = (id: string | null) => {
        if (bound) queryClient.setQueryData(lookupKey, id);
        else setLocalChatID(id);
    };
    const rememberChat = (id: string | null) => {
        if (!bound) saveCourseChat(scope, id);
    };
    const chat = useChat(active ? (chatID ?? "") : "", scope?.account);
    const [draft, setDraft] = useState("");
    const [creating, setCreating] = useState(false);
    const [editingMessageId, setEditingMessageId] = useState<string | null>(
        null
    );
    const [editingDraft, setEditingDraft] = useState("");
    const [errorMessage, setErrorMessage] = useState<string | null>(null);
    const chatGenerationRef = useRef(0);
    // Holds the current send, so a restarted chat is not blocked by the old one.
    const sendingRef = useRef<symbol | null>(null);
    const createdIdRef = useRef<string | null>(null);
    const [startupUncertain, setStartupUncertain] = useState(false);
    const [kickingOff, setKickingOff] = useState(false);
    const [kickoffFailed, setKickoffFailed] = useState(false);
    const [restarts, setRestarts] = useState(0);
    const [readOnly, setReadOnly] = useState(false);

    useEffect(
        () => () => {
            chatGenerationRef.current += 1;
        },
        []
    );

    const forgetMissingChat = useEffectEvent(() => {
        let storageError: string | undefined;
        try {
            rememberChat(null);
        } catch (error) {
            storageError = (error as Error).message;
        }
        setChatID(null);
        setErrorMessage(storageError ?? "原對話已不存在，請重新開始對話。");
    });
    useEffect(() => {
        if (!(chat.error instanceof ApiError && chat.error.status === 404))
            return;
        let current = true;
        queueMicrotask(() => {
            if (current) forgetMissingChat();
        });
        return () => {
            current = false;
        };
    }, [chat.error]);
    const messages = chat.messages;
    const baseMessages = messages;
    const looking = lookup.isLoading;
    /** Until the lookup succeeds, a new chat could hide an existing one. */
    const unavailable = readOnly || (bound && !lookup.isSuccess);
    const busy =
        creating ||
        looking ||
        chat.status === "streaming" ||
        chat.status === "loading";

    const send = async (
        text: string,
        { kickoff = false, fromStart = false }: SendOptions = {}
    ) => {
        const trimmed = text.trim();
        if (
            !trimmed ||
            busy ||
            unavailable ||
            sendingRef.current ||
            startupUncertain
        )
            return;
        const current = Symbol("send");
        sendingRef.current = current;
        const generation = chatGenerationRef.current;
        const isStale = () => generation !== chatGenerationRef.current;
        const finish = () => {
            if (sendingRef.current === current) sendingRef.current = null;
            if (!isStale()) setKickingOff(false);
        };
        // The student never typed the opening message, so it is not a draft.
        const restoreInput = () => {
            if (kickoff) setKickoffFailed(true);
            else setDraft(trimmed);
        };

        setErrorMessage(null);
        setKickoffFailed(false);
        setKickingOff(kickoff);
        setCreating(true);
        let content: string;
        try {
            content = !prepareMessage
                ? trimmed
                : kickoff
                  ? await prepareMessage(trimmed, { kickoff })
                  : await prepareMessage(trimmed);
            if (isStale()) {
                finish();
                return;
            }
        } catch (error) {
            finish();
            if (!isStale()) {
                restoreInput();
                setErrorMessage(
                    error instanceof Error
                        ? error.message
                        : "無法載入教材討論內容。"
                );
            }
            return;
        } finally {
            if (!isStale()) setCreating(false);
        }
        if (!kickoff) setDraft("");

        if (!chatID) {
            setCreating(true);

            try {
                const { chatID: newID } = await startChat(
                    queryClient,
                    content,
                    {
                        account: scope?.account,
                        courseContext,
                        onCreated: (id) => {
                            if (isStale()) {
                                // Nobody will see this opening. Stop before it
                                // is sent; the next visit starts its own chat.
                                if (kickoff) throw new Error("已取消開場");
                                return;
                            }
                            createdIdRef.current = id;
                            setChatID(id);
                            rememberChat(id);
                        },
                    }
                );
                if (isStale()) return;

                void queryClient.invalidateQueries({
                    queryKey: CHAT_HISTORY_QUERY_KEY,
                });
                setChatID(newID);
            } catch (error) {
                if (isStale()) return;

                const message =
                    error instanceof Error ? error.message : String(error);
                const unknown =
                    createdIdRef.current && isUnknownSendResult(error);
                if (isChatReadOnly(error)) setReadOnly(true);
                setStartupUncertain(Boolean(unknown));
                setErrorMessage(
                    unknown
                        ? `${message}。無法確認首次訊息是否已送出，請先重新載入結果。`
                        : message
                );
                restoreInput();
                if (!kickoff) toast.error(`建立對話失敗: ${message}`);
            } finally {
                finish();
                if (!isStale()) setCreating(false);
            }

            return;
        }

        try {
            await chat.sendMessage(
                // An explicit empty parent starts a new branch at the root.
                fromStart ? { content, previousID: undefined } : { content }
            );
        } catch (error) {
            if (isStale()) return;
            const message =
                error instanceof Error ? error.message : String(error);
            setErrorMessage(message);
            if (isChatReadOnly(error)) setReadOnly(true);
            restoreInput();
            if (!kickoff) toast.error(`傳送失敗: ${message}`);
        } finally {
            finish();
        }
    };
    const handleSend = (text: string) => send(text);
    const handleKickoff = () => send(KICKOFF_TEXT, { kickoff: true });

    // Only a page with no chat starts by itself. After an error the student
    // decides, because the result of a failed send may be unknown.
    const shouldAutoStart =
        autoStart &&
        active &&
        Boolean(scope?.account) &&
        !unavailable &&
        !chatID &&
        !creating &&
        !startupUncertain &&
        errorMessage === null;
    const startAutomatically = useEffectEvent(() => void handleKickoff());
    useEffect(() => {
        if (!shouldAutoStart) return;
        // Deferred, so StrictMode's discarded first mount never sends.
        let cancelled = false;
        queueMicrotask(() => {
            if (!cancelled) startAutomatically();
        });
        return () => {
            cancelled = true;
        };
    }, [shouldAutoStart, restarts]);
    /** The opening failed, or the saved chat has no message in it. */
    const canKickoff =
        autoStart &&
        messages.length === 0 &&
        !busy &&
        !startupUncertain &&
        !unavailable &&
        !chat.error &&
        !chat.recoveryMessage &&
        (kickoffFailed || chatID !== null);

    const handleEdit = (messageId: string) => {
        const target = baseMessages.find((message) => message.id === messageId);
        if (!target) return;

        setEditingDraft(target.content);
        setEditingMessageId(messageId);
    };

    const handleSubmitEdit = async () => {
        if (!editingMessageId) return;

        try {
            setErrorMessage(null);
            await chat.editAndSend(editingMessageId, editingDraft);
            setEditingMessageId(null);
            setEditingDraft("");
        } catch (error) {
            const message =
                error instanceof Error ? error.message : String(error);
            setErrorMessage(message);
            if (isChatReadOnly(error)) setReadOnly(true);
            toast.error(`傳送失敗: ${message}`);
        }
    };

    const handleCancelEdit = () => {
        setEditingMessageId(null);
        setEditingDraft("");
    };

    const handleRegenerate = async (userMessageId: string) => {
        try {
            setErrorMessage(null);
            await chat.resend(userMessageId);
        } catch (error) {
            const message =
                error instanceof Error ? error.message : String(error);
            setErrorMessage(message);
            if (isChatReadOnly(error)) setReadOnly(true);
            toast.error(`重新產生失敗: ${message}`);
        }
    };

    /** A bound chat restarts with an opening, which needs a quiet chat. */
    const restartDisabled =
        bound &&
        (busy ||
            unavailable ||
            !autoStart ||
            startupUncertain ||
            chat.uncertain);
    const handleRefresh = () => {
        if (restartDisabled) return;
        if (bound && chatID) {
            // The chat itself stays: earlier conversations remain as branches.
            setEditingMessageId(null);
            setEditingDraft("");
            setDraft("");
            void send(KICKOFF_TEXT, { kickoff: true, fromStart: true });
            return;
        }
        chatGenerationRef.current += 1;
        chat.abort();
        try {
            rememberChat(null);
        } catch (error) {
            setErrorMessage((error as Error).message);
            return;
        }
        if (!bound) setChatID(null);
        sendingRef.current = null;
        setKickingOff(false);
        setKickoffFailed(false);
        setRestarts((count) => count + 1);
        createdIdRef.current = null;
        setStartupUncertain(false);
        setCreating(false);
        setDraft("");
        setEditingMessageId(null);
        setEditingDraft("");
        setErrorMessage(null);
    };

    const handleRecover = async () => {
        if (lookup.isError) {
            await lookup.refetch();
            return;
        }
        try {
            if (chatID) rememberChat(chatID);
        } catch (error) {
            setErrorMessage((error as Error).message);
            return;
        }
        if (await chat.reloadResult()) {
            setStartupUncertain(false);
            setErrorMessage(null);
        }
    };
    return {
        startupUncertain,
        title,
        handleRecover,
        chat,
        messages,
        busy,
        creating,
        looking,
        unavailable,
        restartDisabled,
        draft,
        setDraft,
        editingMessageId,
        editingDraft,
        setEditingDraft,
        errorMessage:
            errorMessage ??
            chat.error?.message ??
            (lookup.error ? lookupErrorMessage(lookup.error) : null) ??
            (readOnly
                ? problemMessage("urn:sciedu:problem:COURSE_CHAT_READ_ONLY")
                : null),
        kickingOff,
        kickoffFailed,
        canKickoff,
        handleKickoff,
        handleSend,
        handleEdit,
        handleSubmitEdit,
        handleCancelEdit,
        handleRegenerate,
        handleRefresh,
    };
}

export type CourseChatController = ReturnType<typeof useCourseChatController>;
