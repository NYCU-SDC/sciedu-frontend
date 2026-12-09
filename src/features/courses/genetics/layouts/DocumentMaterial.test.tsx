// @vitest-environment jsdom

import { MantineProvider } from "@mantine/core";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import type {
    DocumentPage,
    DocumentReadingItem,
} from "../../player/documentPage";
import type { CoursePageRequest } from "../types/types";
import DocumentMaterial from "./DocumentMaterial";
import Material from "./Material";

vi.mock("../../../../shared/utils/api", () => ({
    api: vi.fn(async (path: string) => {
        const id = path.split("/").pop()!;
        if (path.startsWith("/api/content/text/"))
            return { content: `文字 ${id}` };
        if (path.startsWith("/api/questions/"))
            return { id, type: "TEXT", content: `題目內容 ${id}`, options: [] };
        throw new Error(`unexpected ${path}`);
    }),
}));
vi.mock("../../player/CCMSimulation", () => ({
    default: ({ id, embedded }: { id: string; embedded?: boolean }) => (
        <div data-testid="simulation" data-id={id} data-embedded={embedded} />
    ),
}));
vi.mock("../../player/Simulation", () => ({
    default: ({ id }: { id: string }) => (
        <div data-testid="simulation" data-id={id} />
    ),
}));
vi.mock("../components/CourseChat", () => ({
    default: () => <div data-testid="course-chat" />,
}));

beforeAll(() => {
    Object.defineProperty(window, "matchMedia", {
        writable: true,
        value: vi.fn().mockImplementation((query: string) => ({
            matches: false,
            media: query,
            addListener: vi.fn(),
            removeListener: vi.fn(),
            addEventListener: vi.fn(),
            removeEventListener: vi.fn(),
            dispatchEvent: vi.fn(),
        })),
    });
});

let queryClient: QueryClient;
beforeEach(() => {
    queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
    });
});
afterEach(cleanup);

function wrap(node: ReactNode) {
    return render(
        <MantineProvider>
            <QueryClientProvider client={queryClient}>
                {node}
            </QueryClientProvider>
        </MantineProvider>
    );
}

const chat = {} as never;
const baseProps = {
    answers: {},
    isCompleted: false,
    onNext: vi.fn(),
    onAnswerChange: vi.fn(),
    chat,
};

const TEXT: DocumentReadingItem = { kind: "text", id: "n-text", textId: "t1" };
const IMAGE: DocumentReadingItem = {
    kind: "image",
    id: "n-image",
    mediaId: "m1",
    alt: "觀察圖",
    caption: "圖說",
};

function documentPage(
    overrides: Partial<DocumentPage> = {}
): CoursePageRequest {
    return {
        pageId: "page-1",
        pageIndex: 0,
        activeNavbarTitles: [0],
        secondaryTitle: "第一頁",
        request: {
            type: "document",
            stage: null,
            mentalSet: null,
            notice: null,
            preview: false,
            chatEnabled: false,
            layout: { reading: "split", questions: "row" },
            reading: [TEXT, IMAGE],
            answerReference: null,
            questions: [
                {
                    id: "n-q1",
                    questionId: "q1",
                    label: "觀察",
                    required: true,
                    input: { kind: "text" },
                },
                {
                    id: "n-q2",
                    questionId: "q2",
                    label: "推論",
                    required: true,
                    input: { kind: "text" },
                },
            ],
            ...overrides,
        },
    };
}

const readingCard = () => screen.getByLabelText("教材圖文");
const questionList = (container: HTMLElement) =>
    container.querySelector("[data-questions]") as HTMLElement;

describe("DocumentMaterial layouts", () => {
    it.each([
        ["split", "row"],
        ["split", "column"],
        ["stacked", "row"],
        ["stacked", "column"],
    ] as const)(
        "renders reading=%s questions=%s",
        async (reading, questions) => {
            const { container } = wrap(
                <DocumentMaterial
                    {...baseProps}
                    data={documentPage({ layout: { reading, questions } })}
                />
            );

            const card = readingCard();
            expect(card.dataset.reading).toBe(reading);
            expect(card.className).toMatch(
                reading === "split" ? /readingRow/ : /combinedContent/
            );
            expect(card.className).toMatch(
                reading === "split" ? /split/ : /stacked/
            );
            // Text comes before the image in both layouts.
            const order = [...card.querySelectorAll(".markdown, img, p")].map(
                (element) => element.tagName
            );
            expect(order.indexOf("IMG")).toBeGreaterThan(-1);
            expect(await screen.findByText("文字 t1")).toBeTruthy();
            expect(
                screen
                    .getByText("文字 t1")
                    .compareDocumentPosition(screen.getByAltText("觀察圖")) &
                    Node.DOCUMENT_POSITION_FOLLOWING
            ).toBeTruthy();

            const list = questionList(container);
            expect(list.dataset.questions).toBe(questions);
            expect(list.className).toMatch(
                questions === "row" ? /questionsRow/ : /questionsColumn/
            );
            // Column questions never shrink, so the section must scroll.
            const section = list.closest('[class*="courseSection"]')!;
            expect(section.className.includes("scrollSection")).toBe(
                questions === "column"
            );
            expect(await screen.findByText("題目 1｜觀察")).toBeTruthy();
            expect(screen.getByText("題目 2｜推論")).toBeTruthy();
        }
    );

    it("lets a text-only reading card fill the card", () => {
        wrap(
            <DocumentMaterial
                {...baseProps}
                data={documentPage({ reading: [TEXT] })}
            />
        );
        const card = readingCard();
        expect(card.dataset.textOnly).toBe("true");
        expect(card.className).toMatch(/textOnly/);
        expect(card.querySelector("img")).toBeNull();
    });

    it("renders only questions when the page has no reading-group", async () => {
        const { container } = wrap(
            <DocumentMaterial
                {...baseProps}
                data={documentPage({
                    reading: null,
                    layout: { reading: "split", questions: "column" },
                })}
            />
        );
        expect(screen.queryByLabelText("教材圖文")).toBeNull();
        expect(questionList(container).dataset.questions).toBe("column");
        expect(await screen.findByText("題目 1｜觀察")).toBeTruthy();
    });

    it("shows the image caption", () => {
        wrap(<DocumentMaterial {...baseProps} data={documentPage()} />);
        expect(screen.getByText("圖說")).toBeTruthy();
    });

    it("mounts chat only when chatEnabled", () => {
        wrap(<DocumentMaterial {...baseProps} data={documentPage()} />);
        expect(screen.queryByTestId("course-chat")).toBeNull();
        cleanup();
        wrap(
            <DocumentMaterial
                {...baseProps}
                data={documentPage({ chatEnabled: true })}
            />
        );
        expect(screen.getByTestId("course-chat")).toBeTruthy();
    });

    it("renders text-choice options", async () => {
        wrap(
            <DocumentMaterial
                {...baseProps}
                data={documentPage({
                    questions: [
                        {
                            id: "n-q1",
                            questionId: "q1",
                            label: "選一個",
                            required: true,
                            input: {
                                kind: "text-choice",
                                options: ["相同", "不相同"],
                            },
                        },
                    ],
                })}
            />
        );
        expect(await screen.findByText("相同")).toBeTruthy();
        expect(screen.getByText("不相同")).toBeTruthy();
    });

    it("renders the answer-reference table and a single answer", () => {
        const rows = [
            { label: "初始回答", answer: "我的答案", status: "已確認提交" },
        ];
        const reference = {
            id: "ref",
            title: "本次學習回答整理",
            references: [{ pageIndex: 0, questionId: "q0", label: "初始回答" }],
        };
        wrap(
            <DocumentMaterial
                {...baseProps}
                answerRows={rows}
                data={documentPage({
                    answerReference: { ...reference, display: "table" },
                })}
            />
        );
        expect(screen.getByRole("table")).toBeTruthy();
        expect(screen.getByText("我的答案")).toBeTruthy();
        cleanup();

        wrap(
            <DocumentMaterial
                {...baseProps}
                answerRows={rows}
                data={documentPage({
                    answerReference: {
                        ...reference,
                        title: "學生之前的回答",
                        display: "single",
                    },
                })}
            />
        );
        expect(screen.queryByRole("table")).toBeNull();
        expect(screen.getByLabelText("學生之前的回答")).toBeTruthy();
        expect(screen.getByText("我的答案")).toBeTruthy();
    });
});

describe("DocumentMaterial matches the legacy Material page", () => {
    /** The parts of the page a student sees, independent of class names. */
    async function snapshot(container: HTMLElement) {
        await screen.findByText("文字 t1");
        await screen.findByText("題目 1｜文字 label-1");
        return {
            mentalSet: screen.queryByText(/^Mental Set/)?.textContent ?? null,
            texts: [...container.querySelectorAll("p")]
                .map((p) => p.textContent)
                .filter((text) => text?.startsWith("文字")),
            images: container.querySelectorAll("img").length,
            simulation: screen.queryByTestId("simulation")?.dataset.id ?? null,
            simulationEmbedded:
                screen.queryByTestId("simulation")?.dataset.embedded ?? null,
            questions: [...container.querySelectorAll("h3")].map(
                (h) => h.textContent
            ),
            chat: screen.queryByTestId("course-chat") !== null,
            answerRows: [...container.querySelectorAll("tbody tr")].map(
                (row) => row.textContent
            ),
            button: screen.getByRole("button", { name: /前往下一頁/ })
                .textContent,
            combined:
                container.querySelector("[class*=combinedContent]") !== null,
            readingRow: container.querySelector("[class*=readingRow]") !== null,
            combinedSection:
                container.querySelector("[class*=combinedSection]") !== null,
        };
    }

    it("SciArg: split reading with images, row questions, answer table and chat", async () => {
        const rows = [{ label: "初始回答", answer: "A", status: "已確認提交" }];
        const legacy = wrap(
            <Material
                {...baseProps}
                answerRows={rows}
                data={{
                    pageId: "p",
                    pageIndex: 1,
                    activeNavbarTitles: [1],
                    secondaryTitle: "論證",
                    request: {
                        type: "material",
                        presentation: {
                            version: 1,
                            stage: "argumentation",
                            chatEnabled: true,
                            mentalSet: 2,
                        },
                        content: { imageIds: ["m1"], descriptionId: "t1" },
                        questionSections: [
                            {
                                titleId: "label-1",
                                questionId: "q1",
                                required: true,
                            },
                        ],
                    },
                }}
            />
        );
        const legacySnapshot = await snapshot(legacy.container);
        cleanup();

        const v2 = wrap(
            <DocumentMaterial
                {...baseProps}
                answerRows={rows}
                data={documentPage({
                    stage: "argumentation",
                    mentalSet: 2,
                    chatEnabled: true,
                    layout: { reading: "split", questions: "row" },
                    reading: [TEXT, { ...IMAGE, caption: "" }],
                    answerReference: {
                        id: "ref",
                        title: "本次學習回答整理",
                        display: "table",
                        references: [
                            {
                                pageIndex: 0,
                                questionId: "q0",
                                label: "初始回答",
                            },
                        ],
                    },
                    questions: [
                        {
                            id: "n-q1",
                            questionId: "q1",
                            label: "文字 label-1",
                            required: true,
                            input: { kind: "text" },
                        },
                    ],
                })}
            />
        );
        expect(await snapshot(v2.container)).toEqual(legacySnapshot);
    });

    it("CCM: stacked reading with an embedded simulation and column questions", async () => {
        const legacy = wrap(
            <Material
                {...baseProps}
                data={{
                    pageId: "p",
                    pageIndex: 0,
                    activeNavbarTitles: [0],
                    secondaryTitle: "心臟觀察",
                    request: {
                        type: "material",
                        presentation: {
                            version: 1,
                            stage: "ccm-observation",
                            chatEnabled: false,
                            mentalSet: 1,
                            simulationId: "ccm-heart-v1",
                        },
                        content: { imageIds: [], descriptionId: "t1" },
                        questionSections: [
                            {
                                titleId: "label-1",
                                questionId: "q1",
                                required: true,
                            },
                        ],
                    },
                }}
            />
        );
        const legacySnapshot = await snapshot(legacy.container);
        cleanup();

        const v2 = wrap(
            <DocumentMaterial
                {...baseProps}
                data={documentPage({
                    stage: "ccm-observation",
                    mentalSet: 1,
                    layout: { reading: "stacked", questions: "column" },
                    reading: [
                        TEXT,
                        {
                            kind: "simulation",
                            id: "sim",
                            simulationId: "ccm-heart-v1",
                        },
                    ],
                    questions: [
                        {
                            id: "n-q1",
                            questionId: "q1",
                            label: "文字 label-1",
                            required: true,
                            input: { kind: "text" },
                        },
                    ],
                })}
            />
        );
        expect(await snapshot(v2.container)).toEqual(legacySnapshot);
    });
});
