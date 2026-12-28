import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toDocumentInput } from "../../document";
import {
    addChild,
    addPage,
    addQuestion,
    addReadingGroup,
    setQuestionContent,
    setText,
} from "../state/commands";
import { createEditorStore, type EditorStore } from "../state/editorStore";
import * as demo from "./demoMaterials";
import { loadEditorDocument } from "./editorRepository";
import { createSaveQueue } from "./saveQueue";

vi.mock("../../../admin/services/adminRepository", () => ({
    isAdminDemoMode: true,
}));

const fetchSpy = vi.fn();

beforeEach(() => {
    vi.stubGlobal("fetch", fetchSpy);
    // Skip the demo's artificial delays.
    vi.stubGlobal("setTimeout", (callback: () => void) =>
        queueMicrotask(callback)
    );
});
afterEach(() => vi.unstubAllGlobals());

const saveOnce = (store: EditorStore) =>
    createSaveQueue(store, {
        scope: null,
        latestRevision: store.getState().revision,
    }).retry();

function addContent(store: EditorStore) {
    store.apply(addPage(store.getState()));
    const pageId = store.getState().selection.pageId!;
    store.apply(addReadingGroup(store.getState(), pageId));
    const at = store.getState().selection;
    store.apply(setText(store.getState(), at, "## 新的說明"));
    store.apply(addChild(store.getState(), pageId, at.nodeId!, "simulation"));
    store.apply(addQuestion(store.getState(), pageId));
    store.apply(
        setQuestionContent(
            store.getState(),
            pageId,
            store.getState().selection.nodeId!,
            "新的題目"
        )
    );
}

describe("save and reload", () => {
    it.each(["general", "sciarg", "ccm"])(
        "keeps the %s example unchanged and its new content intact",
        async (name) => {
            const original = await loadEditorDocument(`demo-${name}`);
            const store = createEditorStore(original);
            addContent(store);
            await saveOnce(store);

            const reloaded = await loadEditorDocument(`demo-${name}`);
            expect(reloaded.revision).toBe(original.revision + 1);
            const pages = toDocumentInput(reloaded).pages;
            // The new page follows the first; everything else is as it was.
            expect(pages.filter((__page, index) => index !== 1)).toEqual(
                toDocumentInput(original).pages
            );
            expect(reloaded.presentation).toEqual(original.presentation);

            const [text, question] = pages[1].blocks;
            expect(
                reloaded.resources.texts.find(
                    ({ id }) => id === text.resourceId
                )?.content
            ).toBe("## 新的說明");
            expect(
                reloaded.resources.questions.find(
                    ({ id }) => id === question.resourceId
                )?.content
            ).toBe("新的題目");
            // Structure matches what was on screen, apart from server IDs.
            expect(pages[1].presentation).toEqual(
                store.getState().document.pages[1].presentation
            );
        }
    );

    it("reports a conflict without losing the stored document", async () => {
        const first = createEditorStore(await demo.loadDocument("demo-x"));
        const second = createEditorStore(await demo.loadDocument("demo-x"));
        addContent(first);
        addContent(second);
        await saveOnce(first);
        await saveOnce(second);
        expect(second.getState().saveProblem?.kind).toBe("conflict");
        expect(second.getState().document.pages).toHaveLength(3);
        expect((await demo.loadDocument("demo-x")).revision).toBe(2);
    });

    it("never uses the network", () => {
        expect(fetchSpy).not.toHaveBeenCalled();
    });
});
