// @vitest-environment jsdom

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
    clearCourseAttemptStorage,
    getAttemptSessionId,
} from "../../../../shared/auth/courseAttemptStorage";
import {
    clearMaterialDrafts,
    materialDraftKey,
} from "../../../../shared/auth/materialDraftStorage";
import { ApiError } from "../../../../shared/utils/api";
import type { DocumentInput, EditorDocument } from "../../types";
import {
    addChild,
    addPage,
    addQuestion,
    addReadingGroup,
    setImage,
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
    loadEditorDocument,
    publishCourse,
    saveEditorDocument,
} from "./editorRepository";
import { restoreDraft } from "./localDraft";
import { createSaveQueue, SAVE_DELAY } from "./saveQueue";

vi.mock("./editorRepository", () => ({
    createText: vi.fn(),
    createQuestion: vi.fn(),
    loadEditorDocument: vi.fn(),
    publishCourse: vi.fn(),
    saveEditorDocument: vi.fn(),
}));

const scope = { account: "author@example.test", courseId: "course-1" };
const problem = (kind: string, status = 409) =>
    new ApiError(kind, status, { type: `urn:sciedu:problem:${kind}` });
const network = () => new TypeError("Failed to fetch");

/** The course as the server holds it, with idempotent saves like the backend. */
let server: EditorDocument;
let replies: Map<string, number>;
const stops: (() => void)[] = [];

function applyPublish(expected: number, key: string) {
    if (replies.has(key)) return server;
    if (server.revision !== expected) throw problem("REVISION_CONFLICT");
    server = { ...server, status: "PUBLISHED", revision: expected + 1 };
    replies.set(key, server.revision);
    return server;
}

function applySave(document: DocumentInput, expected: number, key: string) {
    const replayed = replies.get(key);
    if (replayed) return { ...server, revision: replayed };
    if (server.revision !== expected) throw problem("REVISION_CONFLICT");
    server = editorDocumentOf(document, {
        revision: expected + 1,
        status: server.status,
    });
    replies.set(key, server.revision);
    return server;
}

/** Open the editor on the server's document, like a page load does. */
function open(loaded = structuredClone(server)) {
    const draft = restoreDraft(scope, loaded);
    const store = createEditorStore(loaded, draft?.state);
    const onSaved = vi.fn();
    const queue = createSaveQueue(store, {
        scope,
        pending: draft?.pending,
        latestRevision: loaded.revision,
        onSaved,
    });
    const stop = queue.start();
    stops.push(stop);
    return { store, queue, stop, draft, onSaved };
}

const rename = (store: EditorStore, title: string) =>
    store.apply(
        setPageTitle(
            store.getState(),
            store.getState().document.pages[0].id,
            title
        )
    );
const status = (store: EditorStore) =>
    saveStatus(store.getState(), editorIssues(store.getState())).text;
const stored = () => localStorage.getItem(materialDraftKey(scope));
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Adds a complete page: reading card with text plus one question. */
function addFilledPage(store: EditorStore) {
    store.apply(addPage(store.getState()));
    const pageId = store.getState().selection.pageId!;
    store.apply(addReadingGroup(store.getState(), pageId));
    store.apply(setText(store.getState(), store.getState().selection, "說明"));
    store.apply(addQuestion(store.getState(), pageId));
    const nodeId = store.getState().selection.nodeId!;
    store.apply(
        setQuestionContent(store.getState(), pageId, nodeId, "為什麼？")
    );
    return { pageId, nodeId };
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.resetAllMocks();
    localStorage.clear();
    server = exampleDocument();
    replies = new Map();
    vi.mocked(createText).mockImplementation(async (__content, key) => ({
        id: `server-${key}`,
    }));
    vi.mocked(createQuestion).mockImplementation(async (__question, key) => ({
        id: `server-${key}`,
    }));
    vi.mocked(saveEditorDocument).mockImplementation(
        async (__id, request, key) =>
            applySave(request.document, request.expectedRevision, key)
    );
    vi.mocked(loadEditorDocument).mockImplementation(async () =>
        structuredClone(server)
    );
    vi.mocked(publishCourse).mockImplementation(async (__id, expected, key) =>
        applyPublish(expected, key)
    );
});
afterEach(() => {
    stops.splice(0).forEach((stop) => stop());
    vi.useRealTimers();
});

describe("saving by itself", () => {
    it("waits until typing stops, then sends one request", async () => {
        const { store, onSaved } = open();
        rename(store, "一");
        await wait(SAVE_DELAY - 100);
        rename(store, "一二");
        await wait(SAVE_DELAY - 100);
        expect(saveEditorDocument).not.toHaveBeenCalled();
        expect(status(store)).toBe("有未儲存的變更");
        await wait(100);
        expect(saveEditorDocument).toHaveBeenCalledTimes(1);
        expect(server.pages[0].title).toBe("一二");
        expect(status(store)).toBe("已儲存至伺服器");
        expect(onSaved).toHaveBeenCalledTimes(1);
        await wait(60_000);
        expect(saveEditorDocument).toHaveBeenCalledTimes(1);
    });

    it("creates resources first and refers to them by server ID", async () => {
        const { store } = open();
        addFilledPage(store);
        await wait(SAVE_DELAY);
        const [text, question] = server.pages[1].blocks;
        expect(text.resourceId).toBe(
            `server-${vi.mocked(createText).mock.calls[0][1]}`
        );
        expect(question.resourceId).toBe(
            `server-${vi.mocked(createQuestion).mock.calls[0][1]}`
        );
        expect(status(store)).toBe("已儲存至伺服器");
    });

    it("sends nothing while content is incomplete, and saves once fixed", async () => {
        const { store } = open();
        addFilledPage(store);
        rename(store, " ");
        await wait(SAVE_DELAY * 2);
        expect(createText).not.toHaveBeenCalled();
        expect(saveEditorDocument).not.toHaveBeenCalled();
        expect(status(store)).toBe("有 1 個問題，修正後才會儲存");
        rename(store, "修好了");
        await wait(SAVE_DELAY);
        expect(server.pages[0].title).toBe("修好了");
    });

    it("saves an image as soon as its upload finishes", async () => {
        const { store } = open();
        const { pageId } = addFilledPage(store);
        const card = store.getState().document.pages[1].presentation.nodes[0];
        store.apply(addChild(store.getState(), pageId, card.id, "image"));
        store.apply(
            setImage(store.getState(), store.getState().selection, "local-1", {
                status: "uploading",
                url: "blob:preview",
            })
        );
        await wait(SAVE_DELAY);
        expect(saveEditorDocument).not.toHaveBeenCalled();
        expect(status(store)).toBe("有 1 項未完成內容，只存在本機");
        expect(stored()).not.toContain("blob:");
        store.setServerId("local-1", "server-image");
        store.updateMedia("local-1", { status: "ready" });
        await wait(SAVE_DELAY);
        expect(
            server.pages[1].blocks.map(({ resourceId }) => resourceId)
        ).toContain("server-image");
    });

    it("sends one request at a time and keeps edits made meanwhile", async () => {
        const { store } = open();
        let finish = () => {};
        vi.mocked(saveEditorDocument).mockImplementationOnce(
            (__id, request, key) =>
                new Promise((resolve) => {
                    finish = () =>
                        resolve(
                            applySave(
                                request.document,
                                request.expectedRevision,
                                key
                            )
                        );
                })
        );
        rename(store, "先");
        await wait(SAVE_DELAY);
        rename(store, "後");
        await wait(SAVE_DELAY * 5);
        expect(saveEditorDocument).toHaveBeenCalledTimes(1);
        finish();
        await wait(0);
        // The older success must not look like the newer edit is safe.
        expect(status(store)).toBe("有未儲存的變更");
        expect(store.getState().document.pages[0].title).toBe("後");
        await wait(SAVE_DELAY);
        expect(server.pages[0].title).toBe("後");
        expect(server.revision).toBe(3);
        expect(status(store)).toBe("已儲存至伺服器");
    });

    it("gives content edited after it was sent a new resource", async () => {
        const { store } = open();
        const { pageId, nodeId } = addFilledPage(store);
        await wait(SAVE_DELAY);
        store.apply(
            setQuestionContent(store.getState(), pageId, nodeId, "改過的題幹")
        );
        await wait(SAVE_DELAY);
        const calls = vi.mocked(createQuestion).mock.calls;
        expect(calls.map(([question]) => question.content)).toEqual([
            "為什麼？",
            "改過的題幹",
        ]);
        expect(calls[0][1]).not.toBe(calls[1][1]);
    });
});

describe("connection trouble", () => {
    it("retries with the same keys and creates nothing twice", async () => {
        const { store } = open();
        addFilledPage(store);
        vi.mocked(createQuestion)
            .mockRejectedValueOnce(network())
            .mockRejectedValueOnce(problem("REQUEST_IN_PROGRESS"));
        await wait(SAVE_DELAY);
        expect(status(store)).toBe("暫時無法儲存，會自動重試");
        await wait(999);
        expect(createQuestion).toHaveBeenCalledTimes(1);
        await wait(1);
        expect(createQuestion).toHaveBeenCalledTimes(2);
        await wait(2000);
        expect(createQuestion).toHaveBeenCalledTimes(3);
        expect(createText).toHaveBeenCalledTimes(1);
        const keys = vi.mocked(createQuestion).mock.calls.map(([, key]) => key);
        expect(new Set(keys).size).toBe(1);
        expect(status(store)).toBe("已儲存至伺服器");
    });

    it("backs off 1, 2 and 4 seconds, and starts over when back online", async () => {
        const { store } = open();
        vi.mocked(saveEditorDocument).mockRejectedValue(new ApiError("x", 503));
        rename(store, "新");
        await wait(SAVE_DELAY);
        for (const [index, delay] of [1000, 2000, 4000].entries()) {
            await wait(delay - 1);
            expect(saveEditorDocument).toHaveBeenCalledTimes(index + 1);
            await wait(1);
            expect(saveEditorDocument).toHaveBeenCalledTimes(index + 2);
        }
        window.dispatchEvent(new Event("online"));
        await wait(0);
        expect(saveEditorDocument).toHaveBeenCalledTimes(5);
        await wait(1000);
        expect(saveEditorDocument).toHaveBeenCalledTimes(6);
    });

    it("settles a lost answer before saving newer edits", async () => {
        const { store } = open();
        // The server saves it, but the answer never arrives.
        vi.mocked(saveEditorDocument).mockImplementationOnce(
            async (__id, request, key) => {
                applySave(request.document, request.expectedRevision, key);
                throw network();
            }
        );
        rename(store, "先");
        await wait(SAVE_DELAY);
        rename(store, "後");
        await wait(10_000);
        const calls = vi.mocked(saveEditorDocument).mock.calls;
        expect(calls[1]).toEqual(calls[0]);
        expect(calls[2][1].expectedRevision).toBe(2);
        expect(calls).toHaveLength(3);
        expect(server.pages[0].title).toBe("後");
        expect(status(store)).toBe("已儲存至伺服器");
    });

    it("does not call an earlier version saved after a lost answer", async () => {
        const { store } = open();
        vi.mocked(saveEditorDocument).mockRejectedValue(network());
        store.apply(addPage(store.getState()));
        await wait(SAVE_DELAY);
        expect(saveEditorDocument).toHaveBeenCalledTimes(1);
        store.undo();
        expect(status(store)).not.toBe("已儲存至伺服器");
    });

    it("keeps saving later edits after an edit was taken back while offline", async () => {
        const { store } = open();
        vi.mocked(createQuestion).mockRejectedValueOnce(network());
        const original = store.getState().document;
        addFilledPage(store);
        await wait(SAVE_DELAY);
        store.apply({ document: original });
        await wait(1000);
        expect(status(store)).toBe("已儲存至伺服器");
        rename(store, "之後");
        await wait(SAVE_DELAY);
        expect(server.pages[0].title).toBe("之後");
    });
});

describe("after a reload", () => {
    it("restores unsaved content and saves it", async () => {
        const first = open();
        addFilledPage(first.store);
        await wait(300);
        first.stop();
        expect(saveEditorDocument).not.toHaveBeenCalled();

        const second = open();
        expect(second.draft).not.toBeNull();
        expect(second.store.getState().document).toEqual(
            first.store.getState().document
        );
        await wait(SAVE_DELAY);
        expect(server.pages).toHaveLength(3);
        expect(vi.mocked(createText).mock.calls[0][0]).toBe("說明");
        expect(status(second.store)).toBe("已儲存至伺服器");
        expect(stored()).toBeNull();
        expect(open().draft).toBeNull();
    });

    it("reuses the key of a create that never got an answer", async () => {
        const first = open();
        addFilledPage(first.store);
        vi.mocked(createText).mockImplementationOnce(
            () => new Promise(() => {})
        );
        await wait(SAVE_DELAY);
        first.stop();

        open();
        await wait(SAVE_DELAY);
        const keys = vi.mocked(createText).mock.calls.map(([, key]) => key);
        expect(keys).toHaveLength(2);
        expect(keys[0]).toBe(keys[1]);
    });

    it("recognises its own save when the answer was lost", async () => {
        const first = open();
        vi.mocked(saveEditorDocument).mockImplementationOnce(
            async (__id, request, key) => {
                applySave(request.document, request.expectedRevision, key);
                return new Promise(() => {});
            }
        );
        rename(first.store, "已送出");
        await wait(SAVE_DELAY);
        first.stop();
        expect(server.revision).toBe(2);

        const { store } = open();
        await wait(SAVE_DELAY);
        const calls = vi.mocked(saveEditorDocument).mock.calls;
        expect(calls).toHaveLength(2);
        expect(calls[1]).toEqual(calls[0]);
        expect(store.getState().saveProblem).toBeNull();
        expect(store.getState().revision).toBe(2);
        expect(status(store)).toBe("已儲存至伺服器");
        expect(stored()).toBeNull();
    });

    it("reports a conflict when someone saved after its own lost save", async () => {
        const first = open();
        vi.mocked(saveEditorDocument).mockImplementationOnce(
            async (__id, request, key) => {
                applySave(request.document, request.expectedRevision, key);
                return new Promise(() => {});
            }
        );
        rename(first.store, "已送出");
        await wait(SAVE_DELAY);
        first.stop();
        server = { ...server, revision: 3 };

        const { store } = open();
        await wait(SAVE_DELAY);
        expect(store.getState().saveProblem?.kind).toBe("conflict");
    });

    it("starts as a conflict when the course moved on without it", async () => {
        const first = open();
        rename(first.store, "我的");
        await wait(300);
        first.stop();
        server = { ...server, revision: 2 };

        const { store } = open();
        expect(store.getState().saveProblem).toEqual({ kind: "conflict" });
        expect(store.getState().document.pages[0].title).toBe("我的");
        await wait(60_000);
        expect(saveEditorDocument).not.toHaveBeenCalled();
    });

    it("stops before repeating a create that is over a day old", async () => {
        const first = open();
        addFilledPage(first.store);
        vi.mocked(createText).mockImplementationOnce(
            () => new Promise(() => {})
        );
        await wait(SAVE_DELAY);
        first.stop();
        vi.setSystemTime(Date.now() + 25 * 60 * 60 * 1000);

        const { store, queue } = open();
        await wait(60_000);
        expect(createText).toHaveBeenCalledTimes(1);
        expect(status(store)).toBe("需要確認上次的儲存結果");
        await queue.resendUnconfirmed();
        expect(createText).toHaveBeenCalledTimes(2);
        expect(status(store)).toBe("已儲存至伺服器");
    });

    it("asks for an image again when its upload did not finish", async () => {
        const first = open();
        const { pageId } = addFilledPage(first.store);
        const card =
            first.store.getState().document.pages[1].presentation.nodes[0];
        first.store.apply(
            addChild(first.store.getState(), pageId, card.id, "image")
        );
        first.store.apply(
            setImage(
                first.store.getState(),
                first.store.getState().selection,
                "local-1",
                { status: "uploading", url: "blob:preview" }
            )
        );
        await wait(300);
        first.stop();
        expect(open().store.getState().media["local-1"]).toEqual({
            status: "missing",
        });
    });
});

describe("refusals", () => {
    it("keeps local content on a conflict and stops saving", async () => {
        const { store } = open();
        server = { ...server, revision: 5 };
        rename(store, "我的");
        await wait(SAVE_DELAY);
        expect(store.getState().saveProblem?.kind).toBe("conflict");
        rename(store, "我又改了");
        await wait(60_000);
        expect(saveEditorDocument).toHaveBeenCalledTimes(1);
        expect(store.getState().document.pages[0].title).toBe("我又改了");
        expect(stored()).toContain("我又改了");
    });

    it("becomes read-only when the course can no longer be edited", async () => {
        const { store } = open();
        vi.mocked(saveEditorDocument).mockRejectedValue(
            problem("COURSE_NOT_EDITABLE")
        );
        rename(store, "我的");
        await wait(60_000);
        expect(saveEditorDocument).toHaveBeenCalledTimes(1);
        expect(store.getState().readOnly).toBe(true);
        expect(stored()).toContain("我的");
    });

    it("waits for a change after the server refused the content", async () => {
        const { store } = open();
        vi.mocked(saveEditorDocument).mockRejectedValueOnce(
            problem("INVALID_TEMPLATE", 422)
        );
        rename(store, "不行");
        await wait(60_000);
        expect(saveEditorDocument).toHaveBeenCalledTimes(1);
        expect(status(store)).toBe("儲存失敗");
        rename(store, "可以");
        await wait(SAVE_DELAY);
        expect(status(store)).toBe("已儲存至伺服器");
    });

    it("names a taken course code", async () => {
        const { store } = open();
        vi.mocked(saveEditorDocument).mockRejectedValueOnce(
            new ApiError("x", 409, { type: "https://example.test/409" })
        );
        rename(store, "新");
        await wait(SAVE_DELAY);
        expect(store.getState().saveProblem).toMatchObject({
            message: expect.stringContaining("代碼已被使用"),
        });
    });
});

describe("publishing", () => {
    const lostPublish = () =>
        vi
            .mocked(publishCourse)
            .mockImplementationOnce(async (__id, expected, key) => {
                applyPublish(expected, key);
                throw network();
            });

    it("saves first and publishes the saved revision", async () => {
        const { store, queue, onSaved } = open();
        rename(store, "新");
        expect(await queue.publish()).toEqual({
            kind: "published",
            warnings: [],
        });
        expect(vi.mocked(publishCourse).mock.calls[0][1]).toBe(2);
        expect(server.pages[0].title).toBe("新");
        expect(store.getState()).toMatchObject({
            status: "PUBLISHED",
            revision: 3,
        });
        expect(onSaved).toHaveBeenCalledTimes(2);
        rename(store, "發布後再改");
        await wait(SAVE_DELAY);
        expect(server.revision).toBe(4);
    });

    it("does not publish what could not be saved", async () => {
        const { store, queue } = open();
        vi.mocked(saveEditorDocument).mockRejectedValue(network());
        rename(store, "新");
        expect((await queue.publish()).kind).toBe("failed");
        expect(publishCourse).not.toHaveBeenCalled();
    });

    it("returns the warnings of the backend", async () => {
        const warnings = [{ code: "PRESET_REMOVED", message: "x" }];
        vi.mocked(publishCourse).mockResolvedValue({
            status: "PUBLISHED",
            revision: 2,
            warnings,
        });
        expect(await open().queue.publish()).toEqual({
            kind: "published",
            warnings,
        });
    });

    it("repeats the same request after a lost answer", async () => {
        const { queue, store } = open();
        lostPublish();
        expect((await queue.publish()).kind).toBe("failed");
        expect((await queue.publish()).kind).toBe("published");
        const calls = vi.mocked(publishCourse).mock.calls;
        expect(calls[1]).toEqual(calls[0]);
        expect(store.getState().revision).toBe(2);
    });

    it("notices a publish that went through before saving newer edits", async () => {
        const { queue, store } = open();
        lostPublish();
        await queue.publish();
        rename(store, "之後");
        await wait(SAVE_DELAY);
        expect(store.getState()).toMatchObject({
            status: "PUBLISHED",
            saveProblem: null,
        });
        expect(server).toMatchObject({ status: "PUBLISHED", revision: 3 });
        expect(server.pages[0].title).toBe("之後");
    });

    it("stays a draft when the lost request never arrived", async () => {
        const { queue, store } = open();
        vi.mocked(publishCourse).mockRejectedValueOnce(network());
        await queue.publish();
        await queue.retry();
        expect(store.getState().status).toBe("DRAFT");
        rename(store, "之後");
        await wait(SAVE_DELAY);
        expect(server).toMatchObject({ status: "DRAFT", revision: 2 });
    });

    it("reports a newer revision and a refusal", async () => {
        const { queue } = open();
        vi.mocked(publishCourse).mockRejectedValueOnce(
            problem("REVISION_CONFLICT")
        );
        expect(await queue.publish()).toEqual({ kind: "conflict" });
        vi.mocked(publishCourse).mockRejectedValueOnce(
            problem("INVALID_TEMPLATE", 422)
        );
        expect(await queue.publish()).toEqual({
            kind: "failed",
            message: "INVALID_TEMPLATE",
        });
    });
});

describe("local draft", () => {
    it("is separate per account", async () => {
        const { store } = open();
        rename(store, "我的");
        await wait(300);
        const other = { ...scope, account: "other@example.test" };
        expect(restoreDraft(other, server)).toBeNull();
        expect(restoreDraft(scope, server)).not.toBeNull();
    });

    it("is not written back after a logout", async () => {
        const { store, stop } = open();
        vi.mocked(saveEditorDocument).mockRejectedValue(network());
        rename(store, "我的");
        await wait(SAVE_DELAY);
        expect(stored()).not.toBeNull();
        getAttemptSessionId();
        clearMaterialDrafts();
        clearCourseAttemptStorage();
        rename(store, "登出後");
        await wait(SAVE_DELAY);
        stop();
        expect(stored()).toBeNull();
    });

    it("tells the author when the browser cannot store it", async () => {
        const { store } = open();
        vi.mocked(saveEditorDocument).mockRejectedValue(network());
        const full = vi
            .spyOn(Storage.prototype, "setItem")
            .mockImplementation(() => {
                throw new DOMException("full", "QuotaExceededError");
            });
        rename(store, "我的");
        await wait(300);
        full.mockRestore();
        expect(store.getState().draftKept).toBe(false);
    });

    it("ignores a draft it cannot read", () => {
        localStorage.setItem(materialDraftKey(scope), '{"version":1}');
        expect(open().draft).toBeNull();
    });

    it("is removed when the author discards the changes", async () => {
        const { store, queue } = open();
        server = { ...server, revision: 5 };
        rename(store, "我的");
        await wait(SAVE_DELAY);
        queue.discard();
        expect(stored()).toBeNull();
        await wait(60_000);
        expect(saveEditorDocument).toHaveBeenCalledTimes(1);
    });
});
