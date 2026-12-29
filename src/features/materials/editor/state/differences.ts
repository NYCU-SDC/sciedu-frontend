import { toDocumentInput } from "../../document";
import type { EditorDocument, PageInput, PresetId } from "../../types";
import { withServerIds } from "../services/localDraft";
import type { EditorState } from "./editorState";
import {
    answerReference,
    layoutLabel,
    questionNodes,
    readingGroup,
    resourceIdOf,
    SIMULATION_LABELS,
} from "./selectors";

/** One changed part; an empty side means the part does not exist there. */
export type PartDifference = { label: string; mine: string; theirs: string };

export type PageDifference = {
    pageId: string;
    title: string;
    kind: "mine" | "theirs" | "changed" | "moved";
    parts: PartDifference[];
};

export type DocumentDifference = {
    course: PartDifference[];
    pages: PageDifference[];
};

type Source = Pick<EditorState, "document" | "texts" | "questions">;
/** `compare` also covers what cannot be shown as text, like which image it is. */
type Part = { show: string; compare: string };

function pageParts(source: Source, page: PageInput): Map<string, Part> {
    const parts = new Map<string, Part>();
    const add = (label: string, show: string, compare: unknown = show) =>
        parts.set(label, { show, compare: JSON.stringify(compare) });
    const { nodes, layout, ...settings } = page.presentation;

    add("標題", page.title);
    add("版面", layoutLabel(layout));
    add(
        "其他頁面設定",
        settings.chatEnabled ? "開啟聊天" : "關閉聊天",
        Object.entries(settings).sort(([a], [b]) => a.localeCompare(b))
    );
    const group = readingGroup(page);
    if (group) {
        const children = group.children.map((child): Part => {
            if (child.kind === "simulation") {
                const show = SIMULATION_LABELS[child.simulationId];
                return { show, compare: show };
            }
            const id = resourceIdOf(page, child.blockId) ?? "";
            if (child.kind === "text") {
                const show = source.texts[id] ?? "";
                return { show, compare: show };
            }
            const show = `[圖片] ${child.alt || child.caption || "沒有說明"}`;
            return { show, compare: `${id} ${child.alt} ${child.caption}` };
        });
        add(
            "圖文卡",
            children.map(({ show }) => show).join("\n\n"),
            children.map(({ compare }) => compare)
        );
    }
    const reference = answerReference(page);
    if (reference)
        add(
            "先前回答",
            [
                reference.title,
                ...reference.references.map(({ label }) => label),
            ].join("\n"),
            [
                reference.title,
                reference.display,
                reference.references.map((row) => [
                    row.pageId,
                    row.questionBlockId,
                    row.label,
                ]),
            ]
        );
    questionNodes(page).forEach((node, index) => {
        const block = page.blocks.find(({ id }) => id === node.blockId);
        const question = source.questions[block?.resourceId ?? ""];
        const options =
            node.input.kind === "text-choice"
                ? node.input.options
                : (question?.options ?? []).map(({ content }) => content);
        add(
            `題目 ${index + 1}`,
            [
                node.label,
                question?.content,
                ...options.map((option) => `・${option}`),
                block?.required ? "必填" : "選填",
            ]
                .filter(Boolean)
                .join("\n")
        );
    });
    return parts;
}

function compareParts(
    mine: Map<string, Part>,
    theirs: Map<string, Part>
): PartDifference[] {
    return [...new Set([...mine.keys(), ...theirs.keys()])].flatMap((label) => {
        const left = mine.get(label);
        const right = theirs.get(label);
        if (left?.compare === right?.compare) return [];
        const hidden = left?.show === right?.show ? "（設定不同）" : "";
        return [
            {
                label,
                mine: (left?.show ?? "") + hidden,
                theirs: (right?.show ?? "") + hidden,
            },
        ];
    });
}

function courseParts(
    { document }: Source,
    presetId: PresetId | null
): Map<string, Part> {
    const part = (show: string) => ({ show, compare: show });
    return new Map([
        ["教材代碼", part(document.code)],
        ["教材名稱", part(document.title)],
        ["教材說明", part(document.description ?? "")],
        ["AI 設定", part(presetId ?? "")],
    ]);
}

/** What the author would lose or keep when choosing one of two versions. */
export function compareDocuments(
    state: Source & Pick<EditorState, "serverIds">,
    latest: EditorDocument
): DocumentDifference {
    // Resources created during this session are known by both of their IDs.
    const byServerId = <T>(values: Readonly<Record<string, T>>) =>
        Object.fromEntries(
            Object.entries(values).map(([id, value]) => [
                state.serverIds[id] ?? id,
                value,
            ])
        );
    const mine: Source = {
        document: withServerIds(state.document, state.serverIds),
        texts: byServerId(state.texts),
        questions: byServerId(state.questions),
    };
    const theirs: Source = {
        document: toDocumentInput(latest),
        texts: Object.fromEntries(
            latest.resources.texts.map(({ id, content }) => [id, content])
        ),
        questions: Object.fromEntries(
            latest.resources.questions.map((question) => [
                question.id,
                question,
            ])
        ),
    };

    const myPages = mine.document.pages;
    const theirPages = theirs.document.pages;
    const shared = (pages: PageInput[], others: PageInput[]) =>
        pages
            .filter(({ id }) => others.some((page) => page.id === id))
            .map(({ id }) => id);
    const myOrder = shared(myPages, theirPages);
    const theirOrder = shared(theirPages, myPages);

    return {
        course: compareParts(
            // Without a choice of its own, a save keeps the server's preset.
            courseParts(
                mine,
                state.document.presetId !== undefined
                    ? state.document.presetId
                    : latest.preset.presetId
            ),
            courseParts(theirs, latest.preset.presetId)
        ),
        pages: [
            ...myPages.flatMap((page): PageDifference[] => {
                const at = { pageId: page.id, title: page.title };
                const other = theirPages.find(({ id }) => id === page.id);
                if (!other) return [{ ...at, kind: "mine", parts: [] }];
                const parts = compareParts(
                    pageParts(mine, page),
                    pageParts(theirs, other)
                );
                if (parts.length > 0)
                    return [{ ...at, kind: "changed", parts }];
                return myOrder.indexOf(page.id) === theirOrder.indexOf(page.id)
                    ? []
                    : [{ ...at, kind: "moved", parts }];
            }),
            ...theirPages
                .filter(({ id }) => !myPages.some((page) => page.id === id))
                .map(
                    (page): PageDifference => ({
                        pageId: page.id,
                        title: page.title,
                        kind: "theirs",
                        parts: [],
                    })
                ),
        ],
    };
}
