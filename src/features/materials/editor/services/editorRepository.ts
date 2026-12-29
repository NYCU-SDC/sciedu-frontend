import { api } from "../../../../shared/utils/api";
import { isAdminDemoMode } from "../../../admin/services/adminRepository";
import {
    fetchEditorDocument,
    type CourseWriteResult,
} from "../../../admin/services/courseRepository";
import type {
    ChatPreset,
    CopyCourseRequest,
    EditorDocument,
    Revision,
    SaveDocumentRequest,
} from "../../types";
import type { EditorQuestion } from "../state/editorState";

/*
 * Requests made by the material editor. Every create and save carries an
 * idempotency key so retrying the same operation is safe.
 */

type Created = { id: string };

/** A request that hangs would block the save queue for good. */
const timeout = () => AbortSignal.timeout(60_000);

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

/** GET /api/chat/presets. Fails rather than answer with an incomplete list. */
export async function listChatPresets(): Promise<ChatPreset[]> {
    const demo = await loadDemo();
    if (demo) return demo.listChatPresets();
    const { items } = await api<{ items: ChatPreset[] }>("/api/chat/presets", {
        signal: timeout(),
    });
    return items;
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
        signal: timeout(),
        body: JSON.stringify({ content }),
    });
}

/** POST /api/questions. Options only exist when copying a choice question. */
export async function createQuestion(
    { type, content, options }: EditorQuestion,
    idempotencyKey: string
): Promise<Created> {
    const demo = await loadDemo();
    if (demo) return demo.createQuestion({ type, content, options });
    return api<Created>("/api/questions", {
        method: "POST",
        idempotencyKey,
        signal: timeout(),
        body: JSON.stringify({
            type,
            content,
            ...(options && {
                options: options.map(({ label, content }) => ({
                    label,
                    content,
                })),
            }),
        }),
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
        signal: timeout(),
        body: JSON.stringify(request),
    });
}

/** PUT /api/courses/{id}/status */
export async function publishCourse(
    courseId: string,
    expectedRevision: Revision,
    idempotencyKey: string
): Promise<Pick<CourseWriteResult, "revision" | "status" | "warnings">> {
    const demo = await loadDemo();
    if (demo) return demo.publishCourse(courseId, expectedRevision);
    return api<CourseWriteResult>(`/api/courses/${courseId}/status`, {
        method: "PUT",
        idempotencyKey,
        signal: timeout(),
        body: JSON.stringify({ status: "PUBLISHED", expectedRevision }),
    });
}

/** POST /api/courses/{id}/copies */
export async function copyCourse(
    courseId: string,
    request: CopyCourseRequest,
    idempotencyKey: string
): Promise<EditorDocument> {
    const demo = await loadDemo();
    if (demo) return demo.copyCourse(courseId, request);
    return api<EditorDocument>(`/api/courses/${courseId}/copies`, {
        method: "POST",
        idempotencyKey,
        signal: timeout(),
        body: JSON.stringify(request),
    });
}
