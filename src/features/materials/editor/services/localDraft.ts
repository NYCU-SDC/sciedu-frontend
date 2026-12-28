import { writePersistent } from "../../../experience/persistentStorage";
import {
    materialDraftKey,
    type MaterialDraftScope,
} from "../../../../shared/auth/materialDraftStorage";
import { toDocumentInput } from "../../document";
import type {
    DocumentInput,
    EditorDocument,
    Revision,
    SaveDocumentRequest,
} from "../../types";
import type {
    EditorMedia,
    EditorQuestion,
    EditorState,
} from "../state/editorState";

/** A document save whose answer never arrived. Sent again as it was. */
export type PendingSave = {
    key: string;
    request: SaveDocumentRequest;
    /** The editor document the request was built from. */
    document: DocumentInput;
};

/**
 * Unsaved work of one course, kept in this browser. Resources the server
 * already has are stored under their server ID, so `localIds` only lists what
 * still has to be created. Object URLs and files cannot be stored.
 */
type StoredDraft = {
    version: 1;
    /** The editor that wrote it. Another tab must not remove it. */
    owner: string;
    revision: Revision;
    document: DocumentInput;
    texts: Record<string, string>;
    questions: Record<string, EditorQuestion>;
    /** Images that were chosen but never finished uploading. */
    missingMedia: string[];
    localIds: string[];
    frozenIds: [string, number][];
    pending: { key: string; request: SaveDocumentRequest } | null;
};

/** Point blocks at the IDs the backend returned for local resources. */
export function withServerIds(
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

/** Throws when the browser refuses to store it, for example when full. */
export function writeDraft(
    scope: MaterialDraftScope,
    owner: string,
    state: EditorState,
    pending: PendingSave | null
) {
    const { serverIds } = state;
    const texts: StoredDraft["texts"] = {};
    const questions: StoredDraft["questions"] = {};
    const missingMedia: string[] = [];
    const localIds: string[] = [];
    for (const { type, resourceId } of state.document.pages.flatMap(
        (page) => page.blocks
    )) {
        const id = serverIds[resourceId] ?? resourceId;
        if (type === "TEXT") texts[id] = state.texts[resourceId];
        else if (type === "QUESTION")
            questions[id] = state.questions[resourceId];
        else if (state.media[resourceId]?.status !== "ready")
            missingMedia.push(id);
        if (state.localIds.has(id)) localIds.push(id);
    }
    const draft: StoredDraft = {
        version: 1,
        owner,
        revision: state.revision,
        document: withServerIds(state.document, serverIds),
        texts,
        questions,
        missingMedia,
        localIds,
        frozenIds: [...state.frozenIds].filter(([id]) => localIds.includes(id)),
        pending: pending && { key: pending.key, request: pending.request },
    };
    writePersistent(materialDraftKey(scope), JSON.stringify(draft));
}

function readDraft(scope: MaterialDraftScope): StoredDraft | null {
    try {
        const draft = JSON.parse(
            localStorage.getItem(materialDraftKey(scope)) ?? "null"
        );
        return draft?.version === 1 &&
            draft.document?.schemaVersion === 2 &&
            Array.isArray(draft.document.pages) &&
            typeof draft.revision === "number" &&
            draft.texts &&
            draft.questions &&
            Array.isArray(draft.missingMedia) &&
            Array.isArray(draft.localIds) &&
            Array.isArray(draft.frozenIds)
            ? draft
            : null;
    } catch {
        return null;
    }
}

/** Remove the draft. With `owner`, only when that editor wrote it. */
export function clearDraft(scope: MaterialDraftScope, owner?: string) {
    if (owner && readDraft(scope)?.owner !== owner) return;
    try {
        localStorage.removeItem(materialDraftKey(scope));
    } catch {
        /* No storage available. */
    }
}

export type RestoredDraft = {
    state: Partial<EditorState>;
    pending: PendingSave | null;
};

const same = (left: unknown, right: unknown) =>
    JSON.stringify(left) === JSON.stringify(right);

/**
 * Unsaved work to continue from, or null when there is none.
 *
 * A draft based on another revision starts as a conflict, except when a save
 * is still unanswered: that save may be what created the newer revision, so
 * the queue sends it again first.
 */
export function restoreDraft(
    scope: MaterialDraftScope,
    loaded: EditorDocument
): RestoredDraft | null {
    const draft = readDraft(scope);
    if (!draft) return null;
    const saved = toDocumentInput(loaded);
    if (!draft.pending && same(draft.document, saved)) {
        clearDraft(scope);
        return null;
    }

    const media: Record<string, EditorMedia> = Object.fromEntries([
        // Uploaded but not in the loaded document yet.
        ...draft.document.pages.flatMap((page) =>
            page.blocks
                .filter(({ type }) => type === "MEDIA")
                .map(({ resourceId }) => [resourceId, { status: "ready" }])
        ),
        ...loaded.resources.media.map(({ id, url }) => [
            id,
            { status: "ready", url },
        ]),
        ...draft.missingMedia.map((id) => [id, { status: "missing" }]),
    ]);
    const pending: PendingSave | null = draft.pending && {
        ...draft.pending,
        // The same object means "nothing changed since" to the editor.
        document: same(draft.document, draft.pending.request.document)
            ? draft.document
            : draft.pending.request.document,
    };
    return {
        pending,
        state: {
            document: draft.document,
            revision: draft.revision,
            texts: {
                ...Object.fromEntries(
                    loaded.resources.texts.map(({ id, content }) => [
                        id,
                        content,
                    ])
                ),
                ...draft.texts,
            },
            questions: {
                ...Object.fromEntries(
                    loaded.resources.questions.map(
                        ({ id, type, content, options }) => [
                            id,
                            { type, content, options },
                        ]
                    )
                ),
                ...draft.questions,
            },
            media,
            localIds: new Set(draft.localIds),
            frozenIds: new Map(draft.frozenIds),
            selection: {
                pageId: draft.document.pages[0]?.id ?? null,
                nodeId: null,
                childId: null,
            },
            saveProblem:
                !pending && draft.revision !== loaded.revision
                    ? { kind: "conflict" }
                    : null,
        },
    };
}
