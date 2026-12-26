import type {
    BlockInput,
    Course,
    CoursePresentation,
    DocumentInput,
    EditorDocument,
    PageBlock,
    PresetId,
} from "./types";

export type ToDocumentInputOptions = {
    /**
     * The preset the editor wants saved. Leave undefined to keep the current
     * selection. null clears it. A value equal to the current selection is
     * omitted so the backend does not re-verify an unchanged preset.
     */
    presetId?: PresetId | null;
};

function toBlockInput(block: PageBlock): BlockInput {
    const { id, resourceId, type } = block;
    if (type === "QUESTION")
        return { id, resourceId, type, required: block.required };
    return { id, resourceId, type, required: false };
}

/**
 * Convert an editor snapshot into the save payload.
 *
 * Drops read-only fields (ids of the course, revision, status, timestamps,
 * displayOrder, pageId, resources, editability, warnings). Pages and blocks
 * keep their array order, which is the only order source on save.
 */
export function toDocumentInput(
    doc: EditorDocument,
    options: ToDocumentInputOptions = {}
): DocumentInput {
    const input: DocumentInput = {
        schemaVersion: 2,
        code: doc.code,
        title: doc.title,
        presentation: doc.presentation,
        pages: doc.pages.map((page) => ({
            id: page.id,
            title: page.title,
            blocks: page.blocks.map(toBlockInput),
            presentation: page.presentation,
        })),
    };
    if (doc.description !== undefined) input.description = doc.description;

    const { presetId } = options;
    // null on a LEGACY_UNCONFIRMED course is a real change: it clears the
    // selection to UNSELECTED, so only an already UNSELECTED course omits it.
    const unchanged =
        presetId === doc.preset.presetId &&
        !(presetId === null && doc.preset.selection === "LEGACY_UNCONFIRMED");
    if (presetId !== undefined && !unchanged) input.presetId = presetId;

    return input;
}

/** True for a course that already has a v2 presentation. */
export function isV2Course<T extends Pick<Course, "presentation">>(
    course: T
): course is T & { presentation: CoursePresentation } {
    return course.presentation != null;
}
