import type { MaterialContext } from "./materialChat";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { api } from "../utils/api";
import {
    createChat,
    createMessage,
    findCourseChat,
    getChat,
    CHAT_MOCK_ENABLED,
} from "./chat";
vi.mock("../utils/api", () => ({ api: vi.fn() }));
beforeEach(() => vi.clearAllMocks());
afterEach(() => vi.unstubAllEnvs());
const message = {
    id: "user",
    content: "hello",
    role: "user",
    status: "completed",
    createdAt: "now",
    previousID: "00000000-0000-0000-0000-000000000000",
};
it("defaults to real backend, omits unset preset and keeps the distinct reply ID", async () => {
    vi.stubEnv("VITE_CHAT_PRESET", "");
    vi.mocked(api).mockResolvedValue({ message, replyMessageID: "reply" });
    expect(CHAT_MOCK_ENABLED).toBe(false);
    const result = await createMessage("chat", "hello");
    expect(api).toHaveBeenCalledWith("/api/chat/chat", {
        method: "POST",
        body: JSON.stringify({ content: "hello" }),
    });
    expect(result.replyMessageID).toBe("reply");
    expect(result.message.previousID).toBeUndefined();
});
it("sends a configured preset and explicit branch parent, without a model field", async () => {
    vi.stubEnv("VITE_CHAT_PRESET", "teacher-and-peer");
    vi.mocked(api).mockResolvedValue({ message, replyMessageID: "reply" });
    await createMessage("chat", "hello", "parent");
    expect(JSON.parse(vi.mocked(api).mock.calls[0][1]?.body as string)).toEqual(
        { content: "hello", previousID: "parent", preset: "teacher-and-peer" }
    );
});
it("retains canonical structured history and never silently falls back to mock", async () => {
    const structured = {
        ...message,
        parts: [
            {
                id: "p",
                type: "text",
                agent: "teacher",
                agentRunID: "run",
                text: "hello",
            },
        ],
        characters: [{ id: "teacher", displayName: "Teacher", role: "Guide" }],
        agentRuns: [{ id: "run", agent: "teacher" }],
    };
    vi.mocked(api).mockResolvedValue({ id: "chat", messages: [structured] });
    expect((await getChat("chat")).messages[0]).toMatchObject({
        parts: structured.parts,
        characters: structured.characters,
        agentRuns: structured.agentRuns,
    });
    vi.mocked(api).mockRejectedValue(new Error("backend unavailable"));
    await expect(getChat("chat")).rejects.toThrow("backend unavailable");
});
it.each([
    ["scientific-argumentation-dark-room", "augmentation_teacher_and_peer"],
    ["ccm-heart-and-blood", "ccm-agent-rag-test"],
    ["ccm-heart-and-blood", "ccm-agent-test-tw"],
    ["ccm-heart-and-blood-v2", "ccm-agent-rag-test"],
] as const)(
    "uses %s preset %s and decodes history for display",
    async (code, preset) => {
        const { encodeMaterialMessage } = await import("./materialChat");
        const context: MaterialContext = {
            version: 1 as const,
            preset,
            snapshot: {
                capturedAt: "now",
                course: { id: "c", code, title: "教材" },
                experimentId: "e",
                page: {
                    id: "p",
                    title: "頁面",
                    stage: "argumentation",
                    body: "正文",
                    descriptions: ["HIDDEN DESCRIPTION"],
                },
                questions: [],
            },
        };
        const content = encodeMaterialMessage("學生問題", context);
        vi.stubEnv("VITE_CHAT_PRESET", "wrong-global-preset");
        vi.mocked(api).mockResolvedValue({
            message: { ...message, content },
            replyMessageID: "reply",
        });
        const result = await createMessage("chat", content, "parent");
        expect(
            JSON.parse(vi.mocked(api).mock.calls[0][1]?.body as string)
        ).toEqual({ content, previousID: "parent", preset });
        expect(result.message.content).toBe("學生問題");
        expect(result.message.materialContext).toEqual(context);
        vi.mocked(api).mockResolvedValue({
            id: "chat",
            title: content,
            messages: [{ ...message, content }],
        });
        const history = await getChat("chat");
        expect(history.title).toBe("學生問題");
        expect(history.messages[0].content).toBe("學生問題");
    }
);
it("does not retry a rejected material preset with a default role", async () => {
    vi.mocked(api).mockRejectedValue(new Error("preset not found"));
    await expect(
        createMessage(
            "chat",
            "message",
            undefined,
            "augmentation_teacher_and_peer"
        )
    ).rejects.toThrow("preset not found");
    expect(api).toHaveBeenCalledTimes(1);
});
it.each([
    ["chatId", { chatId: "new-shape" }, "new-shape"],
    ["chatID", { chatID: "old-shape" }, "old-shape"],
])("creates a chat from a %s response", async (_field, response, id) => {
    vi.mocked(api).mockResolvedValue(response);
    await expect(createChat()).resolves.toEqual({ chatID: id });
    expect(api).toHaveBeenCalledWith("/api/chat", { method: "POST" });
});
it("rejects a create-chat response without an ID", async () => {
    vi.mocked(api).mockResolvedValue({});
    await expect(createChat()).rejects.toThrow("聊天室 ID");
});

it("looks up and creates the chat of a course page", async () => {
    const courseContext = {
        experimentId: "e",
        courseId: "c",
        pageId: "p",
    };
    vi.mocked(api).mockResolvedValueOnce({ chatId: null });
    expect(await findCourseChat(courseContext)).toBeNull();
    expect(api).toHaveBeenLastCalledWith(
        "/api/chat/course?experimentId=e&courseId=c&pageId=p"
    );
    vi.mocked(api).mockResolvedValueOnce({ chatId: "chat" });
    expect((await createChat(courseContext)).chatID).toBe("chat");
    expect(
        JSON.parse(vi.mocked(api).mock.lastCall![1]?.body as string)
    ).toEqual({ courseContext });
});
it("never sends the default preset with a course that has its own", async () => {
    vi.stubEnv("VITE_CHAT_PRESET", "teacher-and-peer");
    const { encodeMaterialMessage } = await import("./materialChat");
    const wire = encodeMaterialMessage("help", {
        version: 1,
        snapshot: {
            capturedAt: "now",
            course: { id: "c", code: "MY-OWN-COURSE", title: "教材" },
            experimentId: "e",
            page: {
                id: "p",
                title: "頁面",
                stage: "general",
                body: "正文",
                descriptions: [],
                mentalSet: null,
                notice: null,
            },
            questions: [],
            pageQuestionIds: [],
        },
    } as unknown as MaterialContext);
    vi.mocked(api).mockResolvedValue({ message, replyMessageID: "reply" });
    await createMessage("chat", wire);
    expect(
        JSON.parse(vi.mocked(api).mock.calls[0][1]?.body as string)
    ).not.toHaveProperty("preset");
});
