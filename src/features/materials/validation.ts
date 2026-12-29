import type {
    BlockInput,
    ChatOverride,
    DocumentInput,
    EditorDocument,
    PageInput,
    PageNode,
    PresetId,
    QuestionNode,
    QuestionType,
    ReadingChildNode,
} from "./types";

/**
 * Client-side checks run before save and publish.
 *
 * The backend answers 422 without saying where the problem is, so the editor
 * runs these rules first and points the author at a page or node. Rules follow
 * the constraints in sciedu-api `service/materials.tsp` (origin/main 2ccaadb).
 *
 * Messages follow the Figma rule table in "06 Validation & Save States".
 *
 * TODO(sciedu-api#30): the leading reading-group becomes optional (at most
 * one, and only first), and chat pages need `llmDescription` on images before
 * publish ("這頁開啟了聊天，圖片需要填寫「這張圖在呈現什麼？」", severity
 * publish). Flip READING_GROUP_REQUIRED and add that rule once it lands.
 */
export const READING_GROUP_REQUIRED = true;

export type ValidationMode = "save" | "publish";

/**
 * - error: the server would reject the document, so it cannot be saved.
 * - incomplete: the document only exists locally (for example an image that
 *   has not finished uploading). Saving waits until it is resolved.
 * - publish: allowed in a draft but blocks publishing.
 */
export type ValidationSeverity = "error" | "incomplete" | "publish";

export type ValidationCode =
    | "REQUIRED"
    | "TOO_LONG"
    | "TOO_MANY"
    | "TOO_FEW"
    | "OUT_OF_RANGE"
    | "DUPLICATE_ID"
    | "DUPLICATE_VALUE"
    | "NODE_BLOCK_MISSING"
    | "NODE_BLOCK_TYPE_MISMATCH"
    | "BLOCK_NODE_MISSING"
    | "BLOCK_NODE_DUPLICATE"
    | "QUESTION_ORDER_MISMATCH"
    | "INPUT_TYPE_MISMATCH"
    | "REFERENCE_PAGE_NOT_PRECEDING"
    | "REFERENCE_NOT_QUESTION"
    | "READING_GROUP_NO_TEXT"
    | "TEMPLATE_READING_GROUP_MISSING"
    | "TEMPLATE_ORDER"
    | "TEMPLATE_ROW_TOO_MANY_QUESTIONS"
    | "PREVIEW_HAS_SIMULATION"
    | "RESOURCE_PENDING"
    | "PUBLISH_NO_PAGES"
    | "PUBLISH_EMPTY_PAGE"
    | "PUBLISH_PRESET_REQUIRED"
    | "PUBLISH_IMAGE_DESCRIPTION_REQUIRED"
    | "TEXT_EMPTY"
    | "QUESTION_STEM_EMPTY";

export type ValidationIssue = {
    /** JSON Pointer into the DocumentInput, e.g. /pages/0/presentation/nodes/1. */
    path: string;
    code: ValidationCode;
    severity: ValidationSeverity;
    message: string;
};

export type ValidationContext = {
    /**
     * The preset that will be in effect after saving. Needed for the publish
     * rule that chat pages require a preset.
     */
    presetId?: PresetId | null;
    /** Question resources by id. Unknown questions skip the stem, type and option checks. */
    questions?: Readonly<Record<string, ContextQuestion>>;
    /** TEXT resource content by id. Unknown texts skip the empty check. */
    texts?: Readonly<Record<string, string>>;
    /** Image blocks that only exist locally, by resource id. */
    pendingMedia?: ReadonlyMap<string, PendingMediaState>;
    /** TEXT resources not yet saved to the server, including chat-context-only texts. */
    pendingTexts?: ReadonlySet<string>;
};

export type ContextQuestion = {
    type: QuestionType;
    content: string;
    /** CHOICE option contents. */
    options?: string[];
};

export type PendingMediaState =
    | "missing"
    | "uploading"
    | "failed"
    | "unsupported";

/** Figma 06 Validation & Save States: 尚未選擇圖片／圖片上傳中／上傳失敗／檔案不符. */
export const PENDING_MEDIA_MESSAGES: Record<PendingMediaState, string> = {
    missing: "尚未選擇圖片",
    uploading: "圖片上傳中",
    failed: "圖片上傳失敗，請重試或更換",
    unsupported: "圖片檔案不符",
};

export const LIMITS = {
    code: 100,
    title: 200,
    description: 4000,
    pages: 500,
    pageTitle: 200,
    blocksPerPage: 1000,
    nodesPerPage: 1000,
    readingChildren: 999,
    /** Product rule for now, not in the API contract. */
    readingSimulations: 1,
    label: 200,
    alt: 500,
    caption: 2000,
    previewLabel: 200,
    greeting: 2000,
    suggestions: 3,
    suggestion: 200,
    chatName: 80,
    ratioMin: 25,
    ratioMax: 40,
    contextTextIds: 100,
    textChoiceOptionsMin: 2,
    textChoiceOptionsMax: 10,
    textChoiceOption: 100,
    tableReferences: 12,
    rowQuestions: 3,
} as const;

/** String length in Unicode code points, as the contract counts it. */
export function codePointLength(value: string): number {
    return [...value].length;
}

const NODE_BLOCK_TYPE = {
    text: "TEXT",
    image: "MEDIA",
    question: "QUESTION",
} as const;

const TOP_LEVEL_RANK: Record<PageNode["kind"], number> = {
    "reading-group": 0,
    "answer-reference": 1,
    question: 2,
};

type Report = (
    path: string,
    code: ValidationCode,
    message: string,
    severity?: ValidationSeverity
) => void;

function checkText(
    report: Report,
    path: string,
    value: string,
    max: number,
    label: string,
    {
        required = false,
        trim = false,
        emptyMessage = `${label}是空的`,
    }: { required?: boolean; trim?: boolean; emptyMessage?: string } = {}
) {
    const text = trim ? value.trim() : value;
    if (required && text.trim() === "") {
        report(path, "REQUIRED", emptyMessage);
        return;
    }
    if (codePointLength(text) > max)
        report(path, "TOO_LONG", `${label}最多 ${max} 個字`);
}

function checkChatOverride(
    report: Report,
    path: string,
    override: ChatOverride
) {
    checkText(
        report,
        `${path}/greeting`,
        override.greeting,
        LIMITS.greeting,
        "聊天開場白"
    );
    if (override.suggestions.length > LIMITS.suggestions)
        report(
            `${path}/suggestions`,
            "TOO_MANY",
            `建議問題最多 ${LIMITS.suggestions} 個`
        );
    const seen = new Set<string>();
    override.suggestions.forEach((suggestion, index) => {
        const itemPath = `${path}/suggestions/${index}`;
        const trimmed = suggestion.trim();
        checkText(report, itemPath, suggestion, LIMITS.suggestion, "建議問題", {
            required: true,
            trim: true,
        });
        if (trimmed !== "" && seen.has(trimmed))
            report(itemPath, "DUPLICATE_VALUE", "建議問題不能重複");
        seen.add(trimmed);
    });
}

function checkPage(
    report: Report,
    doc: DocumentInput,
    pageIndex: number,
    context: ValidationContext,
    seenIds: Map<string, string>
) {
    const page = doc.pages[pageIndex];
    const pagePath = `/pages/${pageIndex}`;
    const presentationPath = `${pagePath}/presentation`;
    const nodesPath = `${presentationPath}/nodes`;
    const { presentation } = page;

    const claimId = (id: string, path: string) => {
        if (seenIds.has(id))
            report(path, "DUPLICATE_ID", "ID 重複，請重新建立這個項目");
        else seenIds.set(id, path);
    };

    checkText(
        report,
        `${pagePath}/title`,
        page.title,
        LIMITS.pageTitle,
        "頁面標題",
        {
            required: true,
        }
    );

    // Blocks
    if (page.blocks.length > LIMITS.blocksPerPage)
        report(
            `${pagePath}/blocks`,
            "TOO_MANY",
            `每頁最多 ${LIMITS.blocksPerPage} 個內容區塊`
        );
    const blocksById = new Map<string, { block: BlockInput; index: number }>();
    page.blocks.forEach((block, index) => {
        const blockPath = `${pagePath}/blocks/${index}`;
        claimId(block.id, `${blockPath}/id`);
        blocksById.set(block.id, { block, index });
        const pending =
            block.type === "MEDIA"
                ? context.pendingMedia?.get(block.resourceId)
                : undefined;
        if (pending)
            report(
                blockPath,
                "RESOURCE_PENDING",
                PENDING_MEDIA_MESSAGES[pending],
                "incomplete"
            );
        else if (
            block.type === "TEXT" &&
            context.pendingTexts?.has(block.resourceId)
        )
            report(
                blockPath,
                "RESOURCE_PENDING",
                "文字尚未儲存到伺服器",
                "incomplete"
            );
    });

    // Presentation fields
    if (presentation.previewLabel !== undefined)
        checkText(
            report,
            `${presentationPath}/previewLabel`,
            presentation.previewLabel,
            LIMITS.previewLabel,
            "預覽標籤"
        );
    if (presentation.chatOverride)
        checkChatOverride(
            report,
            `${presentationPath}/chatOverride`,
            presentation.chatOverride
        );
    // Context-only texts have no block, so check them separately.
    presentation.contextTextIds.forEach((id, index) => {
        if (context.pendingTexts?.has(id))
            report(
                `${presentationPath}/contextTextIds/${index}`,
                "RESOURCE_PENDING",
                "聊天參考文字尚未儲存到伺服器",
                "incomplete"
            );
    });
    if (presentation.contextTextIds.length > LIMITS.contextTextIds)
        report(
            `${presentationPath}/contextTextIds`,
            "TOO_MANY",
            `聊天參考文字最多 ${LIMITS.contextTextIds} 筆`
        );
    if (
        new Set(presentation.contextTextIds).size !==
        presentation.contextTextIds.length
    )
        report(
            `${presentationPath}/contextTextIds`,
            "DUPLICATE_VALUE",
            "聊天參考文字不能重複"
        );

    // Nodes
    const { nodes } = presentation;
    const nodeCount = nodes.reduce(
        (sum, node) =>
            sum +
            1 +
            (node.kind === "reading-group" ? node.children.length : 0),
        0
    );
    if (nodeCount > LIMITS.nodesPerPage)
        report(
            nodesPath,
            "TOO_MANY",
            `每頁最多 ${LIMITS.nodesPerPage} 個元件（含圖文卡內的項目）`
        );

    const blockUses = new Map<string, number>();
    const checkBlockNode = (
        node: ReadingChildNode | QuestionNode,
        path: string
    ) => {
        if (node.kind === "simulation") return;
        const entry = blocksById.get(node.blockId);
        if (!entry) {
            report(path, "NODE_BLOCK_MISSING", "這個元件找不到對應的內容區塊");
            return;
        }
        if (entry.block.type !== NODE_BLOCK_TYPE[node.kind])
            report(
                path,
                "NODE_BLOCK_TYPE_MISMATCH",
                "元件類型和內容區塊類型不一致"
            );
        blockUses.set(node.blockId, (blockUses.get(node.blockId) ?? 0) + 1);
    };

    let readingGroups = 0;
    let answerReferences = 0;
    let highestRank = -1;
    const questionNodeBlockIds: string[] = [];

    nodes.forEach((node, index) => {
        const nodePath = `${nodesPath}/${index}`;
        claimId(node.id, `${nodePath}/id`);

        const rank = TOP_LEVEL_RANK[node.kind];
        if (rank < highestRank)
            report(
                nodePath,
                "TEMPLATE_ORDER",
                "頁面順序必須是：圖文卡、先前回答、題目"
            );
        highestRank = Math.max(highestRank, rank);

        switch (node.kind) {
            case "reading-group": {
                readingGroups += 1;
                if (readingGroups > 1)
                    report(nodePath, "TOO_MANY", "每頁只能有一張圖文卡");
                if (node.children.length > LIMITS.readingChildren)
                    report(
                        `${nodePath}/children`,
                        "TOO_MANY",
                        `圖文卡最多 ${LIMITS.readingChildren} 個項目`
                    );
                if (!node.children.some((child) => child.kind === "text"))
                    report(
                        nodePath,
                        "READING_GROUP_NO_TEXT",
                        "圖文卡至少要有一段文字"
                    );
                let simulations = 0;
                node.children.forEach((child, childIndex) => {
                    const childPath = `${nodePath}/children/${childIndex}`;
                    claimId(child.id, `${childPath}/id`);
                    if (!(child.kind in { text: 1, image: 1, simulation: 1 })) {
                        report(
                            childPath,
                            "TEMPLATE_ORDER",
                            "圖文卡內只能放文字、圖片或模擬"
                        );
                        return;
                    }
                    checkBlockNode(child, childPath);
                    if (child.kind === "text") {
                        const resourceId = blocksById.get(child.blockId)?.block
                            .resourceId;
                        const content =
                            resourceId !== undefined
                                ? context.texts?.[resourceId]
                                : undefined;
                        if (content !== undefined && content.trim() === "")
                            report(childPath, "TEXT_EMPTY", "文字內容是空的");
                    }
                    if (child.kind === "image") {
                        checkText(
                            report,
                            `${childPath}/alt`,
                            child.alt,
                            LIMITS.alt,
                            "圖片替代文字"
                        );
                        checkText(
                            report,
                            `${childPath}/caption`,
                            child.caption,
                            LIMITS.caption,
                            "圖說"
                        );
                        // TODO(sciedu-api#30): check `llmDescription` instead.
                        // Converted courses describe figures in the context.
                        if (
                            presentation.chatEnabled &&
                            presentation.contextTextIds.length === 0 &&
                            child.alt.trim() === ""
                        )
                            report(
                                `${childPath}/alt`,
                                "PUBLISH_IMAGE_DESCRIPTION_REQUIRED",
                                "這頁開啟了聊天，圖片需要填寫「這張圖在呈現什麼？」",
                                "publish"
                            );
                    }
                    if (child.kind === "simulation") {
                        simulations += 1;
                        if (simulations > LIMITS.readingSimulations)
                            report(
                                childPath,
                                "TOO_MANY",
                                `一張圖文卡最多 ${LIMITS.readingSimulations} 個模擬`
                            );
                        if (presentation.preview)
                            report(
                                childPath,
                                "PREVIEW_HAS_SIMULATION",
                                "預覽頁不能放模擬"
                            );
                    }
                });
                break;
            }
            case "answer-reference": {
                answerReferences += 1;
                if (answerReferences > 1)
                    report(nodePath, "TOO_MANY", "每頁只能有一個先前回答");
                checkText(
                    report,
                    `${nodePath}/title`,
                    node.title,
                    LIMITS.label,
                    "先前回答的標題",
                    { required: true }
                );
                const max =
                    node.display === "single" ? 1 : LIMITS.tableReferences;
                if (node.references.length < 1)
                    report(
                        `${nodePath}/references`,
                        "TOO_FEW",
                        "還沒有選擇題目"
                    );
                if (node.references.length > max)
                    report(
                        `${nodePath}/references`,
                        "TOO_MANY",
                        node.display === "single"
                            ? "單段只能引用 1 題"
                            : `表格最多引用 ${LIMITS.tableReferences} 題`
                    );
                node.references.forEach((reference, refIndex) => {
                    const refPath = `${nodePath}/references/${refIndex}`;
                    const row = refIndex + 1;
                    checkText(
                        report,
                        `${refPath}/label`,
                        reference.label,
                        LIMITS.label,
                        `第 ${row} 列的標籤`,
                        {
                            required: true,
                            emptyMessage: `第 ${row} 列缺少標籤`,
                        }
                    );
                    const targetIndex = doc.pages.findIndex(
                        (candidate) => candidate.id === reference.pageId
                    );
                    if (targetIndex < 0) {
                        report(
                            refPath,
                            "REFERENCE_NOT_QUESTION",
                            `第 ${row} 列引用的題目已被刪除`
                        );
                        return;
                    }
                    if (targetIndex >= pageIndex) {
                        report(
                            refPath,
                            "REFERENCE_PAGE_NOT_PRECEDING",
                            `第 ${row} 列引用了第 ${targetIndex + 1} 頁，只能引用這頁之前的頁面`
                        );
                        return;
                    }
                    const target = doc.pages[targetIndex].blocks.find(
                        (block) => block.id === reference.questionBlockId
                    );
                    if (target?.type !== "QUESTION")
                        report(
                            refPath,
                            "REFERENCE_NOT_QUESTION",
                            `第 ${row} 列引用的題目已被刪除`
                        );
                });
                break;
            }
            case "question": {
                checkBlockNode(node, nodePath);
                questionNodeBlockIds.push(node.blockId);
                const number = questionNodeBlockIds.length;
                checkText(
                    report,
                    `${nodePath}/label`,
                    node.label,
                    LIMITS.label,
                    `題目 ${number} 的標籤`
                );
                checkQuestionInput(
                    report,
                    nodePath,
                    node,
                    number,
                    blocksById,
                    context
                );
                break;
            }
        }
    });

    if (nodes.length === 0) {
        report(nodesPath, "PUBLISH_EMPTY_PAGE", "這頁還沒有內容", "publish");
    } else if (READING_GROUP_REQUIRED && readingGroups === 0) {
        report(
            nodesPath,
            "TEMPLATE_READING_GROUP_MISSING",
            "每頁第一個元件必須是圖文卡"
        );
    }

    if (
        presentation.layout.questions === "row" &&
        questionNodeBlockIds.length > LIMITS.rowQuestions
    )
        report(
            `${presentationPath}/layout/questions`,
            "TEMPLATE_ROW_TOO_MANY_QUESTIONS",
            `橫向排列最多 ${LIMITS.rowQuestions} 題`
        );

    // Every resource block has exactly one node on this page.
    page.blocks.forEach((block, index) => {
        const uses = blockUses.get(block.id) ?? 0;
        if (uses === 0)
            report(
                `${pagePath}/blocks/${index}`,
                "BLOCK_NODE_MISSING",
                "這個內容區塊沒有顯示在頁面上"
            );
        else if (uses > 1)
            report(
                `${pagePath}/blocks/${index}`,
                "BLOCK_NODE_DUPLICATE",
                "同一個內容區塊被放了不只一次"
            );
    });

    // QUESTION block order matches question node order.
    const questionBlockIds = page.blocks
        .filter((block) => block.type === "QUESTION")
        .map((block) => block.id);
    const knownQuestionNodes = questionNodeBlockIds.filter((id) =>
        questionBlockIds.includes(id)
    );
    if (
        knownQuestionNodes.length === questionBlockIds.length &&
        knownQuestionNodes.some((id, index) => id !== questionBlockIds[index])
    )
        report(
            `${pagePath}/blocks`,
            "QUESTION_ORDER_MISMATCH",
            "題目順序和內容區塊順序不一致"
        );
}

function checkOptions(
    report: Report,
    path: string,
    options: string[],
    number: number,
    maxLength?: number
) {
    if (options.length < LIMITS.textChoiceOptionsMin)
        report(
            path,
            "TOO_FEW",
            `題目 ${number} 至少要有 ${LIMITS.textChoiceOptionsMin} 個選項`
        );
    if (options.length > LIMITS.textChoiceOptionsMax)
        report(
            path,
            "TOO_MANY",
            `題目 ${number} 最多 ${LIMITS.textChoiceOptionsMax} 個選項`
        );
    const seen = new Set<string>();
    options.forEach((option, index) => {
        const optionPath = `${path}/${index}`;
        const trimmed = option.trim();
        if (trimmed === "")
            report(optionPath, "REQUIRED", `題目 ${number} 有空白的選項`);
        else if (seen.has(trimmed))
            report(
                optionPath,
                "DUPLICATE_VALUE",
                `題目 ${number} 有重複的選項`
            );
        else if (maxLength && codePointLength(option) > maxLength)
            report(
                optionPath,
                "TOO_LONG",
                `題目 ${number} 的選項最多 ${maxLength} 個字`
            );
        seen.add(trimmed);
    });
}

function checkQuestionInput(
    report: Report,
    nodePath: string,
    node: QuestionNode,
    number: number,
    blocksById: Map<string, { block: BlockInput }>,
    context: ValidationContext
) {
    const inputPath = `${nodePath}/input`;
    const block = blocksById.get(node.blockId)?.block;
    const question = block ? context.questions?.[block.resourceId] : undefined;
    if (question) {
        if (question.content.trim() === "")
            report(
                nodePath,
                "QUESTION_STEM_EMPTY",
                `題目 ${number} 的題幹是空的`
            );
        const expected = node.input.kind === "choice" ? "CHOICE" : "TEXT";
        if (question.type !== expected)
            report(
                inputPath,
                "INPUT_TYPE_MISMATCH",
                node.input.kind === "choice"
                    ? `題目 ${number} 是問答題，不能用選項作答`
                    : `題目 ${number} 是選擇題，只能用選項作答`
            );
        else if (question.type === "CHOICE")
            checkOptions(
                report,
                `${nodePath}/options`,
                question.options ?? [],
                number
            );
    }
    if (node.input.kind === "text-choice")
        checkOptions(
            report,
            `${inputPath}/options`,
            node.input.options,
            number,
            LIMITS.textChoiceOption
        );
}

/**
 * Check a document before saving or publishing.
 *
 * "save" returns error and incomplete issues. "publish" also returns the
 * issues that only block publishing.
 */
export function validateDocument(
    doc: DocumentInput,
    mode: ValidationMode,
    context: ValidationContext = {}
): ValidationIssue[] {
    const issues: ValidationIssue[] = [];
    const report: Report = (path, code, message, severity = "error") => {
        issues.push({ path, code, severity, message });
    };

    checkText(report, "/code", doc.code, LIMITS.code, "教材代碼", {
        required: true,
    });
    checkText(report, "/title", doc.title, LIMITS.title, "教材名稱", {
        required: true,
    });
    if (doc.description !== undefined)
        checkText(
            report,
            "/description",
            doc.description,
            LIMITS.description,
            "教材說明"
        );

    const appearance = doc.presentation.chatAppearance;
    if (appearance) {
        const path = "/presentation/chatAppearance";
        checkChatOverride(report, path, appearance);
        checkText(
            report,
            `${path}/name`,
            appearance.name,
            LIMITS.chatName,
            "聊天助手名稱",
            {
                required: true,
            }
        );
        if (
            !Number.isInteger(appearance.ratioPercent) ||
            appearance.ratioPercent < LIMITS.ratioMin ||
            appearance.ratioPercent > LIMITS.ratioMax
        )
            report(
                `${path}/ratioPercent`,
                "OUT_OF_RANGE",
                `聊天區寬度必須介於 ${LIMITS.ratioMin}% 到 ${LIMITS.ratioMax}%`
            );
    }

    if (doc.pages.length > LIMITS.pages)
        report("/pages", "TOO_MANY", `教材最多 ${LIMITS.pages} 頁`);

    const seenIds = new Map<string, string>();
    doc.pages.forEach((page: PageInput, index) => {
        if (seenIds.has(page.id))
            report(
                `/pages/${index}/id`,
                "DUPLICATE_ID",
                "頁面 ID 重複，請重新建立這一頁"
            );
        else seenIds.set(page.id, `/pages/${index}/id`);
        checkPage(report, doc, index, context, seenIds);
    });

    if (doc.pages.length === 0)
        report("/pages", "PUBLISH_NO_PAGES", "發布前至少要有一頁", "publish");

    const presetId =
        doc.presetId !== undefined ? doc.presetId : context.presetId;
    const firstChatPage = doc.pages.findIndex(
        (page) => page.presentation.chatEnabled
    );
    if (firstChatPage >= 0 && !presetId)
        report(
            `/pages/${firstChatPage}/presentation/chatEnabled`,
            "PUBLISH_PRESET_REQUIRED",
            "有頁面開啟聊天，發布前請先選擇 AI 設定（preset）",
            "publish"
        );

    return mode === "publish"
        ? issues
        : issues.filter((issue) => issue.severity !== "publish");
}

/** Build the context for an editor snapshot plus its pending local uploads. */
export function validationContextFor(
    editor: EditorDocument,
    pendingMedia?: ReadonlyMap<string, PendingMediaState>
): ValidationContext {
    return {
        presetId: editor.preset.presetId,
        questions: Object.fromEntries(
            editor.resources.questions.map((question) => [
                question.id,
                {
                    type: question.type,
                    content: question.content,
                    options: question.options?.map((option) => option.content),
                },
            ])
        ),
        texts: Object.fromEntries(
            editor.resources.texts.map((text) => [text.id, text.content])
        ),
        pendingMedia,
    };
}

export type IssueLocation = {
    pageIndex?: number;
    /** Top-level node index on the page. */
    nodeIndex?: number;
    /** Child index inside a reading-group. */
    childIndex?: number;
    /** Block index on the page. */
    blockIndex?: number;
};

function decodePointerSegment(segment: string): string {
    return segment.replace(/~1/g, "/").replace(/~0/g, "~");
}

/** Map an issue path back to the page, node and block it points at. */
export function locateIssue(path: string): IssueLocation {
    const segments = path.split("/").slice(1).map(decodePointerSegment);
    const location: IssueLocation = {};
    const indexAfter = (key: string, from = 0) => {
        const at = segments.indexOf(key, from);
        if (at < 0) return undefined;
        const value = Number(segments[at + 1]);
        return Number.isInteger(value) ? { value, at } : undefined;
    };

    const page = indexAfter("pages");
    if (!page) return location;
    location.pageIndex = page.value;

    const block = indexAfter("blocks", page.at);
    if (block) location.blockIndex = block.value;

    const node = indexAfter("nodes", page.at);
    if (node) {
        location.nodeIndex = node.value;
        const child = indexAfter("children", node.at);
        if (child) location.childIndex = child.value;
    }
    return location;
}
