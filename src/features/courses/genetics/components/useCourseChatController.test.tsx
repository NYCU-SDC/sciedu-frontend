// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { useCourseChatController } from "./useCourseChatController";
import {
    readCourseChat,
    saveCourseChat,
    type CourseChatScope,
} from "../../../../shared/auth/courseChatStorage";
import { ApiError } from "../../../../shared/utils/api";
import {
    createChat,
    createMessage,
    getChat,
} from "../../../../shared/network/chat";
vi.mock("../../../../shared/network/chat", () => ({
    createChat: vi.fn(),
    createMessage: vi.fn(),
    getChat: vi.fn(),
    openStream: vi.fn(() => () => {}),
    CHAT_HISTORY_QUERY_KEY: ["history"],
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
const id = "a3000000-0000-4000-8000-000000000001";
const scope: CourseChatScope = {
    account: "a@example.test",
    experimentId: "exp",
    courseId: "course",
    pageId: "page",
};
let client: QueryClient;
const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
);
beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    vi.clearAllMocks();
    client = new QueryClient({
        defaultOptions: { queries: { retry: false, gcTime: 0 } },
    });
    vi.mocked(getChat).mockResolvedValue({
        id,
        title: "saved",
        createdAt: "now",
        updatedAt: "now",
        messages: [],
    });
    vi.mocked(createChat).mockResolvedValue({ chatID: id });
    vi.mocked(createMessage).mockResolvedValue({
        message: {
            id: "u",
            content: "test",
            role: "user",
            status: "completed",
            createdAt: "now",
        },
        replyMessageID: "r",
    });
});
afterEach(() => {
    cleanup();
    client.clear();
});
it("fresh mount validates a saved chat without creating another one", async () => {
    saveCourseChat(scope, id);
    const { result } = renderHook(
        () => useCourseChatController(scope, "教材 · 頁面"),
        { wrapper }
    );
    await waitFor(() => expect(getChat).toHaveBeenCalledWith(id));
    expect(createChat).not.toHaveBeenCalled();
    expect(result.current.title).toBe("教材 · 頁面");
});
it("401 and temporary failures retain the reference; 404 removes it", async () => {
    for (const status of [401, 503, 404]) {
        saveCourseChat(scope, id);
        vi.mocked(getChat).mockRejectedValue(new ApiError("test", status));
        const { result, unmount } = renderHook(
            () => useCourseChatController(scope),
            { wrapper }
        );
        await waitFor(
            () => expect(result.current.errorMessage).not.toBeNull(),
            { timeout: 3000 }
        );
        if (status === 404)
            await waitFor(() => expect(readCourseChat(scope)).toBeNull());
        else expect(readCourseChat(scope)).toBe(id);
        unmount();
        client.clear();
        vi.clearAllMocks();
    }
});
it("first-message response loss preserves the already created chat and draft", async () => {
    vi.mocked(createMessage).mockRejectedValue(new TypeError("response lost"));
    const { result } = renderHook(() => useCourseChatController(scope), {
        wrapper,
    });
    await act(() => result.current.handleSend("question"));
    expect(readCourseChat(scope)).toBe(id);
    expect(result.current.draft).toBe("question");
    await waitFor(() => expect(getChat).toHaveBeenCalledWith(id));
    expect(createChat).toHaveBeenCalledTimes(1);
});
it("same-tick duplicate sends cannot create two chats", async () => {
    const { result } = renderHook(() => useCourseChatController(scope), {
        wrapper,
    });
    await act(() =>
        Promise.all([
            result.current.handleSend("question"),
            result.current.handleSend("question"),
        ])
    );
    expect(createChat).toHaveBeenCalledTimes(1);
    expect(createMessage).toHaveBeenCalledTimes(1);
});
it("restart removes the page reference and does not delete history", async () => {
    saveCourseChat(scope, id);
    const { result } = renderHook(() => useCourseChatController(scope), {
        wrapper,
    });
    await waitFor(() => expect(getChat).toHaveBeenCalled());
    act(() => result.current.handleRefresh());
    expect(readCourseChat(scope)).toBeNull();
    expect(createChat).not.toHaveBeenCalled();
});
it("context load failure preserves text and never creates a chat or sends partial data", async () => {
    const prepare = vi
        .fn()
        .mockRejectedValue(new Error("missing descriptions"));
    const { result } = renderHook(
        () => useCourseChatController(scope, "教材", true, prepare),
        { wrapper }
    );
    await act(() => result.current.handleSend("my question"));
    expect(result.current.draft).toBe("my question");
    expect(result.current.errorMessage).toBe("missing descriptions");
    expect(createChat).not.toHaveBeenCalled();
    expect(createMessage).not.toHaveBeenCalled();
});
it("sends the prepared snapshot for the initial message", async () => {
    const prepare = vi.fn().mockResolvedValue("wire snapshot");
    const { result } = renderHook(
        () => useCourseChatController(scope, "教材", true, prepare),
        { wrapper }
    );
    await act(() => result.current.handleSend("my question"));
    expect(prepare).toHaveBeenCalledWith("my question");
    expect(createMessage).toHaveBeenCalledWith(id, "wire snapshot");
});

const prepareOpening = () =>
    vi.fn(async (text: string, options?: { kickoff?: boolean }) =>
        options?.kickoff ? `kickoff:${text}` : text
    );
/** `getChat` returns what `createMessage` stored, like the backend. */
function storeSentMessage() {
    vi.mocked(createMessage).mockImplementation(async (__id, content) => {
        const message = {
            id: "u",
            content,
            role: "user" as const,
            status: "completed" as const,
            createdAt: "now",
        };
        vi.mocked(getChat).mockResolvedValue({
            id,
            title: "",
            createdAt: "now",
            updatedAt: "now",
            messages: [
                message,
                {
                    id: "r",
                    content: "",
                    role: "assistant",
                    previousID: "u",
                    status: "streaming",
                    createdAt: "now",
                },
            ],
        });
        return { message, replyMessageID: "r" };
    });
}
const openPage = (
    prepare: ReturnType<typeof prepareOpening>,
    options: { active?: boolean; strict?: boolean } = {}
) =>
    renderHook(
        ({ active }) =>
            useCourseChatController(scope, "教材", active, prepare, true),
        {
            initialProps: { active: options.active ?? true },
            wrapper,
            reactStrictMode: options.strict,
        }
    );
/** Lets anything that would send by mistake do so before asserting. */
const settle = () => act(() => new Promise((done) => setTimeout(done, 30)));

it("opens the chat once when a page without a chat becomes active", async () => {
    storeSentMessage();
    const prepare = prepareOpening();
    const { result, rerender } = openPage(prepare, { active: false });
    await settle();
    expect(prepare).not.toHaveBeenCalled();

    rerender({ active: true });
    await waitFor(() => expect(result.current.messages).toHaveLength(2));
    expect(prepare).toHaveBeenCalledWith("開始", { kickoff: true });
    expect(createMessage).toHaveBeenCalledWith(id, "kickoff:開始");
    expect(readCourseChat(scope)).toBe(id);
    expect(result.current.kickingOff).toBe(false);

    rerender({ active: false });
    rerender({ active: true });
    await settle();
    expect(createChat).toHaveBeenCalledTimes(1);
    expect(createMessage).toHaveBeenCalledTimes(1);
});
it("opens the chat once under StrictMode's double mount", async () => {
    storeSentMessage();
    const { result } = openPage(prepareOpening(), { strict: true });
    await waitFor(() => expect(result.current.messages).toHaveLength(2));
    await settle();
    expect(createChat).toHaveBeenCalledTimes(1);
    expect(createMessage).toHaveBeenCalledTimes(1);
});
it("does not open a chat again on a page that has one", async () => {
    saveCourseChat(scope, id);
    const { result } = openPage(prepareOpening());
    await waitFor(() => expect(getChat).toHaveBeenCalledWith(id));
    await settle();
    expect(createChat).not.toHaveBeenCalled();
    expect(createMessage).not.toHaveBeenCalled();
    // The saved chat is empty, so the student can ask for the opening.
    expect(result.current.canKickoff).toBe(true);
    await act(() => result.current.handleKickoff());
    expect(createChat).not.toHaveBeenCalled();
    expect(createMessage).toHaveBeenCalledTimes(1);
    expect(vi.mocked(createMessage).mock.calls[0].slice(0, 2)).toEqual([
        id,
        "kickoff:開始",
    ]);
});
it("does not open a chat unless the course asks for it", async () => {
    renderHook(() => useCourseChatController(scope), { wrapper });
    await settle();
    expect(createChat).not.toHaveBeenCalled();
});
it("opens a new chat after a restart", async () => {
    storeSentMessage();
    const { result } = openPage(prepareOpening());
    await waitFor(() => expect(result.current.messages).toHaveLength(2));
    act(() => result.current.handleRefresh());
    await waitFor(() => expect(createChat).toHaveBeenCalledTimes(2));
    await settle();
    expect(createMessage).toHaveBeenCalledTimes(2);
});
it("a restart while the opening is prepared sends only the new one", async () => {
    storeSentMessage();
    const pending: ((value: string) => void)[] = [];
    const prepare = vi.fn(
        () => new Promise<string>((resolve) => pending.push(resolve))
    );
    const { result } = openPage(prepare);
    await waitFor(() => expect(pending).toHaveLength(1));
    expect(result.current.kickingOff).toBe(true);
    act(() => result.current.handleRefresh());
    await waitFor(() => expect(pending).toHaveLength(2));
    await act(async () => pending[0]("old"));
    // The discarded opening must not clear the new one's progress.
    expect(result.current.kickingOff).toBe(true);
    expect(createChat).not.toHaveBeenCalled();
    await act(async () => pending[1]("new"));
    await settle();
    expect(createMessage).toHaveBeenCalledTimes(1);
    expect(createMessage).toHaveBeenCalledWith(id, "new");
});
it("leaving before the chat exists sends no opening nobody will see", async () => {
    let created!: (value: { chatID: string }) => void;
    vi.mocked(createChat).mockReturnValue(
        new Promise((resolve) => (created = resolve))
    );
    const { unmount } = openPage(prepareOpening());
    await waitFor(() => expect(createChat).toHaveBeenCalled());
    unmount();
    created({ chatID: id });
    await settle();
    expect(createMessage).not.toHaveBeenCalled();
    expect(readCourseChat(scope)).toBeNull();
});
it("a failed opening waits for the student and leaves the input empty", async () => {
    storeSentMessage();
    vi.mocked(createChat).mockRejectedValueOnce(new ApiError("忙碌中", 503));
    const { result, rerender } = openPage(prepareOpening());
    await waitFor(() => expect(result.current.errorMessage).toBe("忙碌中"));
    expect(result.current.draft).toBe("");
    expect(result.current.kickoffFailed).toBe(true);
    expect(result.current.canKickoff).toBe(true);
    rerender({ active: false });
    rerender({ active: true });
    await settle();
    expect(createChat).toHaveBeenCalledTimes(1);

    await act(() => result.current.handleKickoff());
    await waitFor(() => expect(result.current.messages).toHaveLength(2));
    expect(result.current.errorMessage).toBeNull();
    expect(result.current.canKickoff).toBe(false);
});
it("an opening with an unknown result must be reloaded before a retry", async () => {
    vi.mocked(createMessage).mockRejectedValue(new TypeError("response lost"));
    const { result } = openPage(prepareOpening());
    await waitFor(() => expect(result.current.startupUncertain).toBe(true));
    expect(result.current.canKickoff).toBe(false);
    await act(() => result.current.handleRecover());
    expect(result.current.startupUncertain).toBe(false);
    expect(result.current.canKickoff).toBe(true);
    expect(createMessage).toHaveBeenCalledTimes(1);
});
it("a late read of the empty chat does not hide the opening", async () => {
    let read!: (value: Awaited<ReturnType<typeof getChat>>) => void;
    vi.mocked(getChat).mockReturnValue(
        new Promise((resolve) => (read = resolve))
    );
    let sent!: () => void;
    vi.mocked(createMessage).mockReturnValue(
        new Promise((resolve) => {
            sent = () =>
                resolve({
                    message: {
                        id: "u",
                        content: "開始",
                        role: "user",
                        status: "completed",
                        createdAt: "now",
                    },
                    replyMessageID: "r",
                });
        })
    );
    const { result } = openPage(prepareOpening());
    await waitFor(() => expect(getChat).toHaveBeenCalled());
    await act(async () => sent());
    read({ id, title: "", createdAt: "now", updatedAt: "now", messages: [] });
    await settle();
    expect(result.current.messages).toHaveLength(2);
});
