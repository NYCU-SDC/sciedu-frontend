import { getAttemptSessionId } from "../../../../shared/auth/courseAttemptStorage";
import type { MaterialDraftScope } from "../../../../shared/auth/materialDraftStorage";
import { ApiError, newIdempotencyKey } from "../../../../shared/utils/api";
import { isCodeConflict } from "../../../admin/courseLabels";
import type { Warning } from "../../types";
import type { EditorState, SaveProblem } from "../state/editorState";
import type { EditorStore } from "../state/editorStore";
import { editorIssues, savingIssues } from "../state/selectors";
import {
    createQuestion,
    createText,
    loadEditorDocument,
    publishCourse,
    saveEditorDocument,
} from "./editorRepository";
import {
    clearDraft,
    withServerIds,
    writeDraft,
    type PendingSave,
} from "./localDraft";

export const SAVE_DELAY = 800;
const DRAFT_DELAY = 300;
/** Waits between automatic retries; the last one repeats. */
const RETRY_DELAYS = [1000, 2000, 4000, 8000, 16_000, 30_000];
/** The backend only promises to recognise a repeated request for a day. */
const KEY_LIFETIME = 24 * 60 * 60 * 1000;

const PROBLEM = "urn:sciedu:problem:";
const OFFLINE_MESSAGE = "無法連線到伺服器，連線恢復後會自動儲存。";

export type PublishResult =
    | { kind: "published"; warnings: Warning[] }
    /** The course has a newer revision. Nothing was published. */
    | { kind: "conflict" }
    | { kind: "failed"; message: string };

export type SaveQueue = ReturnType<typeof createSaveQueue>;

type Options = {
    /** Where to keep the local draft. Null turns it off. */
    scope: MaterialDraftScope | null;
    /** The unanswered save of a restored draft. */
    pending?: PendingSave | null;
    /** The newest revision seen on the server. */
    latestRevision: number;
    onSaved?: () => void;
};

/** True when the same request may succeed later without any change. */
function isTemporary(error: unknown): boolean {
    return (
        !(error instanceof ApiError) ||
        error.status >= 500 ||
        error.status === 408 ||
        error.status === 429 ||
        error.type === `${PROBLEM}REQUEST_IN_PROGRESS`
    );
}

/** Texts and questions the document uses that do not exist on the server yet. */
export function unsavedResources(state: EditorState): string[] {
    const used = new Set(
        state.document.pages.flatMap((page) =>
            page.blocks
                .filter((block) => block.type !== "MEDIA")
                .map((block) => block.resourceId)
        )
    );
    return [...used].filter(
        (id) => state.localIds.has(id) && !(id in state.serverIds)
    );
}

/**
 * Saves one course by itself, one request at a time.
 *
 * Retrying is always safe. A new text or question uses its local ID as the
 * idempotency key and its content is frozen once sent. A document save without
 * an answer is sent again exactly as it was before anything newer goes out, so
 * a late success is never mistaken for someone else's change.
 *
 * Every key is written to the local draft before its request is sent, so all
 * of this also holds after a reload.
 */
export function createSaveQueue(store: EditorStore, options: Options) {
    const { scope, latestRevision, onSaved } = options;
    const owner = crypto.randomUUID();
    let pending = options.pending ?? null;
    /** A publish request without an answer, for the revision it was sent for. */
    let unansweredPublish: { key: string; revision: number } | null = null;
    let running: Promise<void> | null = null;
    let started = false;
    let attempts = 0;
    let saveTimer: ReturnType<typeof setTimeout> | undefined;
    let draftTimer: ReturnType<typeof setTimeout> | undefined;
    let session: string | null = null;
    let seen = store.getState();

    const dirty = () => {
        const { document, savedDocument } = store.getState();
        return pending !== null || document !== savedDocument;
    };

    /** Write the draft now, or remove it once everything is on the server. */
    const keepDraft = () => {
        clearTimeout(draftTimer);
        draftTimer = undefined;
        // After a logout, also in another tab, nothing may be written back.
        if (!scope || (session && session !== getAttemptSessionId())) return;
        if (!dirty()) {
            clearDraft(scope, owner);
            store.setDraftKept(true);
            return;
        }
        try {
            writeDraft(scope, owner, store.getState(), pending);
            store.setDraftKept(true);
        } catch {
            store.setDraftKept(false);
        }
    };

    const schedule = (delay: number) => {
        clearTimeout(saveTimer);
        saveTimer = started ? setTimeout(() => void run(), delay) : undefined;
    };

    const fail = (error: unknown, unknownOutcome: boolean) => {
        const type = error instanceof ApiError ? error.type : "";
        if (type === `${PROBLEM}COURSE_NOT_EDITABLE`) {
            store.failSaving({ kind: "rejected", message: "" }, unknownOutcome);
            store.lock();
            return;
        }
        let problem: SaveProblem;
        if (type === `${PROBLEM}REVISION_CONFLICT`)
            problem = { kind: "conflict" };
        else if (isTemporary(error)) {
            problem = {
                kind: "retrying",
                message:
                    error instanceof ApiError ? error.message : OFFLINE_MESSAGE,
            };
            schedule(RETRY_DELAYS[Math.min(attempts, RETRY_DELAYS.length - 1)]);
            attempts += 1;
        } else
            problem = {
                kind: "rejected",
                message: isCodeConflict(error)
                    ? "這個教材代碼已被使用，請到「教材資訊」換一個。"
                    : (error as ApiError).message,
            };
        store.failSaving(problem, unknownOutcome);
    };

    /** Send the pending document save. False when it did not go through. */
    const sendPending = async (save: PendingSave): Promise<boolean> => {
        store.startSaving([], Date.now());
        keepDraft();
        try {
            const { revision } = await saveEditorDocument(
                store.getState().courseId,
                save.request,
                save.key
            );
            pending = null;
            attempts = 0;
            store.finishSaving(save.document, revision);
            keepDraft();
            onSaved?.();
            // Our save went through earlier, but someone saved after it.
            if (revision < latestRevision) {
                store.setProblem({ kind: "conflict" });
                return false;
            }
            return true;
        } catch (error) {
            const unknownOutcome = isTemporary(error);
            if (!unknownOutcome) pending = null;
            fail(error, unknownOutcome);
            keepDraft();
            return false;
        }
    };

    /** Find out whether a publish request without an answer went through. */
    const settlePublish = async (revision: number): Promise<boolean> => {
        try {
            const latest = await loadEditorDocument(store.getState().courseId);
            unansweredPublish = null;
            if (latest.revision === revision) return true;
            if (
                latest.revision === revision + 1 &&
                latest.status === "PUBLISHED"
            ) {
                store.setStatus("PUBLISHED", latest.revision);
                onSaved?.();
                return true;
            }
            store.setProblem({ kind: "conflict" });
        } catch (error) {
            fail(error, false);
        }
        return false;
    };

    const save = async () => {
        if (
            unansweredPublish &&
            !(await settlePublish(unansweredPublish.revision))
        )
            return;
        if (pending && !(await sendPending(pending))) return;

        const snapshot = store.getState();
        if (snapshot.readOnly || snapshot.document === snapshot.savedDocument)
            return;
        if (savingIssues(editorIssues(snapshot)).length > 0) return;

        const resources = unsavedResources(snapshot);
        const now = Date.now();
        if (
            resources.some(
                (id) => now - (snapshot.frozenIds.get(id) ?? now) > KEY_LIFETIME
            )
        ) {
            store.setProblem({ kind: "unconfirmed" });
            return;
        }

        store.startSaving(resources, now);
        keepDraft();
        try {
            for (const id of resources) {
                const created =
                    id in snapshot.questions
                        ? await createQuestion(snapshot.questions[id], id)
                        : await createText(snapshot.texts[id], id);
                store.setServerId(id, created.id);
            }
        } catch (error) {
            fail(error, false);
            return;
        }
        pending = {
            key: newIdempotencyKey(),
            document: snapshot.document,
            request: {
                expectedRevision: snapshot.revision,
                document: withServerIds(
                    snapshot.document,
                    store.getState().serverIds
                ),
            },
        };
        await sendPending(pending);
    };

    /** Run one save. Does nothing while another one is on its way. */
    const run = async () => {
        clearTimeout(saveTimer);
        saveTimer = undefined;
        const { readOnly, saveProblem } = store.getState();
        if (
            running ||
            readOnly ||
            saveProblem?.kind === "conflict" ||
            saveProblem?.kind === "unconfirmed"
        )
            return;
        // Set again if this attempt fails too.
        if (saveProblem?.kind === "retrying") store.setProblem(null);
        const before = store.getState();
        running = save();
        try {
            await running;
        } finally {
            running = null;
        }
        // Edits made while the requests were out. A failure set its own timer.
        const after = store.getState();
        if (
            !saveTimer &&
            !after.saveProblem &&
            after.document !== after.savedDocument &&
            (after.document !== before.document || after.media !== before.media)
        )
            schedule(SAVE_DELAY);
    };

    const onChange = () => {
        const state = store.getState();
        const changed =
            state.document !== seen.document || state.media !== seen.media;
        seen = state;
        if (!changed) return;
        if (!draftTimer) draftTimer = setTimeout(keepDraft, DRAFT_DELAY);
        // While a retry is due, typing must not bring it forward.
        if (running || state.saveProblem?.kind === "retrying") return;
        if (state.document !== state.savedDocument) schedule(SAVE_DELAY);
    };

    /** Try again now instead of waiting for the next retry. */
    const retry = () => {
        attempts = 0;
        return run();
    };
    const onOnline = () => {
        if (dirty()) void retry();
    };
    const onHide = () => {
        if (draftTimer) keepDraft();
    };

    return {
        /** Listen for edits. Returns the function that stops the queue. */
        start() {
            started = true;
            session = getAttemptSessionId();
            seen = store.getState();
            const unsubscribe = store.subscribe(onChange);
            window.addEventListener("online", onOnline);
            window.addEventListener("pagehide", onHide);
            if (dirty()) {
                keepDraft();
                schedule(SAVE_DELAY);
            }
            return () => {
                // A request already sent still updates the draft when it ends.
                started = false;
                clearTimeout(saveTimer);
                onHide();
                unsubscribe();
                window.removeEventListener("online", onOnline);
                window.removeEventListener("pagehide", onHide);
            };
        },

        retry,

        /** The author accepted sending day-old requests again. */
        resendUnconfirmed() {
            store.restartFrozen(Date.now());
            return retry();
        },

        /**
         * Publish what is on screen: save it first, then change the status.
         * Calling it again after a lost answer repeats the same request.
         */
        async publish(): Promise<PublishResult> {
            const failed = (message: string): PublishResult => ({
                kind: "failed",
                message,
            });
            if (running) await running;
            // A repeated request settles itself; anything else saves first.
            const { revision } = store.getState();
            const repeat =
                unansweredPublish?.revision === revision && !dirty()
                    ? unansweredPublish
                    : null;
            if (!repeat) {
                await retry();
                const { saveProblem } = store.getState();
                if (dirty())
                    return failed(
                        saveProblem && "message" in saveProblem
                            ? `內容還沒有存到伺服器，所以沒有發布。${saveProblem.message}`
                            : "內容還沒有存到伺服器，所以沒有發布。請先處理儲存問題。"
                    );
                if (store.getState().status === "PUBLISHED")
                    return { kind: "published", warnings: [] };
            }

            const attempt = repeat ?? {
                key: newIdempotencyKey(),
                revision: store.getState().revision,
            };
            let release = () => {};
            running = new Promise((resolve) => (release = resolve));
            try {
                const result = await publishCourse(
                    store.getState().courseId,
                    attempt.revision,
                    attempt.key
                );
                unansweredPublish = null;
                store.setStatus(result.status, result.revision);
                onSaved?.();
                return { kind: "published", warnings: result.warnings ?? [] };
            } catch (error) {
                unansweredPublish = isTemporary(error) ? attempt : null;
                if (!(error instanceof ApiError))
                    return failed(
                        "無法連線到伺服器，不確定是否已發布。再試一次不會重複發布。"
                    );
                if (error.type === `${PROBLEM}REVISION_CONFLICT`)
                    return { kind: "conflict" };
                if (error.type === `${PROBLEM}COURSE_NOT_EDITABLE`)
                    store.lock();
                return failed(error.message);
            } finally {
                running = null;
                release();
                // An image may have finished uploading meanwhile.
                if (dirty()) schedule(SAVE_DELAY);
            }
        },

        /** Forget the local changes and their draft. */
        discard() {
            clearTimeout(saveTimer);
            pending = null;
            store.abandon();
            keepDraft();
        },
    };
}
