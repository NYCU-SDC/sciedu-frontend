import { describe, expect, it } from "vitest";
import { exampleDocument } from "../testDocuments";
import { movePage, setPageTitle, setPreset, setText } from "./commands";
import { compareDocuments } from "./differences";
import { createEditorStore } from "./editorStore";

describe("compareDocuments", () => {
    it("finds nothing in the same document", () => {
        const store = createEditorStore(exampleDocument());
        expect(compareDocuments(store.getState(), exampleDocument())).toEqual({
            course: [],
            pages: [],
        });
    });

    it("shows both sides of changed parts and pages on one side only", () => {
        const store = createEditorStore(exampleDocument());
        const [page, second] = store.getState().document.pages;
        const card = page.presentation.nodes[0];
        if (card.kind !== "reading-group") throw new Error("no card");
        store.apply(setPageTitle(store.getState(), page.id, "我的標題"));
        store.apply(
            setText(
                store.getState(),
                {
                    pageId: page.id,
                    nodeId: card.id,
                    childId: card.children[0].id,
                },
                "我的文字"
            )
        );
        const latest = exampleDocument("general", { title: "對方改的名稱" });
        latest.pages = [
            latest.pages[0],
            { ...latest.pages[1], id: "added", title: "對方新增" },
        ];
        const { course, pages } = compareDocuments(store.getState(), latest);
        expect(course).toMatchObject([
            { label: "教材名稱", theirs: "對方改的名稱" },
        ]);
        expect(pages.map(({ kind, pageId }) => [kind, pageId])).toEqual([
            ["changed", page.id],
            ["mine", second.id],
            ["theirs", "added"],
        ]);
        expect(pages[0].parts.map(({ label }) => label)).toEqual([
            "標題",
            "圖文卡",
        ]);
        expect(pages[0].parts[1].mine).toContain("我的文字");
        expect(pages[0].parts[1].theirs).toContain("共用的說明文字");
    });

    it("compares the preset a save would leave behind", () => {
        const store = createEditorStore(exampleDocument());
        const latest = exampleDocument("general", {
            preset: {
                selection: "SELECTED",
                presetId: "theirs",
                availability: "AVAILABLE",
            },
        });
        expect(compareDocuments(store.getState(), latest).course).toEqual([]);
        store.apply(setPreset(store.getState(), "mine"));
        expect(compareDocuments(store.getState(), latest).course).toEqual([
            expect.objectContaining({
                label: "AI 設定",
                mine: "mine",
                theirs: "theirs",
            }),
        ]);
    });

    it("notices a different order", () => {
        const store = createEditorStore(exampleDocument());
        const { pages } = store.getState().document;
        store.apply(movePage(store.getState(), pages[0].id, 1));
        const kinds = compareDocuments(
            store.getState(),
            exampleDocument()
        ).pages.map(({ kind }) => kind);
        expect(new Set(kinds)).toEqual(new Set(["moved"]));
    });
});
