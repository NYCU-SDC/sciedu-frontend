import { createContext, useContext, type ReactNode } from "react";
import type { Change, EditorState } from "./state/editorState";
import type { EditorStore } from "./state/editorStore";
import type { EditorIssue } from "./state/selectors";

/** Not text/plain, or dropping on a text field would type into it. */
export const DRAG_TYPE = "application/x-sciedu-editor-item";

export type ConfirmRequest = {
    title: string;
    body: ReactNode;
    confirmLabel: string;
    onConfirm: () => void;
};

export type EditorContextValue = {
    store: EditorStore;
    state: EditorState;
    /** Every issue, including publish-only ones. */
    issues: EditorIssue[];
    /** Run a command against the current state. */
    run: (command: (state: EditorState) => Change | null) => void;
    confirm: (request: ConfirmRequest) => void;
};

export const EditorContext = createContext<EditorContextValue | null>(null);

export function useEditor(): EditorContextValue {
    const value = useContext(EditorContext);
    if (!value) throw new Error("useEditor must be used inside MaterialEditor");
    return value;
}
