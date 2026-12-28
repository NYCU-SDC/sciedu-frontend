import { newIdempotencyKey } from "../../../../shared/utils/api";
import type { Warning } from "../../types";
import { createCourse } from "../../../admin/services/courseRepository";
import { collectIds, reviveIds, type EditorState } from "../state/editorState";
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
    const { document } = reviveIds(state.document, collectIds(state.document));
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

        const request = {
            expectedRevision: course.revision,
            document: {
                ...withServerIds(document, created),
                code,
                title,
            },
        };
        await saveEditorDocument(course.id, request, keyFor(request));
        const hasChoice = [...questionIds].some(
            (id) => state.questions[id].type === "CHOICE"
        );
        return {
            courseId: course.id,
            // Questions created again have no correct answer, like the
            // backend's own copies. The editor cannot tell if they had one.
            warnings: hasChoice
                ? [{ code: "CORRECT_ANSWER_NOT_COPIED", message: "" }]
                : [],
        };
    };
}
