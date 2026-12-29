import { describe, expect, it } from "vitest";
import type { AnswerReferenceNode } from "../../types";
import { exampleDocument } from "../testDocuments";
import * as commands from "./commands";
import { collectIds, type Change, type EditorState } from "./editorState";
import { createEditorStore } from "./editorStore";
import {
    answerReference,
    editorIssues,
    questionNodes,
    questionOf,
    readingGroup,
    resourceIdOf,
    savingIssues,
} from "./selectors";

function open(name: Parameters<typeof exampleDocument>[0] = "general") {
    const store = createEditorStore(exampleDocument(name));
    const run = (command: (state: EditorState) => Change | null) =>
        store.apply(command(store.getState()));
    const pages = () => store.getState().document.pages;
    return { store, run, pages };
}

const codes = (state: EditorState) =>
    savingIssues(editorIssues(state)).map(({ code }) => code);

describe("pages", () => {
    it("adds a page after the selected one with the agreed defaults", () => {
        const { store, run, pages } = open();
        run(commands.addPage);
        expect(pages()).toHaveLength(3);
        expect(pages()[1]).toMatchObject({
            title: "新頁面",
            blocks: [],
            presentation: {
                layout: { reading: "stacked", questions: "column" },
                chatEnabled: false,
                nodes: [],
            },
        });
        expect(store.getState().selection.pageId).toBe(pages()[1].id);
    });

    it("switches the chat of one page and can take it back", () => {
        const { store, run, pages } = open();
        const { id } = pages()[0];
        run((state) => commands.setChatEnabled(state, id, true));
        expect(
            pages().map(({ presentation }) => presentation.chatEnabled)
        ).toEqual([true, false]);
        expect(commands.setChatEnabled(store.getState(), id, true)).toBeNull();
        store.undo();
        expect(pages()[0].presentation.chatEnabled).toBe(false);
    });

    it("never undoes a preset choice together with another edit", () => {
        const { store, run } = open();
        run(commands.addPage);
        run((state) => commands.setPreset(state, "teacher"));
        expect(store.getState().document.presetId).toBe("teacher");
        expect(store.getState().undo).toBeNull();
        run((state) => commands.setPreset(state, null));
        expect(store.getState().document.presetId).toBeNull();
        expect(commands.setPreset(store.getState(), null)).toBeNull();
    });

    it("adds the first page to an empty course", () => {
        const { run, pages } = open("empty");
        run(commands.addPage);
        expect(pages()).toHaveLength(1);
    });

    it("moves a page, warns about references that now point forward, and undoes", () => {
        const { store, run, pages } = open();
        const before = store.getState().document;
        run((state) => commands.movePage(state, pages()[0].id, 1));
        expect(store.getState().undo?.message).toContain("引用了後面的頁面");
        expect(codes(store.getState())).toContain(
            "REFERENCE_PAGE_NOT_PRECEDING"
        );
        store.undo();
        expect(store.getState().document).toBe(before);
    });

    it("ignores moves outside the list", () => {
        const { store, pages } = open();
        expect(
            commands.movePage(store.getState(), pages()[0].id, -1)
        ).toBeNull();
        expect(
            commands.movePage(store.getState(), pages()[1].id, 2)
        ).toBeNull();
    });

    it("removes references to a deleted page and keeps at least one page", () => {
        const { store, run, pages } = open();
        run((state) => commands.deletePage(state, pages()[0].id));
        expect(pages()).toHaveLength(1);
        expect(answerReference(pages()[0])?.references).toEqual([]);
        expect(commands.deletePage(store.getState(), pages()[0].id)).toBeNull();
    });
});

describe("nodes", () => {
    it("keeps reading card, answer reference, questions in order", () => {
        const { run, pages } = open();
        run(commands.addPage);
        const id = pages()[1].id;
        run((state) => commands.addQuestion(state, id));
        run((state) => commands.addAnswerReference(state, id));
        run((state) => commands.addReadingGroup(state, id));
        run((state) => commands.addQuestion(state, id));
        expect(pages()[1].presentation.nodes.map(({ kind }) => kind)).toEqual([
            "reading-group",
            "answer-reference",
            "question",
            "question",
        ]);
        expect(pages()[1].blocks.map(({ type }) => type)).toEqual([
            "TEXT",
            "QUESTION",
            "QUESTION",
        ]);
    });

    it("allows one reading card, and references only after a question", () => {
        const { store, run, pages } = open();
        const [first, second] = pages();
        expect(commands.addReadingGroup(store.getState(), first.id)).toBeNull();
        expect(
            commands.addAnswerReference(store.getState(), first.id)
        ).toBeNull();
        expect(
            commands.addAnswerReference(store.getState(), second.id)
        ).toBeNull();
        run((state) =>
            commands.deleteNode(state, second.id, answerReference(second)!.id)
        );
        run((state) => commands.addAnswerReference(state, second.id));
        expect(answerReference(pages()[1])).toBeTruthy();
    });

    it("turns a row into a column at the fourth question and undoes both together", () => {
        const { store, run, pages } = open("sciarg");
        const id = pages()[0].id;
        run((state) => commands.addQuestion(state, id));
        run((state) => commands.addQuestion(state, id));
        expect(pages()[0].presentation.layout.questions).toBe("row");
        run((state) => commands.addQuestion(state, id));
        expect(pages()[0].presentation.layout.questions).toBe("column");
        expect(store.getState().undo?.message).toBe(
            "這頁已有 4 題，已改為縱向排列"
        );
        expect(
            commands.setLayout(store.getState(), id, { questions: "row" })
        ).toBeNull();
        store.undo();
        expect(pages()[0].presentation.layout.questions).toBe("row");
        expect(questionNodes(pages()[0])).toHaveLength(3);
    });

    it("deletes a question with its block and the rows quoting it", () => {
        const { run, pages } = open();
        const [question] = questionNodes(pages()[0]);
        run((state) => commands.deleteNode(state, pages()[0].id, question.id));
        expect(pages()[0].blocks.map(({ type }) => type)).toEqual([
            "TEXT",
            "MEDIA",
        ]);
        expect(answerReference(pages()[1])?.references).toEqual([]);
    });

    it("reorders questions and their blocks together", () => {
        const { store, run, pages } = open();
        const id = pages()[0].id;
        run((state) => commands.addQuestion(state, id));
        const [first, second] = questionNodes(pages()[0]);
        run((state) => commands.moveQuestion(state, id, second.id, 0));
        expect(questionNodes(pages()[0]).map((node) => node.id)).toEqual([
            second.id,
            first.id,
        ]);
        expect(codes(store.getState())).not.toContain(
            "QUESTION_ORDER_MISMATCH"
        );
    });

    it("lets a reading card be deleted but reports the page until the contract allows it", () => {
        const { store, run, pages } = open();
        const page = pages()[0];
        run((state) =>
            commands.deleteNode(state, page.id, readingGroup(page)!.id)
        );
        expect(codes(store.getState())).toEqual([
            "TEMPLATE_READING_GROUP_MISSING",
        ]);
    });
});

describe("copy-on-write content", () => {
    it("replaces a saved text only in the edited block", () => {
        const { store, run, pages } = open();
        const [first, second] = pages();
        const child = readingGroup(first)!.children[0];
        const shared = first.blocks[0].resourceId;
        expect(second.blocks[0].resourceId).toBe(shared);

        const at = {
            pageId: first.id,
            nodeId: readingGroup(first)!.id,
            childId: child.id,
        };
        run((state) => commands.setText(state, at, "新"));
        const local = pages()[0].blocks[0].resourceId;
        expect(local).not.toBe(shared);
        expect(pages()[1].blocks[0].resourceId).toBe(shared);
        expect(store.getState().texts[shared]).toBe("共用的說明文字");

        const before = store.getState().document;
        run((state) => commands.setText(state, at, "新內容"));
        expect(pages()[0].blocks[0].resourceId).toBe(local);
        expect(store.getState().document).not.toBe(before);

        store.startSaving([local], 0);
        run((state) => commands.setText(state, at, "儲存中又改"));
        expect(pages()[0].blocks[0].resourceId).not.toBe(local);
        expect(store.getState().texts[local]).toBe("新內容");
    });

    it("refuses to change a CHOICE stem, which would drop its correct answer", () => {
        const choice = exampleDocument();
        choice.resources.questions[0] = {
            ...choice.resources.questions[0],
            type: "CHOICE",
            options: [],
        };
        const state = createEditorStore(choice).getState();
        const page = state.document.pages[0];
        const [node] = questionNodes(page);
        expect(
            commands.setQuestionContent(state, page.id, node.id, "新題幹")
        ).toBeNull();
        expect(questionOf(state, page, node.blockId)?.type).toBe("CHOICE");
    });

    it("keeps the last text of a reading card", () => {
        const { store, run, pages } = open();
        const page = pages()[0];
        const group = readingGroup(page)!;
        const at = (childId: string) => ({
            pageId: page.id,
            nodeId: group.id,
            childId,
        });
        expect(
            commands.deleteChild(store.getState(), at(group.children[0].id))
        ).toBeNull();
        run((state) => commands.moveChild(state, at(group.children[1].id), 0));
        run((state) => commands.addChild(state, page.id, group.id, "image"));
        expect(
            readingGroup(pages()[0])!.children.map(({ kind }) => kind)
        ).toEqual(["image", "text", "image"]);
        expect(codes(store.getState())).toEqual(["RESOURCE_PENDING"]);
        run((state) => commands.deleteChild(state, at(group.children[1].id)));
        expect(pages()[0].blocks).toHaveLength(3);
    });

    it("refuses a second simulation in a reading card", () => {
        const { store, run, pages } = open();
        const page = pages()[0];
        const group = readingGroup(page)!;
        const add = (state: EditorState) =>
            commands.addChild(state, page.id, group.id, "simulation");
        run(add);
        expect(readingGroup(pages()[0])!.children).toHaveLength(3);
        expect(add(store.getState())).toBeNull();
    });
});

describe("answer reference", () => {
    it("lists picked questions in course order and keeps edited labels", () => {
        const { run, pages } = open();
        const [first, second] = pages();
        const node = answerReference(second)!;
        run((state) =>
            commands.setReferenceDisplay(state, second.id, node.id, "table")
        );
        run((state) => commands.addQuestion(state, first.id));
        const blocks = questionNodes(pages()[0]).map(({ blockId }) => blockId);
        run((state) =>
            commands.pickReferences(state, second.id, node.id, new Set(blocks))
        );
        const current = () =>
            answerReference(pages()[1]) as AnswerReferenceNode;
        expect(current().references.map(({ label }) => label)).toEqual([
            "觀察結果",
            "第 1 頁",
        ]);
        run((state) => commands.moveReference(state, second.id, node.id, 1, 0));
        expect(current().references[1].label).toBe("觀察結果");
        run((state) => commands.deleteReference(state, second.id, node.id, 0));
        expect(current().references).toHaveLength(1);
    });
});

describe("undo and IDs", () => {
    it("drops the undo step once other content changes", () => {
        const { store, run, pages } = open();
        run(commands.addPage);
        run((state) =>
            commands.setPageTitle(state, pages()[1].id, "剛打的標題")
        );
        store.undo();
        expect(pages()[1].title).toBe("剛打的標題");
    });

    it("gives new IDs to content restored after its deletion was saved", () => {
        const { store, run, pages } = open();
        const deleted = pages()[0];
        const oldIds = collectIds({
            ...store.getState().document,
            pages: [deleted],
        });
        run((state) => commands.deletePage(state, deleted.id));
        store.startSaving([], 0);
        store.finishSaving(store.getState().document, 2);
        store.undo();

        expect(pages()).toHaveLength(2);
        const ids = collectIds(store.getState().document);
        for (const id of oldIds) expect(ids.has(id)).toBe(false);
        // References follow the renamed page and block.
        expect(codes(store.getState())).toEqual([]);
        expect(resourceIdOf(pages()[0], pages()[0].blocks[0].id)).toBe(
            deleted.blocks[0].resourceId
        );
    });

    it("also renames content restored while the save was in flight", () => {
        const { store, run, pages } = open();
        const deleted = pages()[0].id;
        run((state) => commands.deletePage(state, deleted));
        const sent = store.getState().document;
        store.startSaving([], 0);
        store.undo();
        expect(pages()[0].id).toBe(deleted);
        store.finishSaving(sent, 2);
        expect(pages()[0].id).not.toBe(deleted);
        expect(codes(store.getState())).toEqual([]);
    });

    it("ignores edits when the course is read-only", () => {
        const store = createEditorStore(
            exampleDocument("general", {
                editable: false,
                editBlockedReason: "FORMALLY_USED",
            })
        );
        const before = store.getState().document;
        store.apply(commands.addPage(store.getState()));
        expect(store.getState().document).toBe(before);
    });
});

describe("course info", () => {
    it("updates metadata without touching chat settings", () => {
        const { store, run } = open("ccm");
        run((state) =>
            commands.updateCourseInfo(state, {
                code: "new",
                title: "新名稱",
                description: "",
                profile: "general",
            })
        );
        const { document } = store.getState();
        expect(document).toMatchObject({ code: "new", title: "新名稱" });
        expect("description" in document).toBe(false);
        expect(document.presentation).toEqual({
            version: 2,
            profile: "general",
            navigation: "stepper",
            chatAppearance: null,
        });
    });
});
