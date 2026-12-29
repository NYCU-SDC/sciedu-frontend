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
import { ApiError } from "../../../shared/utils/api";
import MaterialEditor from "./MaterialEditor";
import { createLocalCopy } from "./services/localCopy";
import {
    copyCourse,
    listChatPresets,
    loadEditorDocument,
    publishCourse,
    saveEditorDocument,
    uploadMaterialImage,
} from "./services/editorRepository";
import { exampleDocument } from "./testDocuments";

vi.mock("./services/editorRepository", () => ({
    copyCourse: vi.fn(),
    listChatPresets: vi.fn(),
    loadEditorDocument: vi.fn(),
    publishCourse: vi.fn(),
    createText: vi.fn(),
    createQuestion: vi.fn(),
    uploadMaterialImage: vi.fn(),
    saveEditorDocument: vi.fn(),
}));

vi.mock("./services/localCopy", () => ({ createLocalCopy: vi.fn() }));

const matchMedia = (query: string) =>
    ({
        matches: false,
        media: query,
        addListener: () => {},
        removeListener: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        dispatchEvent: () => false,
    }) as unknown as MediaQueryList;

beforeAll(() => {
    Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: vi.fn(),
    });
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    // Missing in jsdom; Mantine's autosize textarea listens to it.
    Object.defineProperty(document, "fonts", { value: new EventTarget() });
    globalThis.ResizeObserver ??= class {
        observe() {}
        unobserve() {}
        disconnect() {}
    } as unknown as typeof ResizeObserver;
});

beforeEach(() => {
    vi.resetAllMocks();
    localStorage.clear();
    vi.mocked(window.matchMedia).mockImplementation(matchMedia);
    vi.mocked(saveEditorDocument).mockRejectedValue(new TypeError("net"));
});
afterEach(cleanup);

const onReload = vi.fn();
const onOpenCourse = vi.fn();

function open(document: EditorDocument = exampleDocument(), account?: string) {
    const router = createMemoryRouter(
        [
            {
                path: "/edit",
                element: (
                    <MaterialEditor
                        document={document}
                        account={account}
                        onReload={onReload}
                        onOpenCourse={onOpenCourse}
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
            <Toaster />
            <QueryClientProvider client={new QueryClient()}>
                <RouterProvider router={router} />
            </QueryClientProvider>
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

    it("ignores 「復原」 on a toast from an earlier step", async () => {
        open();
        fireEvent.click(button("新增頁面"));
        const old = (await screen.findByText("已新增頁面")).closest("li")!;
        fireEvent.click(button("下移第 1 頁"));
        const moved = pageTitles();
        fireEvent.click(within(old).getByRole("button", { name: "復原" }));
        expect(pageTitles()).toEqual(moved);
    });

    it("keeps the undo toast after a second change", async () => {
        open();
        fireEvent.click(button("新增頁面"));
        fireEvent.click(button("下移第 1 頁"));
        // Let sonner's delayed dismissal of the first toast run.
        await new Promise((resolve) => setTimeout(resolve, 400));
        fireEvent.click(
            within(
                screen.getByText("已將第 1 頁移到第 2 頁").closest("li")!
            ).getByRole("button", { name: "復原" })
        );
        expect(pageTitles()[1]).toBe("新頁面");
    });

    it("gives a static page a neutral label", async () => {
        open();
        fireEvent.click(button("進階設定"));
        fireEvent.click(
            await screen.findByRole("switch", { name: /靜態示意頁/ })
        );
        expect(
            screen.getByLabelText<HTMLInputElement>("示意圖的標示文字").value
        ).toBe("靜態示意圖");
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

const questionTitles = () =>
    screen
        .getAllByRole("button", { name: /^選取題目/ })
        .map(
            (overlay) => overlay.parentElement!.querySelector("h3")?.textContent
        );
const insert = async (gap: number, item: RegExp) => {
    fireEvent.click(screen.getAllByRole("button", { name: "插入" })[gap]);
    fireEvent.click(await screen.findByRole("menuitem", { name: item }));
};

describe("canvas", () => {
    it("shows the page as students see it", () => {
        open();
        expect(screen.getByText("共用的說明文字")).toBeTruthy();
        expect(screen.getByText("你觀察到什麼？")).toBeTruthy();
        expect(screen.getByRole("img").getAttribute("src")).toContain(
            "/api/content/media/00000000-0000-4000-8000-000000000101"
        );
        expect(button("沒有問題")).toBeTruthy();
    });

    it("selects by click and keyboard, and the background clears it", () => {
        open();
        const card = button("選取圖文卡");
        fireEvent.click(card);
        expect(card.getAttribute("aria-pressed")).toBe("true");
        const text = button("選取圖文卡第 1 項：文字");
        fireEvent.keyDown(text, { key: "Enter" });
        expect(text.getAttribute("aria-pressed")).toBe("true");
        fireEvent.click(screen.getByText(/^題目區/));
        expect(card.getAttribute("aria-pressed")).toBe("false");
    });

    it("inserts questions at either end and switches to a column at the fourth", async () => {
        open(exampleDocument("sciarg"));
        await insert(0, /^題目/);
        await waitFor(() => expect(questionTitles()).toHaveLength(2));
        expect(questionTitles()[0]).toBe("題目 1");
        expect(button("選取題目 1").getAttribute("aria-pressed")).toBe("true");
        expect(screen.getAllByText("題目 1 的題幹是空的")).toHaveLength(2);
        await insert(1, /^題目/);
        await waitFor(() => expect(questionTitles()).toHaveLength(3));
        await insert(1, /^題目/);
        expect(
            await screen.findByText("這頁已有 4 題，已改為縱向排列")
        ).toBeTruthy();
        fireEvent.click(button("返回頁面設定"));
        expect(screen.getByLabelText("橫向")).toHaveProperty("disabled", true);
    });

    it("explains why an answer reference cannot be added on the first page", async () => {
        open();
        fireEvent.click(screen.getAllByRole("button", { name: "插入" })[0]);
        const item = await screen.findByRole("menuitem", { name: /先前回答/ });
        expect(item.textContent).toContain("前面的頁面沒有題目可以引用");
        expect(item).toHaveProperty("disabled", true);
    });

    it("reorders questions by dragging", async () => {
        open();
        await insert(1, /^題目/);
        await waitFor(() => expect(questionTitles()).toHaveLength(2));
        const [first, second] = screen
            .getAllByRole("button", { name: /^選取題目/ })
            .map((overlay) => overlay.closest("[draggable]")!);
        fireEvent.dragStart(second, {
            dataTransfer: { setData: vi.fn(), effectAllowed: "" },
        });
        fireEvent.drop(first, { clientY: -1 });
        expect(questionTitles()).toEqual(["題目 1", "題目 2｜你的觀察"]);
    });
});

describe("reading card panel", () => {
    const openCard = () => {
        open();
        fireEvent.click(button("選取圖文卡第 1 項：文字"));
    };

    it("edits Markdown, shows it on the canvas and leaves the shared text alone", () => {
        openCard();
        fireEvent.change(screen.getByLabelText("文字內容"), {
            target: { value: "**新內容**" },
        });
        expect(screen.getByText("新內容", { selector: "strong" })).toBeTruthy();
        fireEvent.click(screen.getByRole("button", { name: /回看先前回答/ }));
        expect(screen.getByText("共用的說明文字")).toBeTruthy();
    });

    it("formats from the toolbar and previews in the large editor", async () => {
        openCard();
        const input = screen.getByLabelText<HTMLTextAreaElement>("文字內容");
        input.setSelectionRange(0, 2);
        fireEvent.click(button("粗體"));
        expect(input.value).toBe("**共用**的說明文字");
        expect(input.selectionStart).toBe(2);

        fireEvent.click(button("展開編輯"));
        const dialog = await screen.findByRole("dialog");
        fireEvent.change(within(dialog).getByLabelText("編輯"), {
            target: { value: "## 大標題" },
        });
        expect(
            within(dialog).getByRole("heading", { name: "大標題" })
        ).toBeTruthy();
    });

    it("adds, reorders and removes children but keeps the last text", () => {
        openCard();
        expect(button("刪除第 1 項")).toHaveProperty("disabled", true);
        const card = () =>
            within(screen.getByRole("complementary", { name: "內容設定" }))
                .getAllByRole("listitem")
                .map((item) => item.textContent);
        fireEvent.click(button("模擬"));
        expect(card()).toHaveLength(3);
        expect(card()[2]).toContain("心臟模擬");
        fireEvent.click(button("上移第 3 項"));
        expect(card()[1]).toContain("心臟模擬");
        fireEvent.click(button("刪除第 2 項"));
        expect(card()).toHaveLength(2);
    });

    it("shows children in order when stacked, and texts first when split", () => {
        openCard();
        const canvas = () =>
            screen
                .getAllByRole("button", { name: /^選取圖文卡第/ })
                .map((item) => item.getAttribute("aria-label"));
        const hint = () => screen.queryByText(/目前是左右分欄/);
        fireEvent.click(button("文字"));
        expect(canvas()).toEqual([
            "選取圖文卡第 1 項：文字",
            "選取圖文卡第 2 項：圖片",
            "選取圖文卡第 3 項：文字",
        ]);
        expect(hint()).toBeNull();

        fireEvent.click(button(/返回頁面設定/));
        fireEvent.click(screen.getByLabelText("左右分欄"));
        expect(canvas()).toEqual([
            "選取圖文卡第 1 項：文字",
            "選取圖文卡第 3 項：文字",
            "選取圖文卡第 2 項：圖片",
        ]);
        fireEvent.click(button("選取圖文卡第 1 項：文字"));
        expect(hint()).toBeTruthy();
    });

    it("puts adjacent images side by side, and before the simulation when split", () => {
        const document = exampleDocument();
        const [page] = document.pages;
        const group = page.presentation.nodes[0];
        if (group.kind !== "reading-group") throw new Error("unexpected node");
        const image = group.children.find((child) => child.kind === "image")!;
        const block = page.blocks.find(({ id }) => id === image.blockId)!;
        page.blocks.push({ ...block, id: "block-2" });
        group.children.push(
            { kind: "simulation", id: "sim-1", simulationId: "ccm-heart-v1" },
            { ...image, id: "image-2", blockId: "block-2" }
        );
        open(document);
        const item = (name: string) => button(`選取圖文卡${name}`);
        const row = () =>
            item("第 2 項：圖片").closest("[data-image-count]") as HTMLElement;
        // Stacked keeps the order: the simulation separates the images.
        expect(row()).toBeNull();

        fireEvent.click(screen.getByLabelText("左右分欄"));
        expect(row().dataset.imageCount).toBe("2");
        expect(row().contains(item("第 4 項：圖片"))).toBe(true);
        expect(
            row().compareDocumentPosition(item("第 3 項：模擬")) &
                Node.DOCUMENT_POSITION_FOLLOWING
        ).toBeTruthy();
    });

    it("allows one simulation and offers it again once removed", () => {
        openCard();
        const add = () => button("模擬");
        fireEvent.click(add());
        expect(add()).toHaveProperty("disabled", true);
        expect(screen.getByText("一張圖文卡最多 1 個模擬。")).toBeTruthy();
        fireEvent.click(button("刪除第 3 項"));
        expect(add()).toHaveProperty("disabled", false);
    });

    it("marks a second simulation that is already in the course", () => {
        const document = exampleDocument();
        const group = document.pages[0].presentation.nodes[0];
        if (group.kind !== "reading-group") throw new Error("unexpected node");
        for (const id of ["sim-1", "sim-2"])
            group.children.push({
                kind: "simulation",
                id,
                simulationId: "ccm-heart-v1",
            });
        open(document);
        expect(screen.getByText("1 個問題")).toBeTruthy();
        fireEvent.click(button("選取圖文卡第 4 項：模擬"));
        const panel = screen.getByRole("complementary", { name: "內容設定" });
        expect(within(panel).getByText("一張圖文卡最多 1 個模擬")).toBeTruthy();
        fireEvent.click(button("刪除第 4 項"));
        expect(screen.getByText("沒有問題")).toBeTruthy();
    });

    it("warns that deleting the card blocks saving", async () => {
        openCard();
        fireEvent.click(button("刪除圖文卡"));
        const dialog = await screen.findByRole("dialog");
        expect(dialog.textContent).toContain("補回圖文卡才能儲存");
        fireEvent.click(within(dialog).getByRole("button", { name: "刪除" }));
        expect(
            screen.getByText("這頁沒有圖文卡。需要放文字、圖片或模擬時再新增。")
        ).toBeTruthy();
        expect(screen.getByText("有 1 個問題，修正後才會儲存")).toBeTruthy();
    });
});

describe("image editor", () => {
    beforeEach(() => {
        URL.createObjectURL = () => "blob:preview";
        URL.revokeObjectURL = vi.fn();
    });

    it("uploads a chosen file and keeps its description", async () => {
        vi.mocked(uploadMaterialImage)
            .mockRejectedValueOnce(new TypeError("network"))
            .mockResolvedValueOnce({ id: "server-image" });
        open();
        fireEvent.click(button("選取圖文卡第 1 項：文字"));
        fireEvent.click(button("圖片"));
        expect(screen.getByText("有 1 項未完成內容，只存在本機")).toBeTruthy();
        fireEvent.change(screen.getByLabelText("這張圖在呈現什麼？"), {
            target: { value: "心臟剖面圖" },
        });
        fireEvent.change(screen.getByLabelText("選擇圖片檔案"), {
            target: {
                files: [new File(["x"], "heart.png", { type: "image/png" })],
            },
        });
        expect((await screen.findByRole("alert")).textContent).toBe(
            "上傳失敗，請重試"
        );
        fireEvent.click(button("重試"));
        expect(
            await screen.findByRole("button", { name: "更換圖片" })
        ).toBeTruthy();
        expect(screen.getByText("有未儲存的變更")).toBeTruthy();
        expect(screen.getByAltText("心臟剖面圖").getAttribute("src")).toBe(
            "blob:preview"
        );
    });
});

describe("question panel", () => {
    it("edits the stem and marks it when empty", () => {
        open();
        fireEvent.click(button("選取題目 1"));
        fireEvent.change(screen.getByLabelText("題幹"), {
            target: { value: "" },
        });
        // On the canvas and next to the field.
        expect(screen.getAllByText("題目 1 的題幹是空的")).toHaveLength(2);
        expect(screen.getByText("（尚未輸入題幹）")).toBeTruthy();
    });

    it("edits options and reports duplicates", () => {
        open();
        fireEvent.click(button("選取題目 1"));
        fireEvent.click(screen.getByLabelText("文字作答"));
        expect(screen.queryByLabelText("選項 1")).toBeNull();
        fireEvent.click(screen.getByLabelText("選項作答"));
        // Options come back after switching the type and back.
        expect(screen.getByLabelText<HTMLInputElement>("選項 1").value).toBe(
            "相同"
        );
        fireEvent.change(screen.getByLabelText("選項 2"), {
            target: { value: "相同" },
        });
        expect(screen.getAllByText(/重複/).length).toBeGreaterThan(1);
        expect(button("刪除選項 1")).toHaveProperty("disabled", true);
    });

    it("confirms before deleting a question used elsewhere", async () => {
        open();
        fireEvent.click(button("選取題目 1"));
        fireEvent.click(button("刪除題目"));
        const dialog = await screen.findByRole("dialog");
        expect(dialog.textContent).toContain("1 處先前回答引用（第 2 頁）");
    });

    it("only lets a graded choice question be moved or deleted", () => {
        const document = exampleDocument();
        const [question] = document.resources.questions;
        question.type = "CHOICE";
        question.options = [
            { id: "a", label: "A", content: "會" },
            { id: "b", label: "B", content: "不會" },
        ];
        const node = document.pages[0].presentation.nodes.at(-1)!;
        if (node.kind === "question") node.input = { kind: "choice" };
        open(document);
        fireEvent.click(button("選取題目 1"));
        expect(screen.getByText(/有標準答案的選擇題/)).toBeTruthy();
        expect(screen.getByLabelText("題幹")).toHaveProperty("readOnly", true);
        expect(screen.queryByLabelText("選項作答")).toBeNull();
        expect(button("刪除題目")).toHaveProperty("disabled", false);
    });
});

describe("answer reference panel", () => {
    it("offers only earlier questions and labels the picked ones", async () => {
        open(exampleDocument());
        fireEvent.click(screen.getByRole("button", { name: /回看先前回答/ }));
        await insert(0, /^題目/);
        fireEvent.click(
            await screen.findByRole("button", { name: "選取先前回答" })
        );
        fireEvent.click(button("刪除第 1 列"));
        expect(screen.getAllByText("還沒有選擇題目")).toHaveLength(2);

        fireEvent.click(button("選擇題目"));
        const dialog = await screen.findByRole("dialog");
        const [earlier, own] = within(dialog).getAllByRole("radio");
        expect(own).toHaveProperty("disabled", true);
        expect(
            within(dialog).getByRole("button", { name: "確定" })
        ).toHaveProperty("disabled", true);
        fireEvent.click(earlier);
        fireEvent.click(within(dialog).getByRole("button", { name: "確定" }));
        fireEvent.click(screen.getByLabelText(/^表格/));
        expect(
            screen.getByLabelText<HTMLInputElement>("第 1 列的標籤").value
        ).toBe("第 1 頁：你觀察到什麼？");
    });

    it("opens the picker right after inserting a reference", async () => {
        open();
        fireEvent.click(button("新增頁面"));
        await insert(1, /先前回答/);
        expect(
            await screen.findByRole("dialog", { name: "選擇要引用的題目" })
        ).toBeTruthy();
    });
});

describe("issue list", () => {
    it("groups issues by page, tags them, and jumps to the content", async () => {
        open();
        fireEvent.click(button("新增頁面"));
        fireEvent.change(screen.getByLabelText("頁面標題"), {
            target: { value: "" },
        });
        fireEvent.click(screen.getByRole("button", { name: /觀察與作答/ }));
        fireEvent.click(button("選取圖文卡"));
        fireEvent.click(button("圖片"));
        fireEvent.click(button("返回頁面設定"));

        // An empty page is only checked when publishing, so it is not counted.
        fireEvent.click(button("2 個問題"));
        const drawer = await screen.findByRole("dialog", { name: "問題清單" });
        expect(
            within(drawer)
                .getAllByRole("heading", { level: 3 })
                .map((heading) => heading.textContent)
        ).toEqual(["第 1 頁 · 觀察與作答", "第 2 頁 · （未命名）"]);
        const items = within(drawer)
            .getAllByRole("listitem")
            .map((item) => item.textContent);
        expect(items).toEqual([
            "未完成尚未選擇圖片圖文卡",
            "頁面標題是空的頁面設定",
            "發布時檢查這頁還沒有內容頁面設定",
        ]);

        fireEvent.click(
            within(drawer).getByRole("button", { name: /尚未選擇圖片/ })
        );
        expect(
            button("選取圖文卡第 3 項：圖片").getAttribute("aria-pressed")
        ).toBe("true");
        fireEvent.click(
            within(drawer).getByRole("button", { name: /頁面標題是空的/ })
        );
        expect(screen.getByRole("heading", { name: "第 2 頁" })).toBeTruthy();
        // Still open, to continue with the next one.
        expect(within(drawer).getAllByRole("listitem")).toHaveLength(3);
    });

    it("opens course information for issues outside any page", async () => {
        const document = exampleDocument("general", { title: "" });
        open(document);
        fireEvent.click(button("1 個問題"));
        fireEvent.click(
            await screen.findByRole("button", { name: /教材名稱是空的/ })
        );
        expect(
            await screen.findByRole("dialog", { name: "教材資訊" })
        ).toBeTruthy();
    });
});

describe("saving and leaving", () => {
    const rename = (value: string) =>
        fireEvent.change(screen.getByLabelText("頁面標題"), {
            target: { value },
        });

    it("saves by itself and reports it", async () => {
        const document = exampleDocument();
        vi.mocked(saveEditorDocument).mockResolvedValue({
            ...document,
            revision: 2,
        });
        open(document);
        rename("新標題");
        expect(screen.getByText("有未儲存的變更")).toBeTruthy();
        expect(
            await screen.findByText("已儲存至伺服器", {}, { timeout: 2000 })
        ).toBeTruthy();
        const [, request] = vi.mocked(saveEditorDocument).mock.calls[0];
        expect(request.expectedRevision).toBe(1);
        expect(request.document.pages[0].title).toBe("新標題");
    });

    it("holds a published course to the publish rules", () => {
        open(exampleDocument("general", { status: "PUBLISHED" }));
        fireEvent.click(button("新增頁面"));
        expect(screen.getByText("有 1 個問題，修正後才會儲存")).toBeTruthy();
    });

    it("explains a refused save and tries again on request", async () => {
        vi.mocked(saveEditorDocument).mockRejectedValue(
            new ApiError("頁面版型不符合規則", 422)
        );
        open();
        rename("新標題");
        const alert = await screen.findByRole("alert", {}, { timeout: 2000 });
        expect(alert.textContent).toContain("頁面版型不符合規則");
        fireEvent.click(within(alert).getByRole("button", { name: "重試" }));
        await waitFor(() =>
            expect(saveEditorDocument).toHaveBeenCalledTimes(2)
        );
    });

    it("saves on the way out and leaves by itself", async () => {
        const document = exampleDocument();
        vi.mocked(saveEditorDocument).mockResolvedValue({
            ...document,
            revision: 2,
        });
        open(document);
        rename("新標題");
        fireEvent.click(button("返回教材列表"));
        expect(await screen.findByText("列表")).toBeTruthy();
        expect(saveEditorDocument).toHaveBeenCalledTimes(1);
    });

    it("restores unsaved content for the same account", async () => {
        open(exampleDocument(), "author@example.test");
        rename("沒存到");
        fireEvent.click(button("返回教材列表"));
        const dialog = await screen.findByRole("dialog", {
            name: "離開編輯器？",
        });
        expect(dialog.textContent).toContain("變更會留在這台電腦");
        fireEvent.click(
            within(dialog).getByRole("button", { name: "直接離開" })
        );
        expect(await screen.findByText("列表")).toBeTruthy();
        cleanup();
        open(exampleDocument(), "author@example.test");
        expect(screen.getByLabelText<HTMLInputElement>("頁面標題").value).toBe(
            "沒存到"
        );
        expect(await screen.findByText(/已還原這台電腦/)).toBeTruthy();
    });

    describe("conflict", () => {
        const latest = exampleDocument("general", {
            revision: 7,
            title: "對方改的名稱",
        });
        const conflict = async () => {
            vi.mocked(saveEditorDocument).mockRejectedValue(
                new ApiError("x", 409, {
                    type: "urn:sciedu:problem:REVISION_CONFLICT",
                })
            );
            vi.mocked(loadEditorDocument).mockResolvedValue(latest);
            open();
            rename("我的標題");
            return screen.findByRole(
                "dialog",
                { name: "教材已被其他人修改" },
                { timeout: 2000 }
            );
        };

        it("shows both versions and asks before dropping the local one", async () => {
            const dialog = within(await conflict());
            expect(await dialog.findByText("對方改的名稱")).toBeTruthy();
            expect(dialog.getAllByText("我的標題").length).toBeGreaterThan(0);
            fireEvent.click(
                dialog.getByRole("button", { name: "載入最新版本" })
            );
            expect(onReload).not.toHaveBeenCalled();
            fireEvent.click(
                dialog.getByRole("button", { name: "刪除我的變更" })
            );
            expect(onReload).toHaveBeenCalledWith(latest);
        });

        it("saves the local version as a copy", async () => {
            vi.mocked(createLocalCopy).mockReturnValue(async () => ({
                courseId: "new-course",
                warnings: [],
            }));
            const dialog = within(await conflict());
            fireEvent.click(
                dialog.getByRole("button", { name: "把我的版本另存副本" })
            );
            fireEvent.click(
                await screen.findByRole("button", { name: "建立副本並開啟" })
            );
            await waitFor(() =>
                expect(onOpenCourse).toHaveBeenCalledWith("new-course")
            );
        });

        it("can be put off and opened again", async () => {
            const dialog = within(await conflict());
            fireEvent.click(dialog.getByRole("button", { name: "稍後決定" }));
            await waitFor(() =>
                expect(screen.queryByRole("dialog")).toBeNull()
            );
            fireEvent.click(button("比較並處理"));
            expect(
                await screen.findByRole("dialog", {
                    name: "教材已被其他人修改",
                })
            ).toBeTruthy();
        });
    });

    describe("chat settings", () => {
        const presets = [
            { id: "teacher", description: "引導的老師" },
            { id: "peer", description: "一起討論的同學" },
        ];
        const picker = () => screen.findByRole("combobox", { name: /AI 設定/ });
        const selected = (presetId: string) =>
            exampleDocument("general", {
                preset: {
                    selection: "SELECTED",
                    presetId,
                    availability: "AVAILABLE",
                },
            });
        const withChat = (course: EditorDocument) => {
            course.pages[0].presentation.chatEnabled = true;
            return course;
        };

        it("turns the chat on, asks for a preset and saves both", async () => {
            vi.mocked(listChatPresets).mockResolvedValue(presets);
            open();
            expect(screen.queryByText(/AI 設定（/)).toBeNull();
            expect(
                screen.getByRole("radio", { name: "同儕聊天" })
            ).toHaveProperty("disabled", true);
            fireEvent.click(screen.getByRole("radio", { name: "LLM 聊天" }));
            expect(screen.getAllByText(/請先選擇 AI 設定/)).not.toHaveLength(0);

            fireEvent.click(await picker());
            fireEvent.click(await screen.findByText("一起討論的同學"));
            expect(screen.queryByText(/請先選擇 AI 設定/)).toBeNull();
            await waitFor(
                () => {
                    const [, request] =
                        vi.mocked(saveEditorDocument).mock.lastCall!;
                    expect(request.document.presetId).toBe("peer");
                    expect(
                        request.document.pages[0].presentation.chatEnabled
                    ).toBe(true);
                },
                { timeout: 3000 }
            );
        });

        it("says when the chosen preset no longer exists", async () => {
            vi.mocked(listChatPresets).mockResolvedValue(presets);
            open(withChat(selected("gone")));
            expect(await screen.findByText(/已下架/)).toBeTruthy();
            expect(await picker()).toHaveProperty("value", "gone");
        });

        it("keeps the choice when the list cannot be loaded", async () => {
            vi.mocked(listChatPresets).mockRejectedValue(
                new ApiError("目前讀取不到清單", 503)
            );
            open(withChat(selected("teacher")));
            expect(
                await screen.findByText("目前讀取不到清單", undefined, {
                    timeout: 3000,
                })
            ).toBeTruthy();
            expect(screen.queryByText(/已下架/)).toBeNull();
            expect(await picker()).toHaveProperty("value", "teacher");
            vi.mocked(listChatPresets).mockResolvedValue(presets);
            fireEvent.click(button("重新讀取"));
            await waitFor(() =>
                expect(screen.getAllByText("引導的老師")).not.toHaveLength(0)
            );
            expect(screen.queryByText("目前讀取不到清單")).toBeNull();
        });
    });

    it("leaves freely when nothing changed", async () => {
        open();
        fireEvent.click(button("返回教材列表"));
        expect(await screen.findByText("列表")).toBeTruthy();
    });

    it("warns before leaving with unsaved changes", async () => {
        open();
        const unload = () => {
            const event = new Event("beforeunload", { cancelable: true });
            window.dispatchEvent(event);
            return event.defaultPrevented;
        };
        expect(unload()).toBe(false);
        rename("新標題");
        expect(unload()).toBe(true);
        fireEvent.click(button("返回教材列表"));
        const dialog = await screen.findByRole("dialog", {
            name: "離開編輯器？",
        });
        fireEvent.click(
            within(dialog).getByRole("button", { name: "留在這裡" })
        );
        expect(screen.getByLabelText<HTMLInputElement>("頁面標題").value).toBe(
            "新標題"
        );
        fireEvent.click(button("返回教材列表"));
        fireEvent.click(
            await screen.findByRole("button", { name: "不儲存，直接離開" })
        );
        expect(await screen.findByText("列表")).toBeTruthy();
    });
});

describe("publishing", () => {
    it("opens the issue list instead when something must be fixed", async () => {
        open();
        fireEvent.click(button("新增頁面"));
        fireEvent.click(button("發布"));
        const drawer = await screen.findByRole("dialog", { name: "問題清單" });
        expect(within(drawer).getByRole("alert").textContent).toBe(
            "發布前請先修正以下問題。"
        );
        expect(within(drawer).getByText("這頁還沒有內容")).toBeTruthy();
        expect(publishCourse).not.toHaveBeenCalled();
    });

    it("asks first, then shows the new status and warnings", async () => {
        vi.mocked(publishCourse).mockResolvedValue({
            status: "PUBLISHED",
            revision: 2,
            warnings: [{ code: "PRESET_REMOVED", message: "english" }],
        });
        open();
        fireEvent.click(button("發布"));
        expect(publishCourse).not.toHaveBeenCalled();
        fireEvent.click(
            await screen.findByRole("button", { name: "確認發布" })
        );
        expect(await screen.findByText(/AI 設定已下架/)).toBeTruthy();
        fireEvent.click(button("知道了"));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        expect(button("已發布")).toHaveProperty("disabled", true);
    });

    it("keeps the draft and explains a refusal", async () => {
        vi.mocked(publishCourse).mockRejectedValue(
            new ApiError("教材版面設定有誤", 422)
        );
        open();
        fireEvent.click(button("發布"));
        fireEvent.click(
            await screen.findByRole("button", { name: "確認發布" })
        );
        expect((await screen.findByRole("alert")).textContent).toContain(
            "教材版面設定有誤"
        );
        expect(button("再試一次")).toBeTruthy();
    });

    it("loads the latest version when the course has moved on", async () => {
        const latest = exampleDocument("general", { revision: 7 });
        vi.mocked(loadEditorDocument).mockResolvedValue(latest);
        vi.mocked(publishCourse).mockRejectedValue(
            new ApiError("x", 409, {
                type: "urn:sciedu:problem:REVISION_CONFLICT",
            })
        );
        open();
        fireEvent.click(button("發布"));
        fireEvent.click(
            await screen.findByRole("button", { name: "確認發布" })
        );
        await waitFor(() => expect(onReload).toHaveBeenCalledWith(latest));
    });
});

describe("read-only course", () => {
    it("copies it to a new draft and says what was not copied", async () => {
        const copy = exampleDocument("general", {
            id: "new-course",
            warnings: [
                { code: "CORRECT_ANSWER_NOT_COPIED", message: "english" },
            ],
        });
        vi.mocked(copyCourse)
            .mockRejectedValueOnce(new ApiError("x", 409))
            .mockResolvedValueOnce(copy);
        open(readOnlyDocument());
        fireEvent.click(button("複製成新草稿"));
        const code = await screen.findByLabelText(/新教材代碼/);
        fireEvent.click(button("建立副本並開啟"));
        expect(await screen.findByText(/代碼已被使用/)).toBeTruthy();
        fireEvent.change(code, { target: { value: "GEN-2" } });
        fireEvent.click(button("建立副本並開啟"));
        await waitFor(() =>
            expect(onOpenCourse).toHaveBeenCalledWith("new-course")
        );
        const [first, second] = vi.mocked(copyCourse).mock.calls;
        expect(second[0]).toBe("course-1");
        expect(second[1]).toMatchObject({
            expectedSourceRevision: 1,
            code: "GEN-2",
        });
        expect(second[2]).not.toBe(first[2]);
        expect(await screen.findByText(/標準答案沒有一起複製/)).toBeTruthy();
    });

    it("can go back to the saved version when edits came too late", async () => {
        const latest = readOnlyDocument();
        vi.mocked(saveEditorDocument).mockRejectedValue(
            new ApiError("x", 409, {
                type: "urn:sciedu:problem:COURSE_NOT_EDITABLE",
            })
        );
        vi.mocked(loadEditorDocument).mockResolvedValue(latest);
        open();
        fireEvent.change(screen.getByLabelText("頁面標題"), {
            target: { value: "太晚了" },
        });
        fireEvent.click(
            await screen.findByRole(
                "button",
                { name: "捨棄我的變更" },
                { timeout: 3000 }
            )
        );
        expect(onReload).not.toHaveBeenCalled();
        fireEvent.click(
            await screen.findByRole("button", { name: "捨棄變更" })
        );
        await waitFor(() => expect(onReload).toHaveBeenCalledWith(latest));
    });

    it("explains why and offers no way to change content", async () => {
        open(readOnlyDocument());
        expect(screen.getByText(/已在正式實驗中使用/)).toBeTruthy();
        expect(screen.queryByRole("button", { name: "發布" })).toBeNull();
        expect(screen.queryByRole("button", { name: "新增頁面" })).toBeNull();
        expect(
            screen.queryByRole("button", { name: "刪除第 1 頁" })
        ).toBeNull();
        expect(screen.queryByRole("button", { name: "插入" })).toBeNull();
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
