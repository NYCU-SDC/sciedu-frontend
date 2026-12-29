// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import CourseChat from "./CourseChat";
import type { CourseChatController } from "./useCourseChatController";

afterEach(cleanup);
function show(patch: Partial<CourseChatController>) {
    const controller = {
        title: "教材",
        chat: { status: "idle", error: null, recoveryMessage: null },
        messages: [],
        busy: false,
        creating: false,
        looking: false,
        unavailable: false,
        restartDisabled: false,
        startupUncertain: false,
        draft: "",
        setDraft: vi.fn(),
        errorMessage: null,
        kickingOff: false,
        kickoffFailed: false,
        canKickoff: false,
        handleKickoff: vi.fn(),
        handleSend: vi.fn(),
        ...patch,
    } as unknown as CourseChatController;
    render(
        <QueryClientProvider client={new QueryClient()}>
            <MemoryRouter>
                <CourseChat controller={controller} />
            </MemoryRouter>
        </QueryClientProvider>
    );
    return controller;
}
it("tells the student the AI is preparing and blocks input meanwhile", () => {
    show({ kickingOff: true, creating: true, busy: true });
    expect(screen.getByText("AI 正在準備問題…")).toBeTruthy();
    expect(screen.queryByText("正在建立對話…")).toBeNull();
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).disabled).toBe(
        true
    );
});
it("shows a failed opening once, with a retry button", () => {
    const controller = show({
        errorMessage: "忙碌中",
        kickoffFailed: true,
        canKickoff: true,
    });
    expect(screen.getAllByText("忙碌中")).toHaveLength(1);
    expect(screen.queryByText("重新載入結果")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "重試" }));
    expect(controller.handleKickoff).toHaveBeenCalledTimes(1);
});
it("offers the opening for a saved chat without messages", () => {
    show({ canKickoff: true });
    expect(screen.getByRole("button", { name: "請 AI 開始對話" })).toBeTruthy();
});
it("blocks input and restarting while the chat cannot be used", () => {
    show({ unavailable: true, restartDisabled: true, draft: "還沒送出" });
    const box = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect(box.disabled).toBe(true);
    expect(box.value).toBe("還沒送出");
    expect((screen.getByTitle("重新開始") as HTMLButtonElement).disabled).toBe(
        true
    );
});
