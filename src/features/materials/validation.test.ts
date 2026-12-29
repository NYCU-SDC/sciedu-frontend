import { describe, expect, it } from "vitest";
import { materialEditorExamples } from "./fixtures/materialEditor";
import { materialEditorResponse } from "./fixtures/materialEditorResponse";
import type { DocumentInput, PageInput } from "./types";
import {
    codePointLength,
    locateIssue,
    validateDocument,
    validationContextFor,
    type ValidationCode,
    type ValidationContext,
    type ValidationMode,
} from "./validation";

function page(index: number, overrides: Partial<PageInput> = {}): PageInput {
    const n = index * 100;
    return {
        id: `page-${index}`,
        title: `第 ${index + 1} 頁`,
        blocks: [
            {
                id: `b-${n}-text`,
                resourceId: `r-${n}-text`,
                type: "TEXT",
                required: false,
            },
            {
                id: `b-${n}-media`,
                resourceId: `r-${n}-media`,
                type: "MEDIA",
                required: false,
            },
            {
                id: `b-${n}-q1`,
                resourceId: `r-${n}-q1`,
                type: "QUESTION",
                required: true,
            },
            {
                id: `b-${n}-q2`,
                resourceId: `r-${n}-q2`,
                type: "QUESTION",
                required: true,
            },
        ],
        presentation: {
            version: 2,
            stage: null,
            mentalSet: null,
            notice: null,
            chatEnabled: false,
            chatOverride: null,
            contextTextIds: [],
            layout: { reading: "split", questions: "row" },
            nodes: [
                {
                    kind: "reading-group",
                    id: `n-${n}-group`,
                    children: [
                        {
                            kind: "text",
                            id: `n-${n}-text`,
                            blockId: `b-${n}-text`,
                            format: "markdown",
                        },
                        {
                            kind: "image",
                            id: `n-${n}-image`,
                            blockId: `b-${n}-media`,
                            alt: "圖",
                            caption: "說明",
                        },
                    ],
                },
                {
                    kind: "question",
                    id: `n-${n}-q1`,
                    blockId: `b-${n}-q1`,
                    label: "Q1",
                    input: { kind: "text" },
                },
                {
                    kind: "question",
                    id: `n-${n}-q2`,
                    blockId: `b-${n}-q2`,
                    label: "Q2",
                    input: { kind: "choice" },
                },
            ],
        },
        ...overrides,
    };
}

function baseDoc(): DocumentInput {
    return {
        schemaVersion: 2,
        code: "course",
        title: "教材",
        presentation: {
            version: 2,
            profile: "general",
            navigation: "stepper",
            chatAppearance: null,
        },
        pages: [page(0), page(1)],
    };
}

const context: ValidationContext = {
    presetId: "preset-a",
    questions: {
        "r-0-q1": { type: "TEXT", content: "觀察" },
        "r-0-q2": { type: "CHOICE", content: "選擇", options: ["是", "否"] },
        "r-100-q1": { type: "TEXT", content: "觀察" },
        "r-100-q2": { type: "CHOICE", content: "選擇", options: ["是", "否"] },
    },
    texts: { "r-0-text": "正文", "r-100-text": "正文" },
};

function issuesOf(
    mutate: (doc: DocumentInput) => void,
    mode: ValidationMode = "save",
    ctx: ValidationContext = context
) {
    const doc = baseDoc();
    mutate(doc);
    return validateDocument(doc, mode, ctx);
}

function codesOf(...args: Parameters<typeof issuesOf>): ValidationCode[] {
    return issuesOf(...args).map((issue) => issue.code);
}

const nodes = (doc: DocumentInput, pageIndex = 0) =>
    doc.pages[pageIndex].presentation.nodes;

describe("validateDocument examples", () => {
    it.each(Object.entries(materialEditorExamples))(
        "passes the %s example for save and publish",
        (name, example) => {
            expect(validateDocument(example.document, "save")).toEqual([]);
            const publish = validateDocument(example.document, "publish");
            if (name === "empty")
                expect(publish.map((issue) => issue.code)).toEqual([
                    "PUBLISH_NO_PAGES",
                ]);
            else expect(publish).toEqual([]);
        }
    );

    it("passes the base document", () => {
        expect(validateDocument(baseDoc(), "publish", context)).toEqual([]);
    });

    it("builds a context from the editor response", () => {
        const ctx = validationContextFor(
            materialEditorResponse,
            new Map([["x", "uploading"]])
        );
        expect(ctx.presetId).toBeNull();
        expect(ctx.questions).toEqual({
            "00000000-0000-4000-8000-000000000102": {
                type: "TEXT",
                content: "請描述觀察結果",
                options: undefined,
            },
        });
        expect(ctx.texts).toEqual({
            "00000000-0000-4000-8000-000000000100": "觀察正文",
        });
        expect(ctx.pendingMedia?.get("x")).toBe("uploading");
    });
});

describe("validateDocument rules", () => {
    it("counts length in code points", () => {
        expect(codePointLength("😀".repeat(3))).toBe(3);
        expect(
            codesOf((doc) => {
                doc.title = "😀".repeat(200);
            })
        ).toEqual([]);
        expect(
            codesOf((doc) => {
                doc.title = "😀".repeat(201);
            })
        ).toEqual(["TOO_LONG"]);
    });

    it.each<[string, (doc: DocumentInput) => void, ValidationCode, string]>([
        [
            "empty code",
            (doc) => {
                doc.code = " ";
            },
            "REQUIRED",
            "/code",
        ],
        [
            "empty title",
            (doc) => {
                doc.title = "";
            },
            "REQUIRED",
            "/title",
        ],
        [
            "long description",
            (doc) => {
                doc.description = "a".repeat(4001);
            },
            "TOO_LONG",
            "/description",
        ],
        [
            "empty page title",
            (doc) => {
                doc.pages[0].title = "";
            },
            "REQUIRED",
            "/pages/0/title",
        ],
        [
            "too many pages",
            (doc) => {
                doc.pages = Array.from({ length: 501 }, (_, i) => page(i));
            },
            "TOO_MANY",
            "/pages",
        ],
        [
            "chat appearance ratio",
            (doc) => {
                doc.presentation.chatAppearance = {
                    greeting: "",
                    suggestions: [],
                    ratioPercent: 41,
                    name: "助手",
                };
            },
            "OUT_OF_RANGE",
            "/presentation/chatAppearance/ratioPercent",
        ],
        [
            "empty chat name",
            (doc) => {
                doc.presentation.chatAppearance = {
                    greeting: "",
                    suggestions: [],
                    ratioPercent: 30,
                    name: "",
                };
            },
            "REQUIRED",
            "/presentation/chatAppearance/name",
        ],
        [
            "too many suggestions",
            (doc) => {
                doc.pages[0].presentation.chatOverride = {
                    greeting: "hi",
                    suggestions: ["a", "b", "c", "d"],
                };
            },
            "TOO_MANY",
            "/pages/0/presentation/chatOverride/suggestions",
        ],
        [
            "duplicate suggestions after trim",
            (doc) => {
                doc.pages[0].presentation.chatOverride = {
                    greeting: "hi",
                    suggestions: ["a", " a "],
                };
            },
            "DUPLICATE_VALUE",
            "/pages/0/presentation/chatOverride/suggestions/1",
        ],
        [
            "blank suggestion",
            (doc) => {
                doc.pages[0].presentation.chatOverride = {
                    greeting: "hi",
                    suggestions: ["  "],
                };
            },
            "REQUIRED",
            "/pages/0/presentation/chatOverride/suggestions/0",
        ],
        [
            "long preview label",
            (doc) => {
                doc.pages[0].presentation.previewLabel = "a".repeat(201);
            },
            "TOO_LONG",
            "/pages/0/presentation/previewLabel",
        ],
        [
            "duplicate context text ids",
            (doc) => {
                doc.pages[0].presentation.contextTextIds = ["t", "t"];
            },
            "DUPLICATE_VALUE",
            "/pages/0/presentation/contextTextIds",
        ],
        [
            "too many context text ids",
            (doc) => {
                doc.pages[0].presentation.contextTextIds = Array.from(
                    { length: 101 },
                    (_, i) => `t-${i}`
                );
            },
            "TOO_MANY",
            "/pages/0/presentation/contextTextIds",
        ],
        [
            "long image alt",
            (doc) => {
                const group = nodes(doc)[0];
                if (
                    group.kind === "reading-group" &&
                    group.children[1].kind === "image"
                )
                    group.children[1].alt = "a".repeat(501);
            },
            "TOO_LONG",
            "/pages/0/presentation/nodes/0/children/1/alt",
        ],
        [
            "long question label",
            (doc) => {
                const question = nodes(doc)[1];
                if (question.kind === "question")
                    question.label = "a".repeat(201);
            },
            "TOO_LONG",
            "/pages/0/presentation/nodes/1/label",
        ],
    ])("reports %s", (_name, mutate, code, path) => {
        expect(issuesOf(mutate)).toContainEqual(
            expect.objectContaining({ code, path, severity: "error" })
        );
    });

    it("reports duplicate ids across the document", () => {
        const issues = issuesOf((doc) => {
            nodes(doc, 1)[1].id = nodes(doc, 0)[1].id;
        });
        expect(issues).toEqual([
            expect.objectContaining({
                code: "DUPLICATE_ID",
                path: "/pages/1/presentation/nodes/1/id",
            }),
        ]);
    });

    it("reports a node id that reuses a block id", () => {
        expect(
            codesOf((doc) => {
                nodes(doc)[1].id = "b-0-q1";
            })
        ).toContain("DUPLICATE_ID");
    });

    it("reports a duplicate page id", () => {
        expect(
            issuesOf((doc) => {
                doc.pages[1].id = doc.pages[0].id;
            })
        ).toContainEqual(
            expect.objectContaining({
                code: "DUPLICATE_ID",
                path: "/pages/1/id",
            })
        );
    });

    it("reports a node whose block is missing", () => {
        expect(
            issuesOf((doc) => {
                const question = nodes(doc)[1];
                if (question.kind === "question") question.blockId = "missing";
            })
        ).toEqual(
            expect.arrayContaining([
                expect.objectContaining({
                    code: "NODE_BLOCK_MISSING",
                    path: "/pages/0/presentation/nodes/1",
                }),
                expect.objectContaining({
                    code: "BLOCK_NODE_MISSING",
                    path: "/pages/0/blocks/2",
                }),
            ])
        );
    });

    it("reports a node pointing at a block of the wrong type", () => {
        expect(
            codesOf((doc) => {
                const group = nodes(doc)[0];
                if (
                    group.kind === "reading-group" &&
                    group.children[1].kind === "image"
                )
                    group.children[1].blockId = "b-0-text";
            })
        ).toEqual(
            expect.arrayContaining([
                "NODE_BLOCK_TYPE_MISMATCH",
                "BLOCK_NODE_DUPLICATE",
                "BLOCK_NODE_MISSING",
            ])
        );
    });

    it("reports a block that is not on the page", () => {
        expect(
            issuesOf((doc) => {
                doc.pages[0].blocks.push({
                    id: "b-extra",
                    resourceId: "r-extra",
                    type: "TEXT",
                    required: false,
                });
            })
        ).toEqual([
            expect.objectContaining({
                code: "BLOCK_NODE_MISSING",
                path: "/pages/0/blocks/4",
            }),
        ]);
    });

    it("reports question nodes out of block order", () => {
        expect(
            issuesOf((doc) => {
                const list = nodes(doc);
                [list[1], list[2]] = [list[2], list[1]];
            })
        ).toEqual([
            expect.objectContaining({
                code: "QUESTION_ORDER_MISMATCH",
                path: "/pages/0/blocks",
            }),
        ]);
    });

    it("reports an input that does not match the question type", () => {
        expect(
            issuesOf((doc) => {
                const question = nodes(doc)[2];
                if (question.kind === "question")
                    question.input = { kind: "text" };
            })
        ).toEqual([
            expect.objectContaining({
                code: "INPUT_TYPE_MISMATCH",
                path: "/pages/0/presentation/nodes/2/input",
            }),
        ]);
    });

    it("skips the input check when the question type is unknown", () => {
        expect(
            codesOf(
                (doc) => {
                    const question = nodes(doc)[2];
                    if (question.kind === "question")
                        question.input = { kind: "text" };
                },
                "save",
                {}
            )
        ).toEqual([]);
    });

    it.each<[string, string[], ValidationCode]>([
        ["too few", ["a"], "TOO_FEW"],
        ["too many", Array.from({ length: 11 }, (_, i) => `o${i}`), "TOO_MANY"],
        ["duplicate", ["a", "a"], "DUPLICATE_VALUE"],
        ["blank", ["a", ""], "REQUIRED"],
        ["too long", ["a", "b".repeat(101)], "TOO_LONG"],
    ])("reports text-choice options that are %s", (_name, options, code) => {
        expect(
            codesOf((doc) => {
                const question = nodes(doc)[1];
                if (question.kind === "question")
                    question.input = { kind: "text-choice", options };
            })
        ).toEqual([code]);
    });

    describe("answer-reference", () => {
        const withReference =
            (pageId: string, questionBlockId: string) =>
            (doc: DocumentInput) => {
                nodes(doc, 1).splice(1, 0, {
                    kind: "answer-reference",
                    id: "n-ref",
                    title: "先前回答",
                    display: "single",
                    references: [{ pageId, questionBlockId, label: "Q1" }],
                });
            };

        it("accepts a question on a preceding page", () => {
            expect(codesOf(withReference("page-0", "b-0-q1"))).toEqual([]);
        });

        it("rejects the same or a later page", () => {
            expect(issuesOf(withReference("page-1", "b-100-q1"))).toEqual([
                expect.objectContaining({
                    code: "REFERENCE_PAGE_NOT_PRECEDING",
                    path: "/pages/1/presentation/nodes/1/references/0",
                }),
            ]);
        });

        it("rejects a block that is not a question", () => {
            expect(codesOf(withReference("page-0", "b-0-text"))).toEqual([
                "REFERENCE_NOT_QUESTION",
            ]);
        });

        it("rejects more than one reference in single display", () => {
            expect(
                codesOf((doc) => {
                    withReference("page-0", "b-0-q1")(doc);
                    const ref = nodes(doc, 1)[1];
                    if (ref.kind === "answer-reference")
                        ref.references.push({
                            pageId: "page-0",
                            questionBlockId: "b-0-q2",
                            label: "Q2",
                        });
                })
            ).toEqual(["TOO_MANY"]);
        });

        it("rejects more than 12 references in a table and an empty table", () => {
            const table = (count: number) => (doc: DocumentInput) => {
                nodes(doc, 1).splice(1, 0, {
                    kind: "answer-reference",
                    id: "n-ref",
                    title: "表格",
                    display: "table",
                    references: Array.from({ length: count }, () => ({
                        pageId: "page-0",
                        questionBlockId: "b-0-q1",
                        label: "Q1",
                    })),
                });
            };
            expect(codesOf(table(12))).toEqual([]);
            expect(codesOf(table(13))).toEqual(["TOO_MANY"]);
            expect(codesOf(table(0))).toEqual(["TOO_FEW"]);
        });
    });

    describe("reading-group", () => {
        it("requires a text child", () => {
            expect(
                issuesOf((doc) => {
                    const group = nodes(doc)[0];
                    if (group.kind === "reading-group") group.children.shift();
                    doc.pages[0].blocks.shift();
                })
            ).toEqual([
                expect.objectContaining({
                    code: "READING_GROUP_NO_TEXT",
                    path: "/pages/0/presentation/nodes/0",
                }),
            ]);
        });

        it("rejects a nested group", () => {
            expect(
                codesOf((doc) => {
                    const group = nodes(doc)[0];
                    if (group.kind === "reading-group")
                        group.children.push({
                            kind: "reading-group",
                            id: "nested",
                            children: [],
                        } as never);
                })
            ).toEqual(["TEMPLATE_ORDER"]);
        });

        it("rejects simulation on a preview page", () => {
            expect(
                codesOf((doc) => {
                    doc.pages[0].presentation.preview = true;
                    const group = nodes(doc)[0];
                    if (group.kind === "reading-group")
                        group.children.push({
                            kind: "simulation",
                            id: "sim",
                            simulationId: "dark-room-v1",
                        });
                })
            ).toEqual(["PREVIEW_HAS_SIMULATION"]);
        });

        it("rejects every simulation after the first, at its own path", () => {
            const withSimulations = (count: number) =>
                issuesOf((doc) => {
                    const group = nodes(doc)[0];
                    if (group.kind === "reading-group")
                        for (let i = 0; i < count; i++)
                            group.children.push({
                                kind: "simulation",
                                id: `sim-${i}`,
                                simulationId: "dark-room-v1",
                            });
                });
            expect(withSimulations(1)).toEqual([]);
            expect(withSimulations(3)).toEqual(
                [3, 4].map((child) => ({
                    code: "TOO_MANY",
                    severity: "error",
                    path: `/pages/0/presentation/nodes/0/children/${child}`,
                    message: "一張圖文卡最多 1 個模擬",
                }))
            );
        });
    });

    describe("layout template", () => {
        it("requires a reading-group on a page with nodes", () => {
            expect(
                codesOf((doc) => {
                    nodes(doc).shift();
                    doc.pages[0].blocks.splice(0, 2);
                })
            ).toEqual(["TEMPLATE_READING_GROUP_MISSING"]);
        });

        it("rejects a second reading-group", () => {
            expect(
                codesOf((doc) => {
                    nodes(doc).splice(1, 0, {
                        kind: "reading-group",
                        id: "g2",
                        children: [],
                    });
                })
            ).toEqual(
                expect.arrayContaining(["TOO_MANY", "READING_GROUP_NO_TEXT"])
            );
        });

        it("rejects a question before the reading-group", () => {
            expect(
                issuesOf((doc) => {
                    const list = nodes(doc);
                    list.push(list.shift()!);
                })
            ).toContainEqual(
                expect.objectContaining({
                    code: "TEMPLATE_ORDER",
                    path: "/pages/0/presentation/nodes/2",
                })
            );
        });

        it("rejects more than three questions in a row", () => {
            const addQuestions = (doc: DocumentInput) => {
                for (const i of [3, 4]) {
                    doc.pages[0].blocks.push({
                        id: `b-q${i}`,
                        resourceId: `r-q${i}`,
                        type: "QUESTION",
                        required: false,
                    });
                    nodes(doc).push({
                        kind: "question",
                        id: `n-q${i}`,
                        blockId: `b-q${i}`,
                        label: `Q${i}`,
                        input: { kind: "text" },
                    });
                }
            };
            expect(issuesOf(addQuestions)).toEqual([
                expect.objectContaining({
                    code: "TEMPLATE_ROW_TOO_MANY_QUESTIONS",
                    path: "/pages/0/presentation/layout/questions",
                }),
            ]);
            expect(
                codesOf((doc) => {
                    addQuestions(doc);
                    doc.pages[0].presentation.layout.questions = "column";
                })
            ).toEqual([]);
        });

        it("rejects too many nodes on a page, children included", () => {
            expect(
                issuesOf((doc) => {
                    const group = nodes(doc)[0];
                    if (group.kind === "reading-group")
                        for (let i = 0; i < 997; i++)
                            group.children.push({
                                kind: "simulation",
                                id: `sim-${i}`,
                                simulationId: "dark-room-v1",
                            });
                })
            ).toContainEqual(
                expect.objectContaining({
                    code: "TOO_MANY",
                    path: "/pages/0/presentation/nodes",
                })
            );
        });
    });

    describe("severity", () => {
        it.each([
            ["missing", "尚未選擇圖片"],
            ["uploading", "圖片上傳中"],
            ["failed", "圖片上傳失敗，請重試或更換"],
            ["unsupported", "圖片檔案不符"],
        ] as const)("marks a %s image as incomplete", (state, message) => {
            const issues = issuesOf(() => undefined, "save", {
                ...context,
                pendingMedia: new Map([["r-0-media", state]]),
            });
            expect(issues).toEqual([
                {
                    code: "RESOURCE_PENDING",
                    severity: "incomplete",
                    path: "/pages/0/blocks/1",
                    message,
                },
            ]);
        });

        it("marks pending texts as incomplete, including chat-context-only texts", () => {
            const issues = issuesOf(
                (doc) => {
                    doc.pages[0].presentation.contextTextIds = [
                        "local-context-text",
                    ];
                },
                "save",
                {
                    ...context,
                    pendingTexts: new Set(["local-context-text", "r-100-text"]),
                }
            );
            expect(issues).toEqual([
                expect.objectContaining({
                    code: "RESOURCE_PENDING",
                    severity: "incomplete",
                    path: "/pages/0/presentation/contextTextIds/0",
                }),
                expect.objectContaining({
                    code: "RESOURCE_PENDING",
                    severity: "incomplete",
                    path: "/pages/1/blocks/0",
                }),
            ]);
        });

        it("allows an empty draft page on save but not on publish", () => {
            const empty = (doc: DocumentInput) => {
                doc.pages[1] = {
                    ...page(1),
                    blocks: [],
                    presentation: { ...page(1).presentation, nodes: [] },
                };
            };
            expect(codesOf(empty, "save")).toEqual([]);
            expect(issuesOf(empty, "publish")).toEqual([
                expect.objectContaining({
                    code: "PUBLISH_EMPTY_PAGE",
                    severity: "publish",
                    path: "/pages/1/presentation/nodes",
                }),
            ]);
        });

        it("requires a preset before publishing a chat page", () => {
            const chat = (doc: DocumentInput) => {
                doc.pages[1].presentation.chatEnabled = true;
            };
            const noPreset = { ...context, presetId: null };
            expect(codesOf(chat, "save", noPreset)).toEqual([]);
            expect(issuesOf(chat, "publish", noPreset)).toEqual([
                expect.objectContaining({
                    code: "PUBLISH_PRESET_REQUIRED",
                    severity: "publish",
                    path: "/pages/1/presentation/chatEnabled",
                }),
            ]);
            expect(codesOf(chat, "publish", context)).toEqual([]);
        });

        it("requires a description for images the AI should know about", () => {
            const chatWithImage =
                (alt: string, contextTextIds: string[] = []) =>
                (doc: DocumentInput) => {
                    for (const { presentation } of doc.pages) {
                        presentation.chatEnabled = true;
                        presentation.contextTextIds = contextTextIds;
                        for (const node of presentation.nodes)
                            if (node.kind === "reading-group")
                                for (const child of node.children)
                                    if (child.kind === "image") child.alt = alt;
                    }
                };
            const missing = "PUBLISH_IMAGE_DESCRIPTION_REQUIRED";
            expect(codesOf(chatWithImage(" "), "publish")).toContain(missing);
            expect(codesOf(chatWithImage(" "), "save")).not.toContain(missing);
            expect(codesOf(chatWithImage("燈"), "publish")).not.toContain(
                missing
            );
        });

        it("uses the presetId in the document over the context", () => {
            expect(
                codesOf((doc) => {
                    doc.pages[0].presentation.chatEnabled = true;
                    doc.presetId = null;
                }, "publish")
            ).toEqual(["PUBLISH_PRESET_REQUIRED"]);
        });
    });
});

describe("locateIssue", () => {
    it("maps paths to page, node, child and block", () => {
        expect(
            locateIssue("/pages/2/presentation/nodes/0/children/3/alt")
        ).toEqual({
            pageIndex: 2,
            nodeIndex: 0,
            childIndex: 3,
        });
        expect(locateIssue("/pages/1/blocks/4")).toEqual({
            pageIndex: 1,
            blockIndex: 4,
        });
        expect(locateIssue("/pages/0/title")).toEqual({ pageIndex: 0 });
        expect(locateIssue("/code")).toEqual({});
    });

    it("locates every reported issue on the page that caused it", () => {
        const issues = issuesOf((doc) => {
            const question = nodes(doc, 1)[1];
            if (question.kind === "question") question.label = "a".repeat(201);
        });
        expect(issues.map((issue) => locateIssue(issue.path))).toEqual([
            { pageIndex: 1, nodeIndex: 1 },
        ]);
    });
});

describe("Figma 06 rule table messages", () => {
    const messageOf = (
        mutate: (doc: DocumentInput) => void,
        mode: ValidationMode = "save",
        ctx: ValidationContext = context
    ) => issuesOf(mutate, mode, ctx).map((issue) => issue.message);

    const withReference =
        (
            references: {
                pageId: string;
                questionBlockId: string;
                label: string;
            }[],
            title = "先前回答",
            display: "single" | "table" = "table"
        ) =>
        (doc: DocumentInput) => {
            nodes(doc, 1).splice(1, 0, {
                kind: "answer-reference",
                id: "n-ref",
                title,
                display,
                references,
            } as never);
        };
    const ref = (label = "Q1", pageId = "page-0", block = "b-0-q1") => ({
        pageId,
        questionBlockId: block,
        label,
    });

    it.each<[string, (doc: DocumentInput) => void, string[]]>([
        [
            "page title",
            (doc) => {
                doc.pages[0].title = " ";
            },
            ["頁面標題是空的"],
        ],
        [
            "row limit",
            (doc) => {
                for (const i of [3, 4]) {
                    doc.pages[0].blocks.push({
                        id: `b-q${i}`,
                        resourceId: `r-q${i}`,
                        type: "QUESTION",
                        required: false,
                    });
                    nodes(doc).push({
                        kind: "question",
                        id: `n-q${i}`,
                        blockId: `b-q${i}`,
                        label: "",
                        input: { kind: "text" },
                    });
                }
            },
            ["橫向排列最多 3 題"],
        ],
        [
            "text-choice options",
            (doc) => {
                const question = nodes(doc)[1];
                if (question.kind === "question")
                    question.input = {
                        kind: "text-choice",
                        options: ["a", " ", "a"],
                    };
            },
            ["題目 1 有空白的選項", "題目 1 有重複的選項"],
        ],
        [
            "too few text-choice options",
            (doc) => {
                const question = nodes(doc)[1];
                if (question.kind === "question")
                    question.input = { kind: "text-choice", options: ["a"] };
            },
            ["題目 1 至少要有 2 個選項"],
        ],
        [
            "answer-reference title and no question",
            withReference([], " "),
            ["先前回答的標題是空的", "還沒有選擇題目"],
        ],
        [
            "single answer-reference",
            withReference(
                [ref(), ref("Q2", "page-0", "b-0-q2")],
                "A",
                "single"
            ),
            ["單段只能引用 1 題"],
        ],
        ["missing row label", withReference([ref(" ")]), ["第 1 列缺少標籤"]],
        [
            "deleted question",
            withReference([ref(), ref("Q", "page-0", "b-0-gone")]),
            ["第 2 列引用的題目已被刪除"],
        ],
        [
            "same or later page",
            withReference([ref("Q", "page-1", "b-100-q1")]),
            ["第 1 列引用了第 2 頁，只能引用這頁之前的頁面"],
        ],
    ])("%s", (_name, mutate, messages) => {
        expect(messageOf(mutate)).toEqual(messages);
    });

    it("text content is empty", () => {
        expect(
            issuesOf(() => undefined, "save", {
                ...context,
                texts: { "r-0-text": "  " },
            })
        ).toEqual([
            expect.objectContaining({
                code: "TEXT_EMPTY",
                message: "文字內容是空的",
                path: "/pages/0/presentation/nodes/0/children/0",
            }),
        ]);
    });

    it("question stem is empty", () => {
        expect(
            issuesOf(() => undefined, "save", {
                ...context,
                questions: {
                    ...context.questions,
                    "r-100-q2": {
                        type: "CHOICE",
                        content: "",
                        options: ["是", "否"],
                    },
                },
            })
        ).toEqual([
            expect.objectContaining({
                code: "QUESTION_STEM_EMPTY",
                message: "題目 2 的題幹是空的",
                path: "/pages/1/presentation/nodes/2",
            }),
        ]);
    });

    it("choice question options come from the question resource", () => {
        expect(
            messageOf(() => undefined, "save", {
                ...context,
                questions: {
                    ...context.questions,
                    "r-0-q2": {
                        type: "CHOICE",
                        content: "選",
                        options: ["是"],
                    },
                },
            })
        ).toEqual(["題目 2 至少要有 2 個選項"]);
    });

    it("page without content blocks publish", () => {
        expect(
            messageOf((doc) => {
                doc.pages[1] = {
                    ...page(1),
                    blocks: [],
                    presentation: { ...page(1).presentation, nodes: [] },
                };
            }, "publish")
        ).toEqual(["這頁還沒有內容"]);
    });
});
