import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ApiModule from "../../../../shared/utils/api";
import { api } from "../../../../shared/utils/api";
import { materialEditorExamples } from "../../fixtures/materialEditor";
import { createEditorState } from "../state/editorState";
import { exampleDocument } from "../testDocuments";
import {
    createQuestion,
    createText,
    loadEditorDocument,
    saveEditorDocument,
    uploadMaterialImage,
} from "./editorRepository";

vi.mock("../../../admin/services/adminRepository", () => ({
    isAdminDemoMode: false,
}));
vi.mock("../../../../shared/utils/api", async (importOriginal) => ({
    ...(await importOriginal<typeof ApiModule>()),
    api: vi.fn(),
}));

beforeEach(() => {
    vi.mocked(api).mockReset().mockResolvedValue({ id: "new" });
});

describe("editor requests", () => {
    it("opens a page without content, which the backend returns with null blocks", async () => {
        const document = exampleDocument();
        const empty = {
            ...document.pages[0],
            blocks: null,
            presentation: { ...document.pages[0].presentation, nodes: [] },
        };
        vi.mocked(api).mockResolvedValue({ ...document, pages: [empty] });
        const loaded = await loadEditorDocument("course-1");
        expect(api).toHaveBeenCalledWith("/api/courses/course-1/editor");
        expect(createEditorState(loaded).document.pages[0].blocks).toEqual([]);
    });

    it("creates texts and questions with an idempotency key", async () => {
        await createText("內容", "key-1");
        await createQuestion({ type: "TEXT", content: "題幹" }, "key-2");
        expect(vi.mocked(api).mock.calls).toEqual([
            [
                "/api/content/text",
                {
                    method: "POST",
                    idempotencyKey: "key-1",
                    signal: expect.any(AbortSignal),
                    body: JSON.stringify({ content: "內容" }),
                },
            ],
            [
                "/api/questions",
                {
                    method: "POST",
                    idempotencyKey: "key-2",
                    signal: expect.any(AbortSignal),
                    body: JSON.stringify({ type: "TEXT", content: "題幹" }),
                },
            ],
        ]);
    });

    it("uploads images as material images", async () => {
        const file = new File(["x"], "heart.png", { type: "image/png" });
        await uploadMaterialImage(file, "key-3");
        const [path, init] = vi.mocked(api).mock.calls[0];
        expect(path).toBe("/api/content/media");
        expect(init?.idempotencyKey).toBe("key-3");
        const body = init?.body as FormData;
        expect(body.get("purpose")).toBe("material-image");
        expect((body.get("content") as File).name).toBe("heart.png");
    });

    it("saves with the expected revision", async () => {
        await saveEditorDocument(
            "course-1",
            materialEditorExamples.general,
            "key-4"
        );
        const [path, init] = vi.mocked(api).mock.calls[0];
        expect(path).toBe("/api/courses/course-1/editor");
        expect(init).toMatchObject({ method: "PUT", idempotencyKey: "key-4" });
        expect(JSON.parse(init?.body as string)).toEqual(
            materialEditorExamples.general
        );
    });
});
