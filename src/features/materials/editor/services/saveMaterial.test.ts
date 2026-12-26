import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../../shared/utils/api";
import type { DocumentInput } from "../../types";
import {
    addPage,
    addQuestion,
    addReadingGroup,
    setPageTitle,
    setQuestionContent,
    setText,
} from "../state/commands";
import { createEditorStore, type EditorStore } from "../state/editorStore";
import { editorIssues, saveStatus } from "../state/selectors";
import { editorDocumentOf, exampleDocument } from "../testDocuments";
import {
    createQuestion,
    createText,
    saveEditorDocument,
} from "./editorRepository";
import { createSaver } from "./saveMaterial";

vi.mock("./editorRepository", () => ({
    createText: vi.fn(),
    createQuestion: vi.fn(),
    saveEditorDocument: vi.fn(),
}));

/** Adds a complete page: reading card with text plus one question. */
function addFilledPage(store: EditorStore) {
    store.apply(addPage(store.getState()));
    const pageId = store.getState().selection.pageId!;
    store.apply(addReadingGroup(store.getState(), pageId));
    store.apply(setText(store.getState(), store.getState().selection, "說明"));
    store.apply(addQuestion(store.getState(), pageId));
    store.apply(
        setQuestionContent(
            store.getState(),
            pageId,
            store.getState().selection.nodeId!,
            "為什麼？"
        )
    );
    return pageId;
}

const status = (store: EditorStore) =>
    saveStatus(store.getState(), editorIssues(store.getState())).text;

let sent: DocumentInput[];

beforeEach(() => {
    vi.resetAllMocks();
    sent = [];
    vi.mocked(createText).mockResolvedValue({ id: "server-text" });
    vi.mocked(createQuestion).mockResolvedValue({ id: "server-question" });
    vi.mocked(saveEditorDocument).mockImplementation(async (__id, request) => {
        sent.push(request.document);
        return editorDocumentOf(request.document, {
            revision: request.expectedRevision + 1,
        });
    });
});

describe("createSaver", () => {
    it("creates resources, then saves the document with server IDs", async () => {
        const store = createEditorStore(exampleDocument());
        addFilledPage(store);
        expect(status(store)).toBe("有未儲存的變更");
        expect(await createSaver(store)()).toBe("saved");

        expect(
            sent[0].pages[1].blocks.map((block) => block.resourceId)
        ).toEqual(["server-text", "server-question"]);
        expect(store.getState().revision).toBe(2);
        expect(status(store)).toBe("已儲存至伺服器");
    });

    it("does nothing when nothing changed", async () => {
        const store = createEditorStore(exampleDocument());
        expect(await createSaver(store)()).toBe("unchanged");
        expect(saveEditorDocument).not.toHaveBeenCalled();
    });

    it("sends no request while the document has errors", async () => {
        const store = createEditorStore(exampleDocument());
        addFilledPage(store);
        store.apply(
            setPageTitle(
                store.getState(),
                store.getState().selection.pageId!,
                " "
            )
        );
        expect(await createSaver(store)()).toBe("blocked");
        expect(createText).not.toHaveBeenCalled();
        expect(createQuestion).not.toHaveBeenCalled();
        expect(saveEditorDocument).not.toHaveBeenCalled();
        expect(status(store)).toBe("有 1 個問題，修正後才會儲存");
    });

    it("retries with the same keys and does not create resources twice", async () => {
        const store = createEditorStore(exampleDocument());
        addFilledPage(store);
        const save = createSaver(store);
        vi.mocked(createQuestion).mockRejectedValueOnce(new TypeError("net"));
        expect(await save()).toBe("failed");
        expect(store.getState().saveError).toContain("不確定是否已儲存");

        vi.mocked(saveEditorDocument).mockRejectedValueOnce(
            new ApiError("x", 503)
        );
        expect(await save()).toBe("failed");
        expect(await save()).toBe("saved");

        expect(createText).toHaveBeenCalledTimes(1);
        const questionKeys = vi
            .mocked(createQuestion)
            .mock.calls.map(([, key]) => key);
        expect(questionKeys).toHaveLength(2);
        expect(new Set(questionKeys).size).toBe(1);
        const saveKeys = vi
            .mocked(saveEditorDocument)
            .mock.calls.map(([, , key]) => key);
        expect(saveKeys).toHaveLength(2);
        expect(new Set(saveKeys).size).toBe(1);
    });

    it("does not call an earlier version saved after an unknown outcome", async () => {
        const store = createEditorStore(exampleDocument());
        store.apply(addPage(store.getState()));
        vi.mocked(saveEditorDocument).mockRejectedValue(new TypeError("net"));
        await createSaver(store)();
        store.undo();
        expect(status(store)).toBe("有未儲存的變更");
    });

    it("keeps local content on a revision conflict", async () => {
        const store = createEditorStore(exampleDocument());
        addFilledPage(store);
        const { document } = store.getState();
        vi.mocked(saveEditorDocument).mockRejectedValue(
            new ApiError("教材已被其他人更新，請重新載入後再編輯。", 409, {
                type: "urn:sciedu:problem:REVISION_CONFLICT",
            })
        );
        expect(await createSaver(store)()).toBe("failed");
        expect(store.getState().document).toBe(document);
        expect(store.getState().revision).toBe(1);
        expect(saveEditorDocument).toHaveBeenCalledTimes(1);
        expect(store.getState().saveError).toContain("其他人更新");
    });

    it("keeps edits made while saving and saves them next time", async () => {
        const store = createEditorStore(exampleDocument());
        const pageId = addFilledPage(store);
        const save = createSaver(store);
        const first = save();
        expect(await save()).toBe("busy");
        const nodeId = store.getState().selection.nodeId!;
        store.apply(
            setQuestionContent(store.getState(), pageId, nodeId, "改過的題幹")
        );
        expect(await first).toBe("saved");
        expect(status(store)).toBe("有未儲存的變更");

        vi.mocked(createQuestion).mockResolvedValue({
            id: "server-question-2",
        });
        expect(await save()).toBe("saved");
        expect(vi.mocked(createQuestion).mock.calls[1][0].content).toBe(
            "改過的題幹"
        );
        expect(sent[1].pages[1].blocks[1].resourceId).toBe("server-question-2");
    });
});
