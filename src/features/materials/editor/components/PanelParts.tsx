import type { ReactNode } from "react";
import { ArrowLeft, TriangleAlert } from "lucide-react";
import { pageSelection } from "../state/editorState";
import type { EditorIssue } from "../state/selectors";
import { useEditor } from "../EditorContext";
import InfoTip from "./InfoTip";
import styles from "./EditorPanel.module.css";

export function FieldLabel({
    htmlFor,
    children,
    info,
    required = false,
}: {
    htmlFor?: string;
    children: string;
    info?: string;
    required?: boolean;
}) {
    return (
        <span className={styles.label}>
            <label htmlFor={htmlFor}>
                {children}
                {required && <span className={styles.required}> *</span>}
            </label>
            {info && <InfoTip about={children}>{info}</InfoTip>}
        </span>
    );
}

/** Validation messages for one control. Renders nothing when there are none. */
export function Messages({ issues }: { issues: EditorIssue[] }) {
    return [...new Set(issues.map((issue) => issue.message))].map((message) => (
        <p className={styles.message} key={message}>
            <TriangleAlert aria-hidden="true" />
            {message}
        </p>
    ));
}

export function SelectedHeading({
    title,
    note,
}: {
    title: string;
    note?: string;
}) {
    const { state, store } = useEditor();
    return (
        <>
            <button
                type="button"
                className={styles.back}
                onClick={() =>
                    store.select(pageSelection(state.selection.pageId))
                }
            >
                <ArrowLeft aria-hidden="true" />
                返回頁面設定
            </button>
            <div className={styles.heading}>
                <span>已選取</span>
                <h2>{title}</h2>
                {note && <span>{note}</span>}
            </div>
        </>
    );
}

/** Editing controls; disabled as a whole for a read-only course. */
export function Controls({ children }: { children: ReactNode }) {
    const { state } = useEditor();
    return (
        <fieldset className={styles.controls} disabled={state.readOnly}>
            {children}
        </fieldset>
    );
}
