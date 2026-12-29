import type {
    AnswerReferenceNode,
    DocumentInput,
    PageInput,
    PageLayout,
    PageNode,
    QuestionNode,
    ReadingChildNode,
    ReadingGroupNode,
    SimulationId,
} from "../../types";
import {
    locateIssue,
    validateDocument,
    type PendingMediaState,
    type ValidationIssue,
} from "../../validation";
import type { EditorQuestion, EditorState } from "./editorState";

export const SIMULATION_LABELS: Record<SimulationId, string> = {
    "dark-room-v1": "暗房模擬",
    "ccm-heart-v1": "心臟模擬",
    "ccm-marrow-v1": "骨髓模擬",
};

export function layoutLabel(layout: PageLayout): string {
    return `${layout.reading === "split" ? "左右分欄" : "上下排列"} · 題目${layout.questions === "row" ? "橫向" : "縱向"}`;
}

/** Single-line summary, cut by code point so emoji and rare characters survive. */
export function excerpt(text: string, max = 18): string {
    const characters = [...text.replace(/\s+/g, " ").trim()];
    return characters.length > max
        ? `${characters.slice(0, max).join("")}…`
        : characters.join("");
}

export function findPage(
    document: DocumentInput,
    pageId: string | null
): PageInput | undefined {
    return document.pages.find((page) => page.id === pageId);
}

export function findNode(
    page: PageInput | undefined,
    nodeId: string | null
): PageNode | undefined {
    return page?.presentation.nodes.find((node) => node.id === nodeId);
}

export function questionNodes(page: PageInput): QuestionNode[] {
    return page.presentation.nodes.filter((node) => node.kind === "question");
}

export function readingGroup(page: PageInput): ReadingGroupNode | undefined {
    return page.presentation.nodes.find(
        (node) => node.kind === "reading-group"
    );
}

export function answerReference(
    page: PageInput
): AnswerReferenceNode | undefined {
    return page.presentation.nodes.find(
        (node) => node.kind === "answer-reference"
    );
}

export function resourceIdOf(
    page: PageInput,
    blockId: string
): string | undefined {
    return page.blocks.find((block) => block.id === blockId)?.resourceId;
}

export function questionOf(
    state: Pick<EditorState, "questions">,
    page: PageInput,
    blockId: string
): EditorQuestion | undefined {
    const resourceId = resourceIdOf(page, blockId);
    return resourceId === undefined ? undefined : state.questions[resourceId];
}

/** Where a reference points, or undefined when the question no longer exists. */
export function referenceTarget(
    document: DocumentInput,
    reference: { pageId: string; questionBlockId: string }
) {
    const pageIndex = document.pages.findIndex(
        (page) => page.id === reference.pageId
    );
    const page = document.pages[pageIndex];
    if (!page) return undefined;
    const questionIndex = questionNodes(page).findIndex(
        (node) => node.blockId === reference.questionBlockId
    );
    return questionIndex < 0 ? undefined : { page, pageIndex, questionIndex };
}

/** Pages whose answer reference uses a matching question, one entry per row. */
export function referencesTo(
    document: DocumentInput,
    matches: (reference: { pageId: string; questionBlockId: string }) => boolean
): { pageIndex: number }[] {
    return document.pages.flatMap((page, pageIndex) =>
        page.presentation.nodes.flatMap((node) =>
            node.kind === "answer-reference"
                ? node.references.filter(matches).map(() => ({ pageIndex }))
                : []
        )
    );
}

/** The course's preset, counting a choice that is not saved yet. */
export function currentPreset({
    document,
    presetId,
}: Pick<EditorState, "document" | "presetId">): string | null {
    return document.presetId !== undefined ? document.presetId : presetId;
}

export type EditorIssue = ValidationIssue & {
    pageId: string | null;
    nodeId: string | null;
    childId: string | null;
};

function withLocation(
    document: DocumentInput,
    issue: ValidationIssue
): EditorIssue {
    const location = locateIssue(issue.path);
    const page =
        location.pageIndex === undefined
            ? undefined
            : document.pages[location.pageIndex];
    const nodes = page?.presentation.nodes ?? [];
    let node: PageNode | undefined;
    let child: ReadingChildNode | undefined;

    if (location.nodeIndex !== undefined) {
        node = nodes[location.nodeIndex];
        if (location.childIndex !== undefined && node?.kind === "reading-group")
            child = node.children[location.childIndex];
    } else if (page && location.blockIndex !== undefined) {
        // Block issues (for example a pending image) belong to the node showing the block.
        const blockId = page.blocks[location.blockIndex]?.id;
        for (const candidate of nodes) {
            if (candidate.kind === "question" && candidate.blockId === blockId)
                node = candidate;
            if (candidate.kind !== "reading-group") continue;
            const match = candidate.children.find(
                (item) => item.kind !== "simulation" && item.blockId === blockId
            );
            if (match) {
                node = candidate;
                child = match;
            }
        }
    }
    return {
        ...issue,
        pageId: page?.id ?? null,
        nodeId: node?.id ?? null,
        childId: child?.id ?? null,
    };
}

/**
 * All issues including publish-only ones, each tied to a page, node and child.
 * The server holds every save of a published course to the publish rules, so
 * there they are ordinary errors.
 */
export function editorIssues(
    state: Pick<
        EditorState,
        "status" | "document" | "texts" | "questions" | "media" | "presetId"
    >
): EditorIssue[] {
    const pendingMedia = new Map<string, PendingMediaState>();
    for (const [id, media] of Object.entries(state.media))
        if (media.status !== "ready") pendingMedia.set(id, media.status);

    // New texts and questions are created as part of saving, so unlike images
    // they are never "pending" from the author's point of view.
    return validateDocument(state.document, "publish", {
        presetId: state.presetId,
        texts: state.texts,
        questions: Object.fromEntries(
            Object.entries(state.questions).map(([id, question]) => [
                id,
                {
                    type: question.type,
                    content: question.content,
                    options: question.options?.map((option) => option.content),
                },
            ])
        ),
        pendingMedia,
    }).map((issue) =>
        withLocation(
            state.document,
            state.status === "PUBLISHED" && issue.severity === "publish"
                ? { ...issue, severity: "error" }
                : issue
        )
    );
}

/** Issues that stop a save. Publish-only issues do not count. */
export function savingIssues(issues: EditorIssue[]): EditorIssue[] {
    return issues.filter((issue) => issue.severity !== "publish");
}

export type SaveStatus = {
    tone: "saved" | "pending" | "saving" | "blocked";
    text: string;
};

/** Text follows Figma "06 Validation & Save States". */
export function saveStatus(
    state: Pick<
        EditorState,
        "saving" | "document" | "savedDocument" | "saveProblem"
    >,
    issues: EditorIssue[]
): SaveStatus {
    if (state.saving) return { tone: "saving", text: "儲存中⋯" };
    const problem = state.saveProblem?.kind;
    if (problem === "conflict")
        return { tone: "blocked", text: "教材已被其他人修改，尚未儲存" };
    if (problem === "unconfirmed")
        return { tone: "blocked", text: "需要確認上次的儲存結果" };
    if (state.document === state.savedDocument)
        return { tone: "saved", text: "已儲存至伺服器" };
    const blocking = savingIssues(issues);
    const incomplete = blocking.filter(
        (issue) => issue.severity === "incomplete"
    ).length;
    if (incomplete > 0)
        return {
            tone: "blocked",
            text: `有 ${incomplete} 項未完成內容，只存在本機`,
        };
    if (blocking.length > 0)
        return {
            tone: "blocked",
            text: `有 ${blocking.length} 個問題，修正後才會儲存`,
        };
    if (problem === "retrying")
        return { tone: "pending", text: "暫時無法儲存，會自動重試" };
    if (problem === "rejected") return { tone: "blocked", text: "儲存失敗" };
    return { tone: "pending", text: "有未儲存的變更" };
}
