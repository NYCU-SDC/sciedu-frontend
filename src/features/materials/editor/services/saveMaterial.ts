import { ApiError, newIdempotencyKey } from "../../../../shared/utils/api";
import type { DocumentInput, SaveDocumentRequest } from "../../types";
import type { EditorState } from "../state/editorState";
import type { EditorStore } from "../state/editorStore";
import { editorIssues, savingIssues } from "../state/selectors";
import {
    createQuestion,
    createText,
    saveEditorDocument,
} from "./editorRepository";

export type SaveResult = "saved" | "unchanged" | "blocked" | "busy" | "failed";

const UNKNOWN_ERROR =
    "無法連線到伺服器，不確定是否已儲存。內容還保留在這個畫面，請稍後再按一次儲存。";

function saveErrorMessage(error: unknown): string {
    return error instanceof ApiError ? error.message : UNKNOWN_ERROR;
}

/** True when the server certainly did not apply the request. */
function isRejected(error: unknown): boolean {
    return (
        error instanceof ApiError &&
        error.status >= 400 &&
        error.status < 500 &&
        error.type !== "urn:sciedu:problem:REQUEST_IN_PROGRESS"
    );
}

/** Texts and questions the document uses that do not exist on the server yet. */
function unsavedResources(state: EditorState): string[] {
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

function withServerIds(
    document: DocumentInput,
    serverIds: EditorState["serverIds"]
): DocumentInput {
    return {
        ...document,
        pages: document.pages.map((page) => ({
            ...page,
            blocks: page.blocks.map((block) => ({
                ...block,
                resourceId: serverIds[block.resourceId] ?? block.resourceId,
            })),
        })),
    };
}

/**
 * Manual save for one editor. Runs once per call and never retries by itself;
 * debounce, retry and conflict handling belong to SCIEDU-157.
 *
 * Calling it again after a failure is safe: a resource reuses its local ID as
 * the idempotency key and its content is frozen, resources already created are
 * skipped, and an unchanged document is sent with the same key.
 */
export function createSaver(store: EditorStore) {
    let lastRequest: { body: string; key: string } | null = null;

    return async function save(): Promise<SaveResult> {
        const snapshot = store.getState();
        if (snapshot.saving || snapshot.readOnly) return "busy";
        if (snapshot.document === snapshot.savedDocument) return "unchanged";
        if (savingIssues(editorIssues(snapshot)).length > 0) return "blocked";

        const pending = unsavedResources(snapshot);
        store.startSaving(pending);
        try {
            for (const id of pending) {
                const created =
                    id in snapshot.questions
                        ? await createQuestion(snapshot.questions[id], id)
                        : await createText(snapshot.texts[id], id);
                store.setServerId(id, created.id);
            }

            const request: SaveDocumentRequest = {
                expectedRevision: snapshot.revision,
                document: withServerIds(
                    snapshot.document,
                    store.getState().serverIds
                ),
            };
            const body = JSON.stringify(request);
            if (lastRequest?.body !== body)
                lastRequest = { body, key: newIdempotencyKey() };
            const saved = await saveEditorDocument(
                snapshot.courseId,
                request,
                lastRequest.key
            );
            lastRequest = null;
            store.finishSaving(snapshot.document, saved.revision);
            return "saved";
        } catch (error) {
            if (isRejected(error)) lastRequest = null;
            store.failSaving(saveErrorMessage(error), !isRejected(error));
            return "failed";
        }
    };
}
