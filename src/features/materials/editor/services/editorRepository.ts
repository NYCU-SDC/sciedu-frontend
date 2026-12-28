import { api } from "../../../../shared/utils/api";
import { isAdminDemoMode } from "../../../admin/services/adminRepository";
import { fetchEditorDocument } from "../../../admin/services/courseRepository";
import type { EditorDocument, SaveDocumentRequest } from "../../types";
import type { EditorQuestion } from "../state/editorState";

/*
 * Requests made by the material editor. Every create and save carries an
 * idempotency key so retrying the same operation is safe.
 */

type Created = { id: string };

// The DEV check lets production builds drop the demo module entirely.
const loadDemo = () =>
    import.meta.env.DEV && isAdminDemoMode
        ? import("./demoMaterials")
        : undefined;

/** GET /api/courses/{id}/editor */
export async function loadEditorDocument(
    courseId: string
): Promise<EditorDocument> {
    const demo = await loadDemo();
    if (demo) return demo.loadDocument(courseId);
    const document = await fetchEditorDocument(courseId);
    return {
        ...document,
        // The contract says an array, but the backend sends null for a page
        // without content.
        pages: document.pages.map((page) => ({
            ...page,
            blocks: page.blocks ?? [],
        })),
    };
}

/** POST /api/content/text */
export async function createText(
    content: string,
    idempotencyKey: string
): Promise<Created> {
    const demo = await loadDemo();
    if (demo) return demo.createText(content);
    return api<Created>("/api/content/text", {
        method: "POST",
        idempotencyKey,
        body: JSON.stringify({ content }),
    });
}

/** POST /api/questions */
export async function createQuestion(
    { type, content }: EditorQuestion,
    idempotencyKey: string
): Promise<Created> {
    const demo = await loadDemo();
    if (demo) return demo.createQuestion({ type, content });
    return api<Created>("/api/questions", {
        method: "POST",
        idempotencyKey,
        body: JSON.stringify({ type, content }),
    });
}

/** POST /api/content/media with purpose=material-image */
export async function uploadMaterialImage(
    file: File,
    idempotencyKey: string
): Promise<Created> {
    const demo = await loadDemo();
    if (demo) return demo.uploadImage(file);
    const body = new FormData();
    body.append("content", file);
    body.append("purpose", "material-image");
    return api<Created>("/api/content/media", {
        method: "POST",
        idempotencyKey,
        body,
    });
}

/** PUT /api/courses/{id}/editor */
export async function saveEditorDocument(
    courseId: string,
    request: SaveDocumentRequest,
    idempotencyKey: string
): Promise<EditorDocument> {
    const demo = await loadDemo();
    if (demo) return demo.saveDocument(courseId, request);
    return api<EditorDocument>(`/api/courses/${courseId}/editor`, {
        method: "PUT",
        idempotencyKey,
        body: JSON.stringify(request),
    });
}
