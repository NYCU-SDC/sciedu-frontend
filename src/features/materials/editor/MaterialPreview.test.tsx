// @vitest-environment jsdom
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from "@testing-library/react";
import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createMemoryRouter, RouterProvider } from "react-router";
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import type { EditorDocument } from "../types";
import MaterialEditor from "./MaterialEditor";
import { exampleDocument } from "./testDocuments";

// The real player runs here; every request it makes goes through these.
const capture = vi.hoisted(() => vi.fn());
vi.mock("@posthog/react", () => ({ usePostHog: () => ({ capture }) }));
vi.mock("./services/editorRepository", () => ({
    saveEditorDocument: vi.fn(() => new Promise(() => {})),
    createText: vi.fn(() => new Promise(() => {})),
    listChatPresets: vi.fn(() => new Promise(() => {})),
}));
const fetchMock = vi.fn();

beforeAll(() => {
    window.matchMedia = ((media: string) => ({
        matches: false,
        media,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
    })) as unknown as typeof window.matchMedia;
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    window.HTMLElement.prototype.scrollTo = vi.fn();
    Object.defineProperty(document, "fonts", { value: new EventTarget() });
    globalThis.ResizeObserver ??= class {
        observe() {}
        unobserve() {}
        disconnect() {}
    } as unknown as typeof ResizeObserver;
});
beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    fetchMock.mockReset().mockRejectedValue(new TypeError("no network"));
    capture.mockReset();
    vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
});

function open(course: EditorDocument) {
    const router = createMemoryRouter(
        [
            {
                path: "/",
                element: <MaterialEditor document={course} onBack={() => {}} />,
            },
        ],
        { initialEntries: ["/"] }
    );
    render(
        <MantineProvider>
            <QueryClientProvider client={new QueryClient()}>
                <RouterProvider router={router} />
            </QueryClientProvider>
        </MantineProvider>
    );
}
const stored = () => JSON.stringify([localStorage, sessionStorage]);

async function preview() {
    fireEvent.click(screen.getByRole("button", { name: "預覽" }));
    return within(await screen.findByRole("dialog"));
}

describe("student preview", () => {
    it("shows unsaved content and leaves the editor as it was", async () => {
        open(exampleDocument());
        fireEvent.change(screen.getByLabelText("頁面標題"), {
            target: { value: "還沒儲存的標題" },
        });
        const student = await preview();
        expect(student.getByText("預覽模式")).toBeTruthy();
        expect(student.getAllByText("還沒儲存的標題").length).toBeGreaterThan(
            0
        );
        expect(student.getByText("共用的說明文字")).toBeTruthy();
        // Looks the same as for students, but must not leave the editor.
        expect(student.getByText("返回教材首頁")).toBeTruthy();
        expect(student.queryByRole("link")).toBeNull();
        expect(student.getByText("你觀察到什麼？")).toBeTruthy();

        fireEvent.click(student.getByRole("button", { name: "關閉預覽" }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(screen.getByLabelText("頁面標題")).toHaveProperty(
            "value",
            "還沒儲存的標題"
        );
    });

    it("answers through to the end without sending or storing anything", async () => {
        open(exampleDocument());
        const before = stored();
        const student = await preview();
        const next = student.getByRole("button", { name: "送出並前往下一頁" });
        fireEvent.click(next);
        expect(await student.findByText("此題為必填")).toBeTruthy();

        fireEvent.click(student.getByRole("radio", { name: "不相同" }));
        fireEvent.click(next);
        // The next page quotes the answer the way a submitted one is quoted.
        expect(await student.findByText("已確認提交")).toBeTruthy();
        expect(
            within(student.getByRole("region", { name: "先前回答" })).getByText(
                "不相同"
            )
        ).toBeTruthy();
        fireEvent.click(
            student
                .getAllByRole("button", { name: "前往下一頁" })
                .find((button) => !button.closest("[hidden]"))!
        );

        expect(fetchMock).not.toHaveBeenCalled();
        expect(capture).not.toHaveBeenCalled();
        expect(stored()).toEqual(before);
        expect(student.getByText("預覽模式")).toBeTruthy();
    });

    it("starts on the selected page and can restart from the first", async () => {
        open(exampleDocument());
        fireEvent.click(screen.getByText("回看先前回答"));
        const student = await preview();
        expect(student.getByText("尚未取得本次回答")).toBeTruthy();
        fireEvent.click(
            student.getByRole("button", { name: "從第 1 頁重新開始" })
        );
        expect(student.queryByText("尚未取得本次回答")).toBeNull();
        expect(student.getByText("你觀察到什麼？")).toBeTruthy();
    });

    it("answers chat with a marked example reply", async () => {
        const course = exampleDocument();
        course.pages[0].presentation.chatEnabled = true;
        open(course);
        const student = await preview();
        expect(student.getByText(/示範回覆.*先提出問題/)).toBeTruthy();
        const box = student.getByPlaceholderText("想問什麼問題？");
        fireEvent.change(box, { target: { value: "為什麼？" } });
        fireEvent.click(student.getByRole("button", { name: "送出" }));
        expect(await student.findByText("為什麼？")).toBeTruthy();
        expect(student.getByText(/示範回覆.*不會傳送給 AI/)).toBeTruthy();
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it("points at the problem when a page cannot be shown", async () => {
        const course = exampleDocument();
        course.pages.shift();
        open(course);
        fireEvent.click(screen.getByRole("button", { name: "預覽" }));
        const drawer = await screen.findByRole("dialog", { name: "問題清單" });
        expect(within(drawer).getByRole("alert").textContent).toBe(
            "預覽前請先修正以下問題。"
        );
    });
});
