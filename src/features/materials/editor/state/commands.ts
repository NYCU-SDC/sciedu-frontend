import type {
    AnswerReference,
    AnswerReferenceNode,
    BlockInput,
    DocumentInput,
    PageInput,
    PageLayout,
    PageNode,
    PagePresentation,
    PresetId,
    QuestionInput,
    QuestionNode,
    ReadingChildNode,
    ReadingGroupNode,
    SimulationId,
} from "../../types";
import { LIMITS } from "../../validation";
import {
    pageSelection,
    type Change,
    type EditorMedia,
    type EditorState,
    type Selection,
} from "./editorState";
import {
    answerReference,
    currentPreset,
    excerpt,
    findNode,
    findPage,
    layoutLabel,
    questionNodes,
    questionOf,
    readingGroup,
    resourceIdOf,
} from "./selectors";

/*
 * Editing commands. Each takes the current state and returns what changes, or
 * null when the edit does not apply. They never mutate their input.
 */

const newId = () => crypto.randomUUID();

function replacePage(
    document: DocumentInput,
    pageId: string,
    update: (page: PageInput) => PageInput
): DocumentInput {
    return {
        ...document,
        pages: document.pages.map((page) =>
            page.id === pageId ? update(page) : page
        ),
    };
}

/**
 * Set a page's nodes and derive its blocks from them: blocks follow node order
 * and blocks no node uses are dropped.
 */
function withNodes(
    page: PageInput,
    nodes: PageNode[],
    addedBlocks: BlockInput[] = []
): PageInput {
    const known = new Map(
        [...page.blocks, ...addedBlocks].map((block) => [block.id, block])
    );
    const blocks: BlockInput[] = [];
    const keep = (blockId: string) => {
        const block = known.get(blockId);
        if (block) blocks.push(block);
    };
    for (const node of nodes) {
        if (node.kind === "question") keep(node.blockId);
        if (node.kind === "reading-group")
            for (const child of node.children)
                if (child.kind !== "simulation") keep(child.blockId);
    }
    return {
        ...page,
        blocks,
        presentation: { ...page.presentation, nodes },
    };
}

function replaceNode<K extends PageNode["kind"]>(
    state: EditorState,
    pageId: string,
    nodeId: string,
    kind: K,
    update: (node: Extract<PageNode, { kind: K }>) => PageNode
): DocumentInput | null {
    const node = findNode(findPage(state.document, pageId), nodeId);
    if (node?.kind !== kind) return null;
    return replacePage(state.document, pageId, (page) => ({
        ...page,
        presentation: {
            ...page.presentation,
            nodes: page.presentation.nodes.map((candidate) =>
                candidate.id === nodeId
                    ? update(candidate as Extract<PageNode, { kind: K }>)
                    : candidate
            ),
        },
    }));
}

function removeReferences(
    document: DocumentInput,
    matches: (reference: AnswerReference) => boolean
): DocumentInput {
    return {
        ...document,
        pages: document.pages.map((page) =>
            answerReference(page)?.references.some(matches)
                ? {
                      ...page,
                      presentation: {
                          ...page.presentation,
                          nodes: page.presentation.nodes.map((node) =>
                              node.kind === "answer-reference"
                                  ? withReferences(
                                        node,
                                        node.references.filter(
                                            (reference) => !matches(reference)
                                        )
                                    )
                                  : node
                          ),
                      },
                  }
                : page
        ),
    };
}

/**
 * While editing, a "single" reference may briefly hold no row. Validation
 * reports it and blocks saving, so the contract's tuple is only bent here.
 */
function withReferences(
    node: AnswerReferenceNode,
    references: AnswerReference[]
): AnswerReferenceNode {
    return { ...node, references } as AnswerReferenceNode;
}

function moved<T>(items: readonly T[], from: number, to: number): T[] {
    const result = [...items];
    const [item] = result.splice(from, 1);
    result.splice(to, 0, item);
    return result;
}

const canMove = (length: number, from: number, to: number) =>
    from >= 0 && to >= 0 && to < length && from !== to;

// ---------------------------------------------------------------------------
// Course
// ---------------------------------------------------------------------------

export function updateCourseInfo(
    state: EditorState,
    info: Pick<DocumentInput, "code" | "title" | "description"> &
        Pick<DocumentInput["presentation"], "profile">
): Change {
    const { profile, description, ...rest } = info;
    const { description: __previous, ...document } = state.document;
    return {
        document: {
            ...document,
            ...rest,
            // Keep an existing description clearable; do not add an empty one.
            ...(description || state.document.description !== undefined
                ? { description: description ?? "" }
                : {}),
            presentation: { ...document.presentation, profile },
        },
    };
}

/** One preset serves every chat page of the course. */
export function setPreset(
    state: EditorState,
    presetId: PresetId | null
): Change | null {
    if (presetId === currentPreset(state)) return null;
    return { document: { ...state.document, presetId } };
}

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

export function addPage(state: EditorState): Change {
    const page: PageInput = {
        id: newId(),
        title: "新頁面",
        blocks: [],
        presentation: {
            version: 2,
            stage: null,
            mentalSet: null,
            notice: null,
            chatEnabled: false,
            chatOverride: null,
            contextTextIds: [],
            layout: { reading: "stacked", questions: "column" },
            nodes: [],
        },
    };
    const pages = [...state.document.pages];
    const selected = pages.findIndex(({ id }) => id === state.selection.pageId);
    pages.splice(selected < 0 ? pages.length : selected + 1, 0, page);
    return {
        document: { ...state.document, pages },
        selection: pageSelection(page.id),
        undoMessage: "已新增頁面",
    };
}

export function movePage(
    state: EditorState,
    pageId: string,
    to: number
): Change | null {
    const { pages } = state.document;
    const from = pages.findIndex((page) => page.id === pageId);
    if (!canMove(pages.length, from, to)) return null;

    const document = { ...state.document, pages: moved(pages, from, to) };
    const position = new Map(
        document.pages.map((page, index) => [page.id, index])
    );
    const broken = document.pages.filter((page, index) =>
        answerReference(page)?.references.some(
            (reference) => (position.get(reference.pageId) ?? -1) >= index
        )
    ).length;
    return {
        document,
        undoMessage: broken
            ? `已移動頁面；有 ${broken} 頁的先前回答引用了後面的頁面，請檢查`
            : `已將第 ${from + 1} 頁移到第 ${to + 1} 頁`,
    };
}

/** Delete a page and the rows on other pages that quote its questions. */
export function deletePage(state: EditorState, pageId: string): Change | null {
    const { pages } = state.document;
    const index = pages.findIndex((page) => page.id === pageId);
    if (index < 0 || pages.length === 1) return null;
    const document = removeReferences(
        { ...state.document, pages: pages.filter(({ id }) => id !== pageId) },
        (reference) => reference.pageId === pageId
    );
    return {
        document,
        selection:
            state.selection.pageId === pageId
                ? pageSelection(document.pages[Math.max(0, index - 1)].id)
                : state.selection,
        undoMessage: `已刪除第 ${index + 1} 頁`,
    };
}

export function setPageTitle(
    state: EditorState,
    pageId: string,
    title: string
): Change {
    return {
        document: replacePage(state.document, pageId, (page) => ({
            ...page,
            title,
        })),
    };
}

/** Advanced page settings. See `setChatEnabled` for the chat. */
export type PageSettings = Partial<
    Pick<
        PagePresentation,
        "stage" | "mentalSet" | "notice" | "preview" | "previewLabel"
    >
>;

export function updatePageSettings(
    state: EditorState,
    pageId: string,
    settings: PageSettings
): Change {
    return {
        document: replacePage(state.document, pageId, (page) => ({
            ...page,
            presentation: { ...page.presentation, ...settings },
        })),
    };
}

/** Turning the chat off keeps its other settings for when it is turned on again. */
export function setChatEnabled(
    state: EditorState,
    pageId: string,
    chatEnabled: boolean
): Change | null {
    const page = findPage(state.document, pageId);
    if (!page || page.presentation.chatEnabled === chatEnabled) return null;
    return {
        document: replacePage(state.document, pageId, (current) => ({
            ...current,
            presentation: { ...current.presentation, chatEnabled },
        })),
        undoMessage: chatEnabled ? "已開啟 LLM 聊天" : "已關閉聊天",
    };
}

export function setLayout(
    state: EditorState,
    pageId: string,
    patch: Partial<PageLayout>
): Change | null {
    const page = findPage(state.document, pageId);
    if (!page) return null;
    const layout = { ...page.presentation.layout, ...patch };
    if (
        layout.questions === "row" &&
        questionNodes(page).length > LIMITS.rowQuestions
    )
        return null;
    return {
        document: replacePage(state.document, pageId, (current) => ({
            ...current,
            presentation: { ...current.presentation, layout },
        })),
        undoMessage: `已改為${layoutLabel(layout)}`,
    };
}

// ---------------------------------------------------------------------------
// Top-level nodes
// ---------------------------------------------------------------------------

/** True when a page before this one has a question to quote. */
export function hasEarlierQuestions(
    document: DocumentInput,
    pageId: string
): boolean {
    const index = document.pages.findIndex((page) => page.id === pageId);
    return document.pages
        .slice(0, Math.max(0, index))
        .some((page) => questionNodes(page).length > 0);
}

type NewResource = Pick<Change, "texts" | "questions" | "media" | "localIds">;

function localText(
    state: EditorState,
    content: string
): { id: string; change: NewResource } {
    const id = newId();
    return {
        id,
        change: {
            texts: { ...state.texts, [id]: content },
            localIds: new Set([...state.localIds, id]),
        },
    };
}

export function addReadingGroup(
    state: EditorState,
    pageId: string
): Change | null {
    const page = findPage(state.document, pageId);
    if (!page || readingGroup(page)) return null;
    const text = localText(state, "");
    const blockId = newId();
    const child: ReadingChildNode = {
        kind: "text",
        id: newId(),
        blockId,
        format: "markdown",
    };
    const node: ReadingGroupNode = {
        kind: "reading-group",
        id: newId(),
        children: [child],
    };
    return {
        ...text.change,
        document: replacePage(state.document, pageId, (current) =>
            withNodes(
                current,
                [node, ...current.presentation.nodes],
                [
                    {
                        id: blockId,
                        resourceId: text.id,
                        type: "TEXT",
                        required: false,
                    },
                ]
            )
        ),
        selection: { pageId, nodeId: node.id, childId: child.id },
        undoMessage: "已新增圖文卡",
    };
}

export function addAnswerReference(
    state: EditorState,
    pageId: string
): Change | null {
    const page = findPage(state.document, pageId);
    if (
        !page ||
        answerReference(page) ||
        !hasEarlierQuestions(state.document, pageId)
    )
        return null;
    const node: AnswerReferenceNode = {
        kind: "answer-reference",
        id: newId(),
        title: "你先前的回答",
        display: "table",
        references: [],
    };
    return {
        document: replacePage(state.document, pageId, (current) => {
            const { nodes } = current.presentation;
            const at = nodes[0]?.kind === "reading-group" ? 1 : 0;
            return withNodes(current, [
                ...nodes.slice(0, at),
                node,
                ...nodes.slice(at),
            ]);
        }),
        selection: { pageId, nodeId: node.id, childId: null },
        undoMessage: "已新增先前回答",
    };
}

/**
 * Add a question at a position among the page's questions, by default the end.
 * A fourth question turns a row into a column.
 */
export function addQuestion(
    state: EditorState,
    pageId: string,
    at?: number
): Change | null {
    const page = findPage(state.document, pageId);
    if (!page) return null;
    const resourceId = newId();
    const blockId = newId();
    const node: QuestionNode = {
        kind: "question",
        id: newId(),
        blockId,
        label: "",
        input: { kind: "text" },
    };
    const count = questionNodes(page).length + 1;
    const toColumn =
        page.presentation.layout.questions === "row" &&
        count > LIMITS.rowQuestions;
    return {
        questions: {
            ...state.questions,
            [resourceId]: { type: "TEXT", content: "" },
        },
        localIds: new Set([...state.localIds, resourceId]),
        document: replacePage(state.document, pageId, (current) => {
            const questions: PageNode[] = questionNodes(current);
            questions.splice(at ?? questions.length, 0, node);
            const next = withNodes(
                current,
                [
                    ...current.presentation.nodes.filter(
                        ({ kind }) => kind !== "question"
                    ),
                    ...questions,
                ],
                [{ id: blockId, resourceId, type: "QUESTION", required: true }]
            );
            return toColumn
                ? {
                      ...next,
                      presentation: {
                          ...next.presentation,
                          layout: {
                              ...next.presentation.layout,
                              questions: "column",
                          },
                      },
                  }
                : next;
        }),
        selection: { pageId, nodeId: node.id, childId: null },
        undoMessage: toColumn
            ? `這頁已有 ${count} 題，已改為縱向排列`
            : "已新增題目",
    };
}

const DELETED: Record<PageNode["kind"], string> = {
    "reading-group": "已刪除圖文卡",
    "answer-reference": "已刪除先前回答",
    question: "已刪除題目",
};

/** Delete a node. Deleting a question also removes the rows that quote it. */
export function deleteNode(
    state: EditorState,
    pageId: string,
    nodeId: string
): Change | null {
    const page = findPage(state.document, pageId);
    const node = findNode(page, nodeId);
    if (!page || !node) return null;
    let document = replacePage(state.document, pageId, (current) =>
        withNodes(
            current,
            current.presentation.nodes.filter(({ id }) => id !== nodeId)
        )
    );
    if (node.kind === "question")
        document = removeReferences(
            document,
            (reference) =>
                reference.pageId === pageId &&
                reference.questionBlockId === node.blockId
        );
    return {
        document,
        selection: pageSelection(pageId),
        undoMessage: DELETED[node.kind],
    };
}

/** Move a question to a position among the page's questions. */
export function moveQuestion(
    state: EditorState,
    pageId: string,
    nodeId: string,
    to: number
): Change | null {
    const page = findPage(state.document, pageId);
    if (!page) return null;
    const questions = questionNodes(page);
    const from = questions.findIndex(({ id }) => id === nodeId);
    if (!canMove(questions.length, from, to)) return null;
    return {
        document: replacePage(state.document, pageId, (current) =>
            withNodes(current, [
                ...current.presentation.nodes.filter(
                    (node) => node.kind !== "question"
                ),
                ...moved(questions, from, to),
            ])
        ),
        undoMessage: "已調整題目順序",
    };
}

// ---------------------------------------------------------------------------
// Resources (copy-on-write)
// ---------------------------------------------------------------------------

/**
 * Decide which resource ID holds edited content. A resource made in this
 * session and not yet sent can be changed in place; anything else is replaced
 * by a new one so shared or already-created content is never altered.
 */
function writableResource(state: EditorState, resourceId: string) {
    const inPlace =
        state.localIds.has(resourceId) && !state.frozenIds.has(resourceId);
    const id = inPlace ? resourceId : newId();
    return {
        id,
        localIds: inPlace ? state.localIds : new Set([...state.localIds, id]),
    };
}

function replaceResource(
    document: DocumentInput,
    pageId: string,
    blockId: string,
    resourceId: string
): DocumentInput {
    // Always a new document object, so an in-place content edit still counts as a change.
    return replacePage(document, pageId, (page) => ({
        ...page,
        blocks: page.blocks.map((block) =>
            block.id === blockId ? { ...block, resourceId } : block
        ),
    }));
}

function findChild(state: EditorState, { pageId, nodeId, childId }: Selection) {
    const page = findPage(state.document, pageId);
    const node = findNode(page, nodeId);
    const child =
        node?.kind === "reading-group"
            ? node.children.find(({ id }) => id === childId)
            : undefined;
    return page && child ? { page, child } : undefined;
}

export function setText(
    state: EditorState,
    at: Selection,
    content: string
): Change | null {
    const found = findChild(state, at);
    if (found?.child.kind !== "text") return null;
    const { page, child } = found;
    const current = resourceIdOf(page, child.blockId);
    if (current === undefined || state.texts[current] === content) return null;
    const { id, localIds } = writableResource(state, current);
    return {
        texts: { ...state.texts, [id]: content },
        localIds,
        document: replaceResource(state.document, page.id, child.blockId, id),
    };
}

/**
 * Change a TEXT question's stem. CHOICE questions are refused: a new resource
 * would silently lose the stored correct answer and break grading.
 */
export function setQuestionContent(
    state: EditorState,
    pageId: string,
    nodeId: string,
    content: string
): Change | null {
    const page = findPage(state.document, pageId);
    const node = findNode(page, nodeId);
    if (!page || node?.kind !== "question") return null;
    const current = resourceIdOf(page, node.blockId);
    const question = questionOf(state, page, node.blockId);
    if (
        current === undefined ||
        question?.type === "CHOICE" ||
        question?.content === content
    )
        return null;
    const { id, localIds } = writableResource(state, current);
    return {
        questions: { ...state.questions, [id]: { type: "TEXT", content } },
        localIds,
        document: replaceResource(state.document, page.id, node.blockId, id),
    };
}

export function updateQuestion(
    state: EditorState,
    pageId: string,
    nodeId: string,
    patch: { label?: string; input?: QuestionInput }
): Change | null {
    const document = replaceNode(state, pageId, nodeId, "question", (node) => ({
        ...node,
        ...patch,
    }));
    return document && { document };
}

// ---------------------------------------------------------------------------
// Reading card children
// ---------------------------------------------------------------------------

function replaceChildren(
    state: EditorState,
    pageId: string,
    nodeId: string,
    update: (children: ReadingChildNode[]) => ReadingChildNode[],
    addedBlocks: BlockInput[] = []
): DocumentInput {
    return replacePage(state.document, pageId, (page) =>
        withNodes(
            page,
            page.presentation.nodes.map((node) =>
                node.id === nodeId && node.kind === "reading-group"
                    ? { ...node, children: update(node.children) }
                    : node
            ),
            addedBlocks
        )
    );
}

export function addChild(
    state: EditorState,
    pageId: string,
    nodeId: string,
    kind: ReadingChildNode["kind"]
): Change | null {
    const group = findNode(findPage(state.document, pageId), nodeId);
    if (group?.kind !== "reading-group") return null;
    if (
        kind === "simulation" &&
        group.children.filter((child) => child.kind === "simulation").length >=
            LIMITS.readingSimulations
    )
        return null;
    const id = newId();
    const blockId = newId();
    let child: ReadingChildNode;
    let resource: NewResource = {};
    const blocks: BlockInput[] = [];

    switch (kind) {
        case "simulation":
            child = { kind, id, simulationId: "ccm-heart-v1" };
            break;
        case "text": {
            child = { kind, id, blockId, format: "markdown" };
            const text = localText(state, "");
            resource = text.change;
            blocks.push({
                id: blockId,
                resourceId: text.id,
                type: "TEXT",
                required: false,
            });
            break;
        }
        case "image": {
            child = { kind, id, blockId, alt: "", caption: "" };
            const resourceId = newId();
            resource = {
                media: { ...state.media, [resourceId]: { status: "missing" } },
                localIds: new Set([...state.localIds, resourceId]),
            };
            blocks.push({
                id: blockId,
                resourceId,
                type: "MEDIA",
                required: false,
            });
            break;
        }
    }
    return {
        ...resource,
        document: replaceChildren(
            state,
            pageId,
            nodeId,
            (children) => [...children, child],
            blocks
        ),
        selection: { pageId, nodeId, childId: id },
        undoMessage: "已新增卡片內容",
    };
}

/** Remove a child. The last text stays: a reading card needs at least one. */
export function deleteChild(state: EditorState, at: Selection): Change | null {
    const found = findChild(state, at);
    const node = findNode(found?.page, at.nodeId);
    if (!found || node?.kind !== "reading-group") return null;
    if (
        found.child.kind === "text" &&
        node.children.filter(({ kind }) => kind === "text").length === 1
    )
        return null;
    return {
        document: replaceChildren(state, found.page.id, node.id, (children) =>
            children.filter(({ id }) => id !== at.childId)
        ),
        selection:
            state.selection.childId === at.childId
                ? { ...state.selection, childId: null }
                : state.selection,
        undoMessage: "已移除卡片內容",
    };
}

export function moveChild(
    state: EditorState,
    at: Selection,
    to: number
): Change | null {
    const found = findChild(state, at);
    const node = findNode(found?.page, at.nodeId);
    if (!found || node?.kind !== "reading-group") return null;
    const from = node.children.findIndex(({ id }) => id === at.childId);
    if (!canMove(node.children.length, from, to)) return null;
    return {
        document: replaceChildren(state, found.page.id, node.id, (children) =>
            moved(children, from, to)
        ),
        undoMessage: "已調整順序",
    };
}

export function updateChild(
    state: EditorState,
    at: Selection,
    patch: { alt?: string; caption?: string; simulationId?: SimulationId }
): Change | null {
    const found = findChild(state, at);
    if (!found || !at.nodeId) return null;
    return {
        document: replaceChildren(state, found.page.id, at.nodeId, (children) =>
            children.map((child) =>
                child.id === at.childId
                    ? ({ ...child, ...patch } as ReadingChildNode)
                    : child
            )
        ),
    };
}

/** Point an image at a newly chosen file. */
export function setImage(
    state: EditorState,
    at: Selection,
    resourceId: string,
    media: EditorMedia
): Change | null {
    const found = findChild(state, at);
    if (found?.child.kind !== "image") return null;
    return {
        media: { ...state.media, [resourceId]: media },
        localIds: new Set([...state.localIds, resourceId]),
        document: replaceResource(
            state.document,
            found.page.id,
            found.child.blockId,
            resourceId
        ),
    };
}

// ---------------------------------------------------------------------------
// Answer reference
// ---------------------------------------------------------------------------

export function setReferenceTitle(
    state: EditorState,
    pageId: string,
    nodeId: string,
    title: string
): Change | null {
    const document = replaceNode(
        state,
        pageId,
        nodeId,
        "answer-reference",
        (node) => ({ ...node, title })
    );
    return document && { document };
}

export function setReferenceDisplay(
    state: EditorState,
    pageId: string,
    nodeId: string,
    display: AnswerReferenceNode["display"]
): Change | null {
    const document = replaceNode(
        state,
        pageId,
        nodeId,
        "answer-reference",
        (node) => ({ ...node, display }) as AnswerReferenceNode
    );
    return document && { document };
}

/**
 * Use these questions, in course order. Rows already present keep their label;
 * new rows get one from the page number and stem.
 */
export function pickReferences(
    state: EditorState,
    pageId: string,
    nodeId: string,
    questionBlockIds: ReadonlySet<string>
): Change | null {
    const document = replaceNode(
        state,
        pageId,
        nodeId,
        "answer-reference",
        (node) =>
            withReferences(
                node,
                state.document.pages.flatMap((page, pageIndex) =>
                    questionNodes(page)
                        .filter(({ blockId }) => questionBlockIds.has(blockId))
                        .map(({ blockId }) => {
                            const existing = node.references.find(
                                (reference) =>
                                    reference.questionBlockId === blockId
                            );
                            const stem = excerpt(
                                questionOf(state, page, blockId)?.content ?? "",
                                12
                            );
                            return (
                                existing ?? {
                                    pageId: page.id,
                                    questionBlockId: blockId,
                                    label: `第 ${pageIndex + 1} 頁${stem ? `：${stem}` : ""}`,
                                }
                            );
                        })
                )
            )
    );
    return document && { document, undoMessage: "已更新引用的題目" };
}

function editReferences(
    state: EditorState,
    pageId: string,
    nodeId: string,
    update: (references: AnswerReference[]) => AnswerReference[]
): DocumentInput | null {
    return replaceNode(state, pageId, nodeId, "answer-reference", (node) =>
        withReferences(node, update(node.references))
    );
}

export function setReferenceLabel(
    state: EditorState,
    pageId: string,
    nodeId: string,
    index: number,
    label: string
): Change | null {
    const document = editReferences(state, pageId, nodeId, (references) =>
        references.map((reference, at) =>
            at === index ? { ...reference, label } : reference
        )
    );
    return document && { document };
}

export function moveReference(
    state: EditorState,
    pageId: string,
    nodeId: string,
    from: number,
    to: number
): Change | null {
    const node = findNode(findPage(state.document, pageId), nodeId);
    if (
        node?.kind !== "answer-reference" ||
        !canMove(node.references.length, from, to)
    )
        return null;
    const document = editReferences(state, pageId, nodeId, (references) =>
        moved(references, from, to)
    );
    return document && { document, undoMessage: "已調整順序" };
}

export function deleteReference(
    state: EditorState,
    pageId: string,
    nodeId: string,
    index: number
): Change | null {
    const document = editReferences(state, pageId, nodeId, (references) =>
        references.filter((__reference, at) => at !== index)
    );
    return document && { document, undoMessage: "已移除引用" };
}
