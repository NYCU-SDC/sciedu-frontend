import { ApiError } from "../../../../shared/utils/api";
import { problemMessage } from "../../../../shared/utils/problemMessage";
import { materialEditorExamples } from "../../fixtures/materialEditor";
import { toDocumentInput } from "../../document";
import type {
    ChatPreset,
    CopyCourseRequest,
    DocumentInput,
    EditorDocument,
    PresetState,
    QuestionResource,
    Resources,
    SaveDocumentRequest,
} from "../../types";

/**
 * In-memory backend for `VITE_ADMIN_DEMO_MODE`. Loaded only in DEV, never
 * touches the network and forgets everything on reload.
 *
 * Open `/admin/courses/demo-general/edit`, `demo-sciarg`, `demo-ccm`,
 * `demo-empty` or `demo-locked` (read-only). Other IDs get the general example.
 */
const DEMO_IMAGE = `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="#dcece5"/><circle cx="120" cy="100" r="55" fill="#e8a0a0"/><circle cx="200" cy="100" r="45" fill="#c06060"/></svg>`
)}`;

const now = "2026-11-15T00:00:00Z";
const documents = new Map<string, EditorDocument>();
const resources = {
    texts: new Map<string, string>([
        [
            "00000000-0000-4000-8000-000000000100",
            "## 觀察重點\n\n請先閱讀說明，再根據你的**經驗**作答。\n\n- 先觀察\n- 再記錄",
        ],
    ]),
    questions: new Map<string, Omit<QuestionResource, "id">>([
        [
            "00000000-0000-4000-8000-000000000102",
            { type: "TEXT", content: "你觀察到的兩個結果相同嗎？" },
        ],
    ]),
    media: new Map<string, { url: string; mimeType: string; size: number }>([
        [
            "00000000-0000-4000-8000-000000000101",
            { url: DEMO_IMAGE, mimeType: "image/png", size: 1024 },
        ],
    ]),
};

const NO_PRESET: PresetState = {
    selection: "UNSELECTED",
    presetId: null,
    availability: null,
};

const respond = <T>(value: T, delay = 300) =>
    new Promise<T>((resolve) =>
        setTimeout(() => resolve(structuredClone(value)), delay)
    );

function hydrate(document: DocumentInput): Resources {
    const used = new Set(
        document.pages.flatMap((page) => [
            ...page.blocks.map((block) => block.resourceId),
            ...page.presentation.contextTextIds,
        ])
    );
    const pick = <V>(source: Map<string, V>) =>
        [...source].filter(([id]) => used.has(id));
    return {
        texts: pick(resources.texts).map(([id, content]) => ({
            id,
            type: "TEXT",
            content,
        })),
        questions: pick(resources.questions).map(([id, question]) => ({
            id,
            ...question,
        })),
        media: pick(resources.media).map(([id, { url, mimeType, size }]) => ({
            id,
            type: "MEDIA",
            url,
            mimeType,
            sizeBytes: size,
        })),
    };
}

function toEditorDocument(
    id: string,
    document: DocumentInput,
    revision: number,
    {
        locked = false,
        preset = NO_PRESET,
    }: { locked?: boolean; preset?: PresetState } = {}
): EditorDocument {
    return {
        schemaVersion: 2,
        id,
        revision,
        code: document.code,
        title: document.title,
        description: document.description,
        status: "DRAFT",
        presentation: document.presentation,
        preset,
        pages: document.pages.map((page, displayOrder) => ({
            ...page,
            displayOrder,
            createdAt: now,
            updatedAt: now,
            blocks: page.blocks.map((block, order) => ({
                ...block,
                pageId: page.id,
                displayOrder: order,
                createdAt: now,
                updatedAt: now,
            })),
        })),
        resources: hydrate(document),
        createdAt: now,
        updatedAt: now,
        ...(locked
            ? { editable: false, editBlockedReason: "FORMALLY_USED" }
            : { editable: true, editBlockedReason: null }),
    };
}

export function loadDocument(courseId: string): Promise<EditorDocument> {
    let document = documents.get(courseId);
    if (!document) {
        const name = courseId.replace(/^demo-/, "");
        const example =
            name in materialEditorExamples
                ? (name as keyof typeof materialEditorExamples)
                : "general";
        document = toEditorDocument(
            courseId,
            materialEditorExamples[example].document,
            1,
            { locked: name === "locked" }
        );
        documents.set(courseId, document);
    }
    return respond(document);
}

export function listChatPresets(): Promise<ChatPreset[]> {
    return respond([
        { id: "demo-teacher", description: "示範：引導學生說明想法的老師" },
        { id: "demo-peer", description: "示範：和學生一起討論的同學" },
    ]);
}

/** Like the backend: omitted keeps the selection, null clears it. */
function savedPreset(
    { presetId }: DocumentInput,
    current: PresetState = NO_PRESET
): PresetState {
    if (presetId === undefined) return current;
    return presetId === null
        ? NO_PRESET
        : { selection: "SELECTED", presetId, availability: "AVAILABLE" };
}

export function createText(content: string): Promise<{ id: string }> {
    const id = crypto.randomUUID();
    resources.texts.set(id, content);
    return respond({ id }, 100);
}

export function createQuestion(
    question: Omit<QuestionResource, "id">
): Promise<{ id: string }> {
    const id = crypto.randomUUID();
    resources.questions.set(id, question);
    return respond({ id }, 100);
}

/** Files with "fail" in the name are rejected, to show the failed state. */
export async function uploadImage(file: File): Promise<{ id: string }> {
    if (file.name.includes("fail")) {
        await respond(null, 800);
        throw new ApiError(problemMessage(undefined, 503), 503);
    }
    const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
    const id = crypto.randomUUID();
    resources.media.set(id, { url, mimeType: file.type, size: file.size });
    return respond({ id }, 800);
}

function expectRevision(courseId: string, expected: number) {
    const current = documents.get(courseId);
    if (current && current.revision !== expected) {
        const type = "urn:sciedu:problem:REVISION_CONFLICT";
        throw new ApiError(problemMessage(type, 409), 409, { type });
    }
    return current;
}

export async function saveDocument(
    courseId: string,
    { expectedRevision, document }: SaveDocumentRequest
): Promise<EditorDocument> {
    const current = expectRevision(courseId, expectedRevision);
    const saved = {
        ...toEditorDocument(courseId, document, expectedRevision + 1, {
            preset: savedPreset(document, current?.preset),
        }),
        status: current?.status ?? "DRAFT",
    };
    documents.set(courseId, saved);
    return respond(saved, 500);
}

export async function publishCourse(
    courseId: string,
    expectedRevision: number
): Promise<Pick<EditorDocument, "revision" | "status" | "warnings">> {
    const current = expectRevision(courseId, expectedRevision);
    if (!current) throw new ApiError(problemMessage(undefined, 404), 404);
    const published: EditorDocument = {
        ...current,
        status: "PUBLISHED",
        revision: expectedRevision + 1,
    };
    documents.set(courseId, published);
    return respond(published, 500);
}

/** The copy shares its page IDs with the source, which only matters here. */
export async function copyCourse(
    courseId: string,
    { expectedSourceRevision, code, title }: CopyCourseRequest
): Promise<EditorDocument> {
    const source = expectRevision(courseId, expectedSourceRevision);
    if (!source) throw new ApiError(problemMessage(undefined, 404), 404);
    const id = crypto.randomUUID();
    const copy = toEditorDocument(
        id,
        { ...toDocumentInput(source), code, title },
        1,
        { preset: source.preset }
    );
    documents.set(id, copy);
    return respond(copy, 500);
}
