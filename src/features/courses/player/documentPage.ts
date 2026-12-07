import type {
    AnswerReferenceNode,
    PageLayout,
    PagePresentation as DocumentPresentation,
    QuestionInput,
    SimulationId,
    Stage,
} from "../../materials/types";

/**
 * Render-ready shape of one v2 page: presentation nodes joined with their
 * blocks, so layouts work with resource ids and page indexes instead of block
 * ids and page ids.
 *
 * TODO(sciedu-api#30): the reading-group becomes optional. `reading` is
 * already nullable so a question-only page renders without a reading card.
 */
export type DocumentReadingItem =
    | { kind: "text"; id: string; textId: string }
    | {
          kind: "image";
          id: string;
          mediaId: string;
          alt: string;
          caption: string;
      }
    | { kind: "simulation"; id: string; simulationId: SimulationId };

export type DocumentQuestion = {
    id: string;
    questionId: string;
    label: string;
    required: boolean;
    input: QuestionInput;
};

export type DocumentAnswerReference = {
    pageIndex: number;
    questionId: string;
    label: string;
};

export type DocumentAnswerReferenceCard = {
    id: string;
    title: string;
    display: AnswerReferenceNode["display"];
    references: DocumentAnswerReference[];
};

export type DocumentPage = {
    type: "document";
    stage: Stage | null;
    mentalSet: 1 | 2 | null;
    notice: "ccm-linear-test" | null;
    preview: boolean;
    previewLabel?: string;
    chatEnabled: boolean;
    layout: PageLayout;
    reading: DocumentReadingItem[] | null;
    answerReference: DocumentAnswerReferenceCard | null;
    questions: DocumentQuestion[];
};

/** A v2 page as the student API returns it. */
export type DocumentPageSource = {
    id: string;
    title: string;
    blocks: {
        id: string;
        type: "TEXT" | "MEDIA" | "QUESTION";
        resourceId: string;
        required: boolean;
    }[];
    presentation: DocumentPresentation;
};

const INVALID = "教材頁面設定與內容不一致，請聯絡管理者。";

/**
 * Join every v2 page's nodes with its blocks. Answer references resolve
 * `pageId` + `questionBlockId` to the target page index and question id.
 */
export function toDocumentPages(pages: DocumentPageSource[]): DocumentPage[] {
    const pageIndexById = new Map(pages.map((page, index) => [page.id, index]));

    return pages.map((page, pageIndex) => {
        const blocks = new Map(page.blocks.map((block) => [block.id, block]));
        const resourceOf = (
            blockId: string,
            type: "TEXT" | "MEDIA" | "QUESTION"
        ) => {
            const block = blocks.get(blockId);
            if (!block || block.type !== type) throw new Error(INVALID);
            return block;
        };

        const { presentation } = page;
        let reading: DocumentReadingItem[] | null = null;
        let answerReference: DocumentAnswerReferenceCard | null = null;
        const questions: DocumentQuestion[] = [];

        for (const node of presentation.nodes) {
            switch (node.kind) {
                case "reading-group":
                    reading = node.children.map((child) => {
                        switch (child.kind) {
                            case "text":
                                return {
                                    kind: "text",
                                    id: child.id,
                                    textId: resourceOf(child.blockId, "TEXT")
                                        .resourceId,
                                };
                            case "image":
                                return {
                                    kind: "image",
                                    id: child.id,
                                    mediaId: resourceOf(child.blockId, "MEDIA")
                                        .resourceId,
                                    alt: child.alt,
                                    caption: child.caption,
                                };
                            case "simulation":
                                return {
                                    kind: "simulation",
                                    id: child.id,
                                    simulationId: child.simulationId,
                                };
                        }
                    });
                    break;
                case "answer-reference":
                    answerReference = {
                        id: node.id,
                        title: node.title,
                        display: node.display,
                        references: node.references.map((reference) => {
                            const targetIndex = pageIndexById.get(
                                reference.pageId
                            );
                            if (
                                targetIndex === undefined ||
                                targetIndex >= pageIndex
                            )
                                throw new Error(
                                    "教材回答表格引用了不存在的題目"
                                );
                            const target = pages[targetIndex].blocks.find(
                                (block) =>
                                    block.id === reference.questionBlockId
                            );
                            if (target?.type !== "QUESTION")
                                throw new Error(
                                    "教材回答表格引用了不存在的題目"
                                );
                            return {
                                pageIndex: targetIndex,
                                questionId: target.resourceId,
                                label: reference.label,
                            };
                        }),
                    };
                    break;
                case "question": {
                    const block = resourceOf(node.blockId, "QUESTION");
                    questions.push({
                        id: node.id,
                        questionId: block.resourceId,
                        label: node.label,
                        required: block.required,
                        input: node.input,
                    });
                    break;
                }
            }
        }

        return {
            type: "document",
            stage: presentation.stage,
            mentalSet: presentation.mentalSet,
            notice: presentation.notice,
            preview: presentation.preview ?? false,
            previewLabel: presentation.previewLabel,
            chatEnabled: presentation.chatEnabled,
            layout: presentation.layout,
            reading,
            answerReference,
            questions,
        };
    });
}

/** Text ids shown as body text, in reading order. */
export function documentTextIds(page: DocumentPage): string[] {
    return (page.reading ?? []).flatMap((item) =>
        item.kind === "text" ? [item.textId] : []
    );
}

/** Simulation shown on the page, if any. */
export function documentSimulationId(
    page: DocumentPage
): SimulationId | undefined {
    for (const item of page.reading ?? [])
        if (item.kind === "simulation") return item.simulationId;
    return undefined;
}
