import type {
    CourseStatus,
    DocumentInput,
    EditorDocument,
    Revision,
} from "../../types";
import {
    collectIds,
    createEditorState,
    renameSelection,
    reviveIds,
    type Change,
    type EditorMedia,
    type EditorState,
    type SaveProblem,
    type Selection,
} from "./editorState";

export type EditorStore = ReturnType<typeof createEditorStore>;

/**
 * Holds the editor state outside React. `getState` is the current snapshot and
 * `subscribe` fires after every change, so the save queue listens without going through
 * components.
 */
export function createEditorStore(
    editor: EditorDocument,
    /** Unsaved work kept by this browser, see `restoreDraft`. */
    restored: Partial<EditorState> = {}
) {
    let state = { ...createEditorState(editor), ...restored };
    const listeners = new Set<() => void>();

    const set = (patch: Partial<EditorState>) => {
        state = { ...state, ...patch };
        listeners.forEach((listener) => listener());
    };

    return {
        getState: () => state,

        subscribe(listener: () => void) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },

        /**
         * Apply an edit. A structural edit records an undo step; any other
         * document edit drops it, so undo can never discard later typing.
         */
        apply(change: Change | null) {
            if (!change || state.readOnly) return;
            const { undoMessage, ...patch } = change;
            const undo = undoMessage
                ? {
                      message: undoMessage,
                      document: state.document,
                      selection: state.selection,
                  }
                : change.document
                  ? null
                  : state.undo;
            const edited =
                change.document && state.saveProblem?.kind === "rejected";
            set({
                ...patch,
                undo,
                ...(edited ? { saveProblem: null } : {}),
            });
        },

        select(selection: Selection) {
            set({ selection });
        },

        undo() {
            if (!state.undo || state.readOnly) return;
            const { document, renamed } = reviveIds(
                state.undo.document,
                state.retiredIds
            );
            set({
                document,
                selection: renameSelection(state.undo.selection, renamed),
                undo: null,
            });
        },

        /** Upload progress. Not an edit, so it keeps the undo step. */
        updateMedia(id: string, patch: Partial<EditorMedia>) {
            const current = state.media[id];
            if (!current) return;
            set({ media: { ...state.media, [id]: { ...current, ...patch } } });
        },

        setServerId(localId: string, serverId: string) {
            set({ serverIds: { ...state.serverIds, [localId]: serverId } });
        },

        /** Freeze the resources about to be created. */
        startSaving(resourceIds: Iterable<string>, now: number) {
            const frozenIds = new Map(state.frozenIds);
            for (const id of resourceIds)
                if (!frozenIds.has(id)) frozenIds.set(id, now);
            set({ saving: true, frozenIds });
        },

        /** The author agreed to send unanswered requests again. */
        restartFrozen(now: number) {
            set({
                saveProblem: null,
                frozenIds: new Map(
                    [...state.frozenIds.keys()].map((id) => [id, now])
                ),
            });
        },

        /**
         * Record a successful save of `saved`. Edits made while the request was
         * in flight stay in `document` and keep the editor dirty.
         */
        finishSaving(saved: DocumentInput, revision: Revision) {
            const persistedIds = collectIds(saved);
            const retiredIds = new Set(state.retiredIds);
            for (const id of state.persistedIds)
                if (!persistedIds.has(id)) retiredIds.add(id);
            // An undo during the request may have restored an ID that this save deleted.
            const { document, renamed } = reviveIds(state.document, retiredIds);
            set({
                document,
                selection: renameSelection(state.selection, renamed),
                savedDocument: saved,
                revision,
                persistedIds,
                retiredIds,
                saving: false,
                saveProblem: null,
            });
        },

        /**
         * `unknown` means the server may have stored the document anyway. Then
         * nothing counts as saved, not even going back to the previous version.
         */
        failSaving(problem: SaveProblem, unknown: boolean) {
            set({
                saving: false,
                saveProblem: problem,
                savedDocument: unknown
                    ? { ...state.savedDocument }
                    : state.savedDocument,
            });
        },

        setProblem(saveProblem: SaveProblem | null) {
            set({ saveProblem });
        },

        setDraftKept(draftKept: boolean) {
            if (state.draftKept !== draftKept) set({ draftKept });
        },

        /** The status endpoint also raises the revision. */
        setStatus(status: CourseStatus, revision: Revision) {
            set({ status, revision });
        },

        /** The backend no longer allows edits. Local content stays on screen. */
        lock() {
            set({ readOnly: true, saving: false, saveProblem: null });
        },

        /** Stop counting the local changes as unsaved, before leaving them. */
        abandon() {
            set({ savedDocument: state.document, saving: false });
        },
    };
}
