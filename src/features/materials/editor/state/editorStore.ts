import type { DocumentInput, EditorDocument, Revision } from "../../types";
import {
    collectIds,
    createEditorState,
    renameSelection,
    reviveIds,
    type Change,
    type EditorMedia,
    type EditorState,
    type Selection,
} from "./editorState";

export type EditorStore = ReturnType<typeof createEditorStore>;

/**
 * Holds the editor state outside React. `getState` is the current snapshot and
 * `subscribe` fires after every change, so a save queue (SCIEDU-157) can listen
 * without going through components.
 */
export function createEditorStore(editor: EditorDocument) {
    let state = createEditorState(editor);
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
            set({ ...patch, undo });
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
        startSaving(resourceIds: Iterable<string>) {
            set({
                saving: true,
                saveError: null,
                frozenIds: new Set([...state.frozenIds, ...resourceIds]),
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
                saveError: null,
            });
        },

        /**
         * `unknown` means the server may have stored the document anyway. Then
         * nothing counts as saved, not even going back to the previous version.
         */
        failSaving(message: string, unknown: boolean) {
            set({
                saving: false,
                saveError: message,
                savedDocument: unknown
                    ? { ...state.savedDocument }
                    : state.savedDocument,
            });
        },
    };
}
