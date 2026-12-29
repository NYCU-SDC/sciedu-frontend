import { toDocumentInput } from "../../document";
import type {
    CourseStatus,
    DocumentInput,
    EditBlockedReason,
    EditorDocument,
    PresetId,
    QuestionOption,
    QuestionType,
    Revision,
} from "../../types";
import type { PendingMediaState } from "../../validation";

export type Selection = {
    pageId: string | null;
    nodeId: string | null;
    childId: string | null;
};

export type EditorQuestion = {
    type: QuestionType;
    content: string;
    options?: QuestionOption[];
};

export type EditorMedia = {
    status: "ready" | PendingMediaState;
    /** Contract URL for saved images, object URL for local ones. Display only. */
    url?: string;
    fileName?: string;
    error?: string;
    /** Kept so a failed upload can be retried with the same key. */
    file?: File;
};

/** Why the last save did not finish, and what happens next. */
export type SaveProblem =
    /** Network or server trouble. Sent again automatically. */
    | { kind: "retrying"; message: string }
    /** The server refused the content. Waits for an edit or a manual retry. */
    | { kind: "rejected"; message: string }
    /** Someone else saved first. Saving stops until the author decides. */
    | { kind: "conflict" }
    /** A create request from over a day ago never got an answer. */
    | { kind: "unconfirmed" };

export type UndoStep = {
    message: string;
    document: DocumentInput;
    selection: Selection;
};

/**
 * Everything the editor knows about one course.
 *
 * `document` is the save payload, except that blocks edited in this session
 * point at a local resource ID. `serverIds` maps those to the IDs the backend
 * returned, and the mapping is applied only when the payload is built. The
 * document and the undo step therefore never need rewriting after a save.
 */
export type EditorState = {
    courseId: string;
    status: CourseStatus;
    revision: Revision;
    readOnly: boolean;
    blockedReason: EditBlockedReason | null;
    /** As loaded. A choice made here is in `document.presetId`. */
    presetId: PresetId | null;

    document: DocumentInput;
    texts: Readonly<Record<string, string>>;
    questions: Readonly<Record<string, EditorQuestion>>;
    media: Readonly<Record<string, EditorMedia>>;

    /** Resource IDs created in this session. */
    localIds: ReadonlySet<string>;
    /**
     * Local resources whose POST has started, with the time of the first
     * attempt. Later edits need a new ID.
     */
    frozenIds: ReadonlyMap<string, number>;
    serverIds: Readonly<Record<string, string>>;

    /** Page, block and node IDs in the last saved revision. */
    persistedIds: ReadonlySet<string>;
    /** IDs that were saved and then deleted. The backend rejects reusing them. */
    retiredIds: ReadonlySet<string>;

    /** The document of the last successful save; compared by reference. */
    savedDocument: DocumentInput;
    saving: boolean;
    saveProblem: SaveProblem | null;
    /** False when this browser could not store the local draft. */
    draftKept: boolean;

    selection: Selection;
    undo: UndoStep | null;
};

/** What a command changes. `null` from a command means "nothing to do". */
export type Change = {
    document?: DocumentInput;
    texts?: EditorState["texts"];
    questions?: EditorState["questions"];
    media?: EditorState["media"];
    localIds?: ReadonlySet<string>;
    selection?: Selection;
    /** Set for structural edits the author can take back in one step. */
    undoMessage?: string;
};

export function pageSelection(pageId: string | null): Selection {
    return { pageId, nodeId: null, childId: null };
}

/** Every page, block and node ID in a document. */
export function collectIds(document: DocumentInput): Set<string> {
    const ids = new Set<string>();
    for (const page of document.pages) {
        ids.add(page.id);
        for (const block of page.blocks) ids.add(block.id);
        for (const node of page.presentation.nodes) {
            ids.add(node.id);
            if (node.kind === "reading-group")
                for (const child of node.children) ids.add(child.id);
        }
    }
    return ids;
}

export function createEditorState(editor: EditorDocument): EditorState {
    const document = toDocumentInput(editor);
    return {
        courseId: editor.id,
        status: editor.status,
        revision: editor.revision,
        readOnly: !editor.editable,
        blockedReason: editor.editBlockedReason,
        presetId: editor.preset.presetId,
        document,
        texts: Object.fromEntries(
            editor.resources.texts.map((text) => [text.id, text.content])
        ),
        questions: Object.fromEntries(
            editor.resources.questions.map(({ id, type, content, options }) => [
                id,
                { type, content, options },
            ])
        ),
        media: Object.fromEntries(
            editor.resources.media.map((media) => [
                media.id,
                { status: "ready" as const, url: media.url },
            ])
        ),
        localIds: new Set(),
        frozenIds: new Map(),
        serverIds: {},
        persistedIds: collectIds(document),
        retiredIds: new Set(),
        savedDocument: document,
        saving: false,
        saveProblem: null,
        draftKept: true,
        selection: pageSelection(document.pages[0]?.id ?? null),
        undo: null,
    };
}

/**
 * Give new IDs to anything that was saved, deleted and then restored.
 * Returns the same document when nothing needs replacing.
 */
export function reviveIds(
    document: DocumentInput,
    retiredIds: ReadonlySet<string>
): { document: DocumentInput; renamed: ReadonlyMap<string, string> } {
    const renamed = new Map<string, string>();
    for (const id of collectIds(document))
        if (retiredIds.has(id)) renamed.set(id, crypto.randomUUID());
    if (renamed.size === 0) return { document, renamed };

    const rename = (id: string) => renamed.get(id) ?? id;
    return {
        renamed,
        document: {
            ...document,
            pages: document.pages.map((page) => ({
                ...page,
                id: rename(page.id),
                blocks: page.blocks.map((block) => ({
                    ...block,
                    id: rename(block.id),
                })),
                presentation: {
                    ...page.presentation,
                    nodes: page.presentation.nodes.map((node) => {
                        switch (node.kind) {
                            case "reading-group":
                                return {
                                    ...node,
                                    id: rename(node.id),
                                    children: node.children.map((child) =>
                                        child.kind === "simulation"
                                            ? { ...child, id: rename(child.id) }
                                            : {
                                                  ...child,
                                                  id: rename(child.id),
                                                  blockId: rename(
                                                      child.blockId
                                                  ),
                                              }
                                    ),
                                };
                            case "question":
                                return {
                                    ...node,
                                    id: rename(node.id),
                                    blockId: rename(node.blockId),
                                };
                            case "answer-reference":
                                return {
                                    ...node,
                                    id: rename(node.id),
                                    references: node.references.map(
                                        (reference) => ({
                                            ...reference,
                                            pageId: rename(reference.pageId),
                                            questionBlockId: rename(
                                                reference.questionBlockId
                                            ),
                                        })
                                    ),
                                } as typeof node;
                        }
                    }),
                },
            })),
        },
    };
}

export function renameSelection(
    selection: Selection,
    renamed: ReadonlyMap<string, string>
): Selection {
    const rename = (id: string | null) =>
        id === null ? null : (renamed.get(id) ?? id);
    return {
        pageId: rename(selection.pageId),
        nodeId: rename(selection.nodeId),
        childId: rename(selection.childId),
    };
}
