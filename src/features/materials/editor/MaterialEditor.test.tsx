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
import { createMemoryRouter, RouterProvider } from "react-router";
import { Toaster } from "sonner";
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import { theme } from "../../../mantineTheme";
import type { EditorDocument } from "../types";
import MaterialEditor from "./MaterialEditor";
import { exampleDocument } from "./testDocuments";

vi.mock("./services/editorRepository", () => ({
    loadEditorDocument: vi.fn(),
    createText: vi.fn(),
    createQuestion: vi.fn(),
    uploadMaterialImage: vi.fn(),
    saveEditorDocument: vi.fn(),
}));

beforeAll(() => {
    Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: vi.fn().mockImplementation((query: string) => ({
            matches: false,
            media: query,
            addListener: vi.fn(),
            removeListener: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(),
        })),
    });
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    globalThis.ResizeObserver ??= class {
        observe() {}
        unobserve() {}
        disconnect() {}
    } as unknown as typeof ResizeObserver;
});

beforeEach(() => {
    vi.clearAllMocks();
});
afterEach(cleanup);

function open(document: EditorDocument = exampleDocument()) {
    const router = createMemoryRouter(
        [
            {
                path: "/edit",
                element: (
                    <MaterialEditor
                        document={document}
                        onBack={() => void router.navigate("/list")}
                    />
                ),
            },
            { path: "/list", element: <p>列表</p> },
        ],
        { initialEntries: ["/edit"] }
    );
    render(
        <MantineProvider theme={theme} env="test">
            <RouterProvider router={router} />
            <Toaster />
        </MantineProvider>
    );
}

const button = (name: string | RegExp) => screen.getByRole("button", { name });
const pageTitles = () =>
    within(screen.getByRole("navigation", { name: "頁面" }))
        .getAllByRole("listitem")
        .map(
            (item) => item.querySelector("[class*=title] > span")?.textContent
        );
const readOnlyDocument = () =>
    exampleDocument("general", {
        editable: false,
        editBlockedReason: "FORMALLY_USED",
    });

describe("shell and pages", () => {
    it("shows the course, its pages and the page settings", () => {
        open();
        expect(screen.getByRole("heading", { level: 1 }).textContent).toContain(
            "general"
        );
        expect(screen.getByText("已儲存至伺服器")).toBeTruthy();
        expect(pageTitles()).toHaveLength(2);
        expect(screen.getByRole("heading", { name: "第 1 頁" })).toBeTruthy();
    });

    it("adds a page after the selected one and undoes it from the toast", async () => {
        open();
        const before = pageTitles();
        fireEvent.click(button("新增頁面"));
        expect(pageTitles()).toEqual([before[0], "新頁面", before[1]]);
        expect(screen.getByRole("heading", { name: "第 2 頁" })).toBeTruthy();
        fireEvent.click(await screen.findByRole("button", { name: "復原" }));
        expect(pageTitles()).toEqual(before);
        expect(screen.getByText("已儲存至伺服器")).toBeTruthy();
    });

    it("moves pages with buttons and by dragging", () => {
        open();
        const [first, second] = pageTitles();
        fireEvent.click(button("下移第 1 頁"));
        expect(pageTitles()).toEqual([second, first]);

        const [target, dragged] = screen.getAllByRole("listitem");
        const dataTransfer = { setData: vi.fn(), effectAllowed: "" };
        fireEvent.dragStart(dragged, { dataTransfer });
        // jsdom boxes are empty, so a negative position is the upper half.
        fireEvent.dragOver(target, { clientY: -1 });
        fireEvent.drop(target, { clientY: -1 });
        expect(pageTitles()).toEqual([first, second]);
    });

    it("asks before deleting a page and says what else is removed", async () => {
        open();
        fireEvent.click(button("刪除第 1 頁"));
        const dialog = await screen.findByRole("dialog");
        expect(dialog.textContent).toContain("1 題會一起刪除");
        expect(dialog.textContent).toContain("其他頁有 1 處先前回答");
        fireEvent.click(within(dialog).getByRole("button", { name: "刪除" }));
        expect(pageTitles()).toHaveLength(1);
        expect(button("刪除第 1 頁")).toHaveProperty("disabled", true);
    });

    it("edits the title and layout, and marks an empty title", () => {
        open();
        fireEvent.change(screen.getByLabelText("頁面標題"), {
            target: { value: "" },
        });
        expect(screen.getByText("頁面標題是空的")).toBeTruthy();
        expect(screen.getByLabelText("1 個問題")).toBeTruthy();
        expect(screen.getByText("有 1 個問題，修正後才會儲存")).toBeTruthy();
        fireEvent.change(screen.getByLabelText("頁面標題"), {
            target: { value: "新標題" },
        });
        expect(screen.queryByText("頁面標題是空的")).toBeNull();
        fireEvent.click(screen.getByLabelText("左右分欄"));
        expect(screen.getAllByRole("listitem")[0].textContent).toContain(
            "左右分欄"
        );
    });

    it("edits course information", async () => {
        open();
        fireEvent.click(button("教材資訊"));
        const dialog = await screen.findByRole("dialog");
        fireEvent.change(within(dialog).getByLabelText(/教材名稱/), {
            target: { value: "新名稱" },
        });
        fireEvent.click(within(dialog).getByRole("button", { name: "套用" }));
        expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
            "新名稱"
        );
        expect(screen.getByText("有未儲存的變更")).toBeTruthy();
    });
});

describe("read-only course", () => {
    it("explains why and offers no way to change content", async () => {
        open(readOnlyDocument());
        expect(screen.getByText(/已在正式實驗中使用/)).toBeTruthy();
        expect(button("複製成新草稿")).toHaveProperty("disabled", true);
        expect(screen.queryByRole("button", { name: "新增頁面" })).toBeNull();
        expect(
            screen.queryByRole("button", { name: "刪除第 1 頁" })
        ).toBeNull();
        expect(
            screen
                .getByLabelText("頁面標題")
                .closest("fieldset")
                ?.hasAttribute("disabled")
        ).toBe(true);
        // Pages can still be browsed.
        fireEvent.click(screen.getByRole("button", { name: /回看先前回答/ }));
        await waitFor(() =>
            expect(
                screen.getByRole("heading", { name: "第 2 頁" })
            ).toBeTruthy()
        );
    });
});
