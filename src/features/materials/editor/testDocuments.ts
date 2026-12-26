import { materialEditorExamples } from "../fixtures/materialEditor";
import type { DocumentInput, EditorDocument } from "../types";

/** Test helper: the EditorDocument the API would return for a saved document. */
export function editorDocumentOf(
    document: DocumentInput,
    overrides: Partial<EditorDocument> = {}
): EditorDocument {
    const at = "2026-11-15T00:00:00Z";
    return {
        schemaVersion: 2,
        id: "course-1",
        revision: 1,
        code: document.code,
        title: document.title,
        status: "DRAFT",
        presentation: document.presentation,
        preset: { selection: "UNSELECTED", presetId: null, availability: null },
        pages: document.pages.map((page, displayOrder) => ({
            ...page,
            displayOrder,
            createdAt: at,
            updatedAt: at,
            blocks: page.blocks.map((block, order) => ({
                ...block,
                pageId: page.id,
                displayOrder: order,
                createdAt: at,
                updatedAt: at,
            })),
        })),
        resources: {
            texts: [
                {
                    id: "00000000-0000-4000-8000-000000000100",
                    type: "TEXT",
                    content: "共用的說明文字",
                },
            ],
            questions: [
                {
                    id: "00000000-0000-4000-8000-000000000102",
                    type: "TEXT",
                    content: "你觀察到什麼？",
                },
            ],
            media: [
                {
                    id: "00000000-0000-4000-8000-000000000101",
                    type: "MEDIA",
                    url: "/api/content/media/00000000-0000-4000-8000-000000000101",
                    mimeType: "image/png",
                    sizeBytes: 1024,
                },
            ],
        },
        editable: true,
        editBlockedReason: null,
        createdAt: at,
        updatedAt: at,
        ...overrides,
    };
}

export function exampleDocument(
    name: keyof typeof materialEditorExamples = "general",
    overrides: Partial<EditorDocument> = {}
): EditorDocument {
    // A copy, so a test can change it without affecting the others.
    return structuredClone(
        editorDocumentOf(materialEditorExamples[name].document, overrides)
    );
}
