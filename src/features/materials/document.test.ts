import { describe, expect, it } from "vitest";
import { isV2Course, toDocumentInput } from "./document";
import { materialEditorExamples } from "./fixtures/materialEditor";
import { materialEditorResponse } from "./fixtures/materialEditorResponse";
import type { Course, EditorDocument, SaveDocumentRequest } from "./types";

const READ_ONLY_DOCUMENT_FIELDS = [
    "id",
    "revision",
    "status",
    "preset",
    "resources",
    "editable",
    "editBlockedReason",
    "warnings",
    "createdAt",
    "updatedAt",
];
const READ_ONLY_PAGE_FIELDS = ["displayOrder", "createdAt", "updatedAt"];
const READ_ONLY_BLOCK_FIELDS = [
    "pageId",
    "displayOrder",
    "createdAt",
    "updatedAt",
];

const response: EditorDocument = materialEditorResponse;

describe("material editor examples", () => {
    it("type-check every example request against the contract", () => {
        const examples: Record<string, SaveDocumentRequest> =
            materialEditorExamples;
        expect(Object.keys(examples)).toEqual([
            "empty",
            "general",
            "sciarg",
            "ccm",
        ]);
    });

    it("reject a document that breaks the contract", () => {
        const invalid: SaveDocumentRequest = {
            expectedRevision: 1,
            document: {
                ...materialEditorExamples.empty.document,
                // @ts-expect-error profile must be general, sciarg or ccm
                presentation: { version: 2, profile: "other" },
            },
        };
        expect(invalid.expectedRevision).toBe(1);
    });
});

describe("toDocumentInput", () => {
    it("drops every read-only field from the editor response", () => {
        const input = toDocumentInput(response);

        for (const field of READ_ONLY_DOCUMENT_FIELDS)
            expect(input).not.toHaveProperty(field);
        for (const page of input.pages) {
            for (const field of READ_ONLY_PAGE_FIELDS)
                expect(page).not.toHaveProperty(field);
            for (const block of page.blocks)
                for (const field of READ_ONLY_BLOCK_FIELDS)
                    expect(block).not.toHaveProperty(field);
        }
    });

    it("round-trips the response back to the general example request", () => {
        expect(toDocumentInput(response)).toEqual(
            materialEditorExamples.general.document
        );
    });

    it("keeps page and block order from the arrays, not displayOrder", () => {
        const [page] = response.pages;
        const reversed: EditorDocument = {
            ...response,
            pages: [
                {
                    ...page,
                    displayOrder: 0,
                    blocks: [...page.blocks].reverse(),
                },
            ],
        };

        expect(
            toDocumentInput(reversed).pages[0].blocks.map((block) => block.id)
        ).toEqual([...page.blocks].reverse().map((block) => block.id));
    });

    it("forces required=false on TEXT and MEDIA blocks", () => {
        const [page] = response.pages;
        const doc: EditorDocument = {
            ...response,
            pages: [
                {
                    ...page,
                    blocks: page.blocks.map((block) => ({
                        ...block,
                        required: true,
                    })),
                },
            ],
        };

        const blocks = toDocumentInput(doc).pages[0].blocks;
        expect(blocks.map((block) => [block.type, block.required])).toEqual([
            ["TEXT", false],
            ["MEDIA", false],
            ["QUESTION", true],
        ]);
    });

    it("keeps description when present", () => {
        expect(
            toDocumentInput({ ...response, description: "說明" }).description
        ).toBe("說明");
    });

    describe("presetId", () => {
        const selected: EditorDocument = {
            ...response,
            preset: {
                selection: "SELECTED",
                presetId: "preset-a",
                availability: "AVAILABLE",
            },
        };

        it("is omitted when the editor does not pass one", () => {
            expect(toDocumentInput(selected)).not.toHaveProperty("presetId");
        });

        it("is omitted when unchanged", () => {
            expect(
                toDocumentInput(selected, { presetId: "preset-a" })
            ).not.toHaveProperty("presetId");
        });

        it("is sent when changed", () => {
            expect(
                toDocumentInput(selected, { presetId: "preset-b" }).presetId
            ).toBe("preset-b");
        });

        it("is sent as null to clear a selection", () => {
            expect(
                toDocumentInput(selected, { presetId: null })
            ).toHaveProperty("presetId", null);
        });

        it("is sent as null to resolve a legacy unconfirmed preset", () => {
            const legacy: EditorDocument = {
                ...response,
                preset: {
                    selection: "LEGACY_UNCONFIRMED",
                    presetId: null,
                    availability: null,
                },
            };
            expect(toDocumentInput(legacy, { presetId: null })).toHaveProperty(
                "presetId",
                null
            );
            expect(toDocumentInput(legacy)).not.toHaveProperty("presetId");
        });

        it("is omitted when clearing an already unselected course", () => {
            expect(
                toDocumentInput(response, { presetId: null })
            ).not.toHaveProperty("presetId");
        });
    });
});

describe("isV2Course", () => {
    const legacy: Course = {
        id: "course-1",
        code: "legacy",
        title: "Legacy",
        status: "PUBLISHED",
        createdAt: "2026-11-15T00:00:00Z",
        updatedAt: "2026-11-15T00:00:00Z",
    };

    it("is false for a legacy course without presentation", () => {
        expect(isV2Course(legacy)).toBe(false);
    });

    it("is true when presentation exists", () => {
        expect(
            isV2Course({ ...legacy, presentation: response.presentation })
        ).toBe(true);
    });
});
