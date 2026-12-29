import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../../shared/utils/api";
import { createCourse } from "../../../admin/services/courseRepository";
import { collectIds } from "../state/editorState";
import { createEditorStore } from "../state/editorStore";
import { editorDocumentOf, exampleDocument } from "../testDocuments";
import {
    createQuestion,
    createText,
    saveEditorDocument,
} from "./editorRepository";
import { createLocalCopy } from "./localCopy";

vi.mock("./editorRepository", () => ({
    createText: vi.fn(),
    createQuestion: vi.fn(),
    saveEditorDocument: vi.fn(),
}));
vi.mock("../../../admin/services/courseRepository", () => ({
    createCourse: vi.fn(),
}));

beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(createCourse).mockResolvedValue({
        id: "new-course",
        revision: 1,
    } as never);
    vi.mocked(createQuestion).mockImplementation(async (__question, key) => ({
        id: `copy-${key}`,
    }));
    vi.mocked(saveEditorDocument).mockImplementation(async (__id, request) =>
        editorDocumentOf(request.document, { revision: 2 })
    );
});

const input = { code: " NEW ", title: "副本" };

describe("createLocalCopy", () => {
    it("saves the local content with IDs and questions of its own", async () => {
        const state = createEditorStore(exampleDocument()).getState();
        const result = await createLocalCopy(state)(input);
        expect(result.courseId).toBe("new-course");

        const [courseId, request] = vi.mocked(saveEditorDocument).mock.calls[0];
        expect(courseId).toBe("new-course");
        expect(request.expectedRevision).toBe(1);
        expect(request.document).toMatchObject({ code: "NEW", title: "副本" });
        const original = collectIds(state.document);
        const copied = collectIds(request.document);
        expect(copied.size).toBe(original.size);
        for (const id of copied) expect(original.has(id)).toBe(false);

        const resources = (type: string, pages = request.document.pages) =>
            pages.flatMap(({ blocks }) =>
                blocks
                    .filter((block) => block.type === type)
                    .map(({ resourceId }) => resourceId)
            );
        expect(resources("TEXT")).toEqual(
            resources("TEXT", state.document.pages)
        );
        for (const id of resources("QUESTION")) expect(id).toMatch(/^copy-/);
        expect(createText).not.toHaveBeenCalled();
    });

    it("continues after a failure without creating anything twice", async () => {
        const copy = createLocalCopy(
            createEditorStore(exampleDocument()).getState()
        );
        vi.mocked(createCourse).mockRejectedValueOnce(new TypeError("net"));
        await expect(copy(input)).rejects.toThrow();
        vi.mocked(saveEditorDocument).mockRejectedValueOnce(
            new ApiError("x", 503)
        );
        await expect(copy(input)).rejects.toThrow();
        const questions = vi.mocked(createQuestion).mock.calls.length;
        await copy(input);
        const [first, second, ...rest] = vi.mocked(createCourse).mock.calls;
        expect(second).toEqual(first);
        expect(rest).toHaveLength(0);
        expect(createQuestion).toHaveBeenCalledTimes(questions);
        const saves = vi.mocked(saveEditorDocument).mock.calls;
        expect(saves[1]).toEqual(saves[0]);
    });

    const withPreset = () =>
        createEditorStore(
            exampleDocument("general", {
                preset: {
                    selection: "SELECTED",
                    presetId: "teacher",
                    availability: "AVAILABLE",
                },
            })
        ).getState();
    it("keeps the preset the course already had", async () => {
        await createLocalCopy(withPreset())(input);
        expect(
            vi.mocked(saveEditorDocument).mock.calls[0][1].document.presetId
        ).toBe("teacher");
    });
    it("copies without a preset that no longer exists, and says so", async () => {
        vi.mocked(saveEditorDocument).mockRejectedValueOnce(
            new ApiError("x", 422, {
                type: "urn:sciedu:problem:PRESET_NOT_AVAILABLE",
            })
        );
        const { warnings } = await createLocalCopy(withPreset())(input);
        expect(
            vi.mocked(saveEditorDocument).mock.lastCall![1].document
        ).not.toHaveProperty("presetId");
        expect(warnings.map(({ code }) => code)).toContain("PRESET_NOT_COPIED");
    });

    it("uses a new key after the code was changed", async () => {
        const copy = createLocalCopy(
            createEditorStore(exampleDocument()).getState()
        );
        vi.mocked(createCourse).mockRejectedValueOnce(new ApiError("x", 409));
        await expect(copy(input)).rejects.toThrow();
        await copy({ ...input, code: "OTHER" });
        const [first, second] = vi.mocked(createCourse).mock.calls;
        expect(second[1]).not.toBe(first[1]);
    });

    it("copies choice options and says that correct answers are missing", async () => {
        const document = exampleDocument();
        const question = document.resources.questions[0];
        question.type = "CHOICE";
        question.options = [{ id: "a", label: "A", content: "相同" }];
        const { warnings } = await createLocalCopy(
            createEditorStore(document).getState()
        )(input);
        expect(vi.mocked(createQuestion).mock.calls[0][0].options).toEqual(
            question.options
        );
        expect(warnings.map(({ code }) => code)).toEqual([
            "CORRECT_ANSWER_NOT_COPIED",
        ]);
    });
});
