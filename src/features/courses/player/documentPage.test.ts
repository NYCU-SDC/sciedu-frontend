import { describe, expect, it } from "vitest";
import { materialEditorExamples } from "../../materials/fixtures/materialEditor";
import type { PageInput } from "../../materials/types";
import { resolveDocumentAnswerReferences } from "./answerReferences";
import {
    documentSimulationId,
    documentTextIds,
    toDocumentPages,
    type DocumentPageSource,
} from "./documentPage";

const sources = (pages: PageInput[]): DocumentPageSource[] =>
    structuredClone(pages);

describe("toDocumentPages", () => {
    it("maps the SciArg example to a split/row page", () => {
        const [page] = toDocumentPages(
            sources(materialEditorExamples.sciarg.document.pages)
        );
        expect(page).toMatchObject({
            type: "document",
            stage: "initial",
            chatEnabled: false,
            layout: { reading: "split", questions: "row" },
            answerReference: null,
        });
        expect(page.reading?.map((item) => item.kind)).toEqual([
            "text",
            "image",
        ]);
        expect(page.questions).toHaveLength(1);
        expect(documentTextIds(page)).toHaveLength(1);
    });

    it("maps the CCM example to a stacked/column page with a simulation", () => {
        const [page] = toDocumentPages(
            sources(materialEditorExamples.ccm.document.pages)
        );
        expect(page).toMatchObject({
            stage: "ccm-observation",
            mentalSet: 1,
            layout: { reading: "stacked", questions: "column" },
        });
        expect(documentSimulationId(page)).toBe("ccm-heart-v1");
        expect(page.questions[0].input.kind).toBe("text-choice");
    });

    it("resolves question block ids to question resource ids", () => {
        const [source] = sources(materialEditorExamples.general.document.pages);
        const [page] = toDocumentPages([source]);
        const questionBlock = source.blocks.find(
            (block) => block.type === "QUESTION"
        )!;
        expect(page.questions[0]).toMatchObject({
            questionId: questionBlock.resourceId,
            required: questionBlock.required,
        });
    });

    it("keeps a page without a reading-group as questions only", () => {
        const [source] = sources(materialEditorExamples.general.document.pages);
        source.presentation.nodes = source.presentation.nodes.filter(
            (node) => node.kind !== "reading-group"
        );
        const [page] = toDocumentPages([source]);
        expect(page.reading).toBeNull();
        expect(page.questions).toHaveLength(1);
    });

    it("resolves answer references to a preceding page and its question", () => {
        const [first] = sources(materialEditorExamples.general.document.pages);
        const second = structuredClone(first);
        second.id = "page-2";
        second.presentation.nodes.splice(1, 0, {
            kind: "answer-reference",
            id: "ref",
            title: "先前回答",
            display: "table",
            references: [
                {
                    pageId: first.id,
                    questionBlockId: first.blocks[2].id,
                    label: "初始回答",
                },
            ],
        });
        const pages = toDocumentPages([first, second]);
        expect(pages[1].answerReference?.references).toEqual([
            {
                pageIndex: 0,
                questionId: first.blocks[2].resourceId,
                label: "初始回答",
            },
        ]);

        expect(
            resolveDocumentAnswerReferences(
                pages[1].answerReference!.references,
                { 0: { [first.blocks[2].resourceId]: "我的答案" } },
                [],
                "experiment-1"
            )
        ).toEqual([
            {
                label: "初始回答",
                answer: "我的答案",
                status: "本次紀錄（提交狀態未確認）",
                answeredQuestionId: first.blocks[2].resourceId,
            },
        ]);
    });

    it("uses the submitted option when a CHOICE answer has no local draft", () => {
        const [row] = resolveDocumentAnswerReferences(
            [{ pageIndex: 0, questionId: "q", label: "選擇" }],
            {},
            [
                {
                    id: "a",
                    questionId: "q",
                    experimentId: "experiment-1",
                    userId: "u",
                    selectedOptionId: "option-b",
                    createdAt: "2026-12-27T00:00:00Z",
                },
            ],
            "experiment-1"
        );
        expect(row).toMatchObject({
            answer: "option-b",
            status: "已確認提交",
            answeredQuestionId: "q",
        });
    });

    it("rejects a reference to the same or a later page", () => {
        const [page] = sources(materialEditorExamples.general.document.pages);
        page.presentation.nodes.splice(1, 0, {
            kind: "answer-reference",
            id: "ref",
            title: "",
            display: "single",
            references: [
                {
                    pageId: page.id,
                    questionBlockId: page.blocks[2].id,
                    label: "",
                },
            ],
        });
        expect(() => toDocumentPages([page])).toThrow(
            "教材回答表格引用了不存在的題目"
        );
    });

    it("rejects a node whose block is missing or of the wrong type", () => {
        const [page] = sources(materialEditorExamples.general.document.pages);
        page.blocks = page.blocks.filter((block) => block.type !== "MEDIA");
        expect(() => toDocumentPages([page])).toThrow(
            "教材頁面設定與內容不一致"
        );
    });
});
