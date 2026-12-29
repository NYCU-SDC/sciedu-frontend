import { ApiError, newIdempotencyKey } from "../../../../shared/utils/api";
import type { Warning } from "../../types";
import { createCourse } from "../../../admin/services/courseRepository";
import { collectIds, reviveIds, type EditorState } from "../state/editorState";
import { currentPreset } from "../state/selectors";
import {
    createQuestion,
    createText,
    saveEditorDocument,
} from "./editorRepository";
import { withServerIds } from "./localDraft";
import { createRequestKeys } from "./requestKeys";
import { unsavedResources } from "./saveQueue";

export type CopyInput = { code: string; title: string };
export type CopyResult = { courseId: string; warnings: Warning[] };

/**
 * Save the content on screen as a new draft course, for when it can no longer
 * be saved to its own course.
 *
 * Calling the returned function again after a failure continues where it
 * stopped: nothing is created twice, and the form may have changed.
 *
 * Page, block and node IDs belong to one course, so all of them are new.
 * Questions are created again like the backend does when it copies a course:
 * sharing them would mix the answers of both courses. Texts and images never
 * change, so they are shared.
 */
export function createLocalCopy(state: EditorState) {
    const {
        document: { presetId: __choice, ...document },
    } = reviveIds(state.document, collectIds(state.document));
    // A new course has no preset yet, so an unchanged one must be sent too.
    let presetId = currentPreset(state);
    let presetRefused = false;
    const questionIds = new Set(
        document.pages.flatMap((page) =>
            page.blocks
                .filter(({ type }) => type === "QUESTION")
                .map(({ resourceId }) => resourceId)
        )
    );
    const textIds = unsavedResources(state).filter(
        (id) => !questionIds.has(id)
    );
    const questionKeys = new Map(
        [...questionIds].map((id) => [id, newIdempotencyKey()])
    );
    const created: Record<string, string> = { ...state.serverIds };
    for (const id of questionIds) delete created[id];
    const keyFor = createRequestKeys();
    let course: { id: string; revision: number } | null = null;

    return async function copy(input: CopyInput): Promise<CopyResult> {
        const code = input.code.trim();
        const title = input.title.trim();
        const { description } = document;
        if (!course) {
            const body = { code, title, description };
            course = await createCourse(body, keyFor(body));
        }
        for (const id of textIds)
            created[id] ??= (await createText(state.texts[id], id)).id;
        for (const [id, key] of questionKeys)
            created[id] ??= (await createQuestion(state.questions[id], key)).id;

        const { id: courseId, revision } = course;
        const save = () => {
            const request = {
                expectedRevision: revision,
                document: {
                    ...withServerIds(document, created),
                    code,
                    title,
                    ...(presetId ? { presetId } : {}),
                },
            };
            return saveEditorDocument(courseId, request, keyFor(request));
        };
        try {
            await save();
        } catch (error) {
            // The course may be locked here, so nobody could choose another
            // preset first. Better a copy without one than no copy.
            if (
                !presetId ||
                !(error instanceof ApiError) ||
                error.type !== "urn:sciedu:problem:PRESET_NOT_AVAILABLE"
            )
                throw error;
            presetId = null;
            presetRefused = true;
            await save();
        }
        const hasChoice = [...questionIds].some(
            (id) => state.questions[id].type === "CHOICE"
        );
        return {
            courseId,
            warnings: [
                // Questions created again have no correct answer, like the
                // backend's own copies. The editor cannot tell if they had one.
                ...(hasChoice ? ["CORRECT_ANSWER_NOT_COPIED"] : []),
                ...(presetRefused ? ["PRESET_NOT_COPIED"] : []),
            ].map((code) => ({ code, message: "" })),
        };
    };
}
