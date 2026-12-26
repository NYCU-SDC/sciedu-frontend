import { afterEach, describe, expect, it, vi } from "vitest";
import { materialEditorExamples } from "../../../materials/fixtures/materialEditor";
import { fetchCourseDefinition } from "./fetchCourseDefinition";

const api = vi.hoisted(() => vi.fn());
vi.mock("../../../../shared/utils/api", () => ({ api }));

afterEach(() => api.mockReset());

const navigation = { variant: "stepper", mainTitle: "教材" } as const;
const { document } = materialEditorExamples.general;
const [source] = document.pages;

function serve(responses: Record<string, unknown>) {
    api.mockImplementation(async (path: string) => {
        if (!(path in responses)) throw new Error(`unexpected ${path}`);
        return responses[path];
    });
}

const detail = (presentation: unknown) => ({
    id: source.id,
    courseId: "course-1",
    title: source.title,
    displayOrder: 0,
    // The API orders blocks by displayOrder; shuffle to prove we sort.
    blocks: source.blocks
        .map((block, index) => ({
            ...block,
            pageId: source.id,
            displayOrder: index,
        }))
        .reverse(),
    presentation,
});

describe("fetchCourseDefinition for v2 courses", () => {
    it("renders from presentation nodes instead of the legacy mapper", async () => {
        serve({
            "/api/courses/course-1": {
                id: "course-1",
                code: document.code,
                title: document.title,
                status: "PUBLISHED",
                presentation: document.presentation,
            },
            "/api/courses/course-1/pages": [
                {
                    id: source.id,
                    courseId: "course-1",
                    title: source.title,
                    displayOrder: 0,
                },
            ],
            [`/api/pages/${source.id}`]: detail(source.presentation),
        });

        const definition = await fetchCourseDefinition("course-1", navigation);

        expect(definition.pages).toHaveLength(1);
        const [page] = definition.pages;
        expect(page).toMatchObject({
            pageId: source.id,
            pageIndex: 0,
            secondaryTitle: source.title,
            contextTextIds: [],
            request: {
                type: "document",
                layout: source.presentation.layout,
            },
        });
        // No legacy 201 config lookups.
        expect(
            api.mock.calls.some(([path]) =>
                String(path).startsWith("/api/content/text/")
            )
        ).toBe(false);
    });

    it("rejects a v2 course whose page has no v2 presentation", async () => {
        serve({
            "/api/courses/course-1": {
                id: "course-1",
                code: document.code,
                title: document.title,
                status: "PUBLISHED",
                presentation: document.presentation,
            },
            "/api/courses/course-1/pages": [
                {
                    id: source.id,
                    courseId: "course-1",
                    title: source.title,
                    displayOrder: 0,
                },
            ],
            [`/api/pages/${source.id}`]: detail(undefined),
        });

        await expect(
            fetchCourseDefinition("course-1", navigation)
        ).rejects.toThrow("新版教材頁面缺少版面設定");
    });
});
