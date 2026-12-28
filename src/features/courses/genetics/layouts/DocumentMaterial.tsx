import ReactMarkdown from "react-markdown";
import { Button, Skeleton } from "@radix-ui/themes";
import { useContext, useMemo, useState } from "react";
import { useQueries } from "@tanstack/react-query";
import CCMSimulation from "../../player/CCMSimulation";
import Simulation from "../../player/Simulation";
import type {
    CCMSimulationStates,
    SimulationState,
} from "../../player/presentation";
import { CoursePreviewContext } from "../../player/CoursePreviewContext";
import { answerText, type AnswerRow } from "../../player/answerReferences";
import type {
    DocumentPage,
    DocumentReadingItem,
} from "../../player/documentPage";
import type {
    CourseAnswer,
    CourseAnswers,
    CoursePageRequest,
    CourseReviews,
    QuestionResponse,
    SubmittedAnswerResponse,
} from "../types/types";
import styles from "./Material.module.css";
import documentStyles from "./DocumentMaterial.module.css";
import FooterStyles from "../components/Footer.module.css";
import { api } from "../../../../shared/utils/api";
import QuizCard from "../components/QuizCard";
import CourseChat from "../components/CourseChat";
import type { CourseChatController } from "../components/useCourseChatController";
import { useAnswerSubmission } from "../components/useAnswerSubmission";
import CourseContentModal from "../components/CourseContentModal";
import ExpandButton from "../components/ExpandButton";
import { formatQuestionTitle } from "../services/formatQuestionTitle";

const BASE_URL = import.meta.env.VITE_BACKEND_BASE_URL as string;

type Props = {
    data: CoursePageRequest;
    chat?: CourseChatController;
    isActive?: boolean;
    simulationState?: SimulationState;
    ccmSimulationStates?: CCMSimulationStates;
    onCCMSimulationChange?: (states: CCMSimulationStates) => void;
    answerRows?: AnswerRow[];
    onSimulationChange?: (state: SimulationState) => void;
    answers: CourseAnswers;
    isCompleted: boolean;
    onNext: () => void;
    onAnswerChange: (questionId: string, answer: CourseAnswer) => void;
    reviewMode?: boolean;
    reviews?: CourseReviews;
    isLastPage?: boolean;
    onAnswersSubmitted?: (answers: SubmittedAnswerResponse[]) => void;
};

type ImageItem = Extract<DocumentReadingItem, { kind: "image" }>;

type SimulationItem = Extract<DocumentReadingItem, { kind: "simulation" }>;
type VisualItem = ImageItem | SimulationItem;

/** Consecutive visuals share one panel, so adjacent images stay side by side. */
type ReadingGroup =
    | { kind: "text"; textIndex: number }
    | { kind: "visual"; items: VisualItem[] };

function groupReading(items: DocumentReadingItem[]): ReadingGroup[] {
    const groups: ReadingGroup[] = [];
    let textIndex = 0;
    for (const item of items) {
        const last = groups.at(-1);
        if (item.kind === "text")
            groups.push({ kind: "text", textIndex: textIndex++ });
        else if (last?.kind === "visual") last.items.push(item);
        else groups.push({ kind: "visual", items: [item] });
    }
    return groups;
}

function DocumentImages({
    images,
    startIndex,
}: {
    images: ImageItem[];
    startIndex: number;
}) {
    const [failed, setFailed] = useState<Record<string, boolean>>({});
    const [expanded, setExpanded] = useState<ImageItem | null>(null);
    const preview = useContext(CoursePreviewContext);
    const srcOf = (image: ImageItem) =>
        preview
            ? preview.mediaUrl(image.mediaId)
            : `${BASE_URL}/api/content/media/${image.mediaId}`;
    const altOf = (image: ImageItem, index: number) =>
        image.alt || `教材圖片 ${startIndex + index + 1}`;

    return (
        <>
            <div
                className={styles.imageContainer}
                data-image-count={images.length}
            >
                {images.map((image, index) =>
                    failed[image.id] ? (
                        <span className={styles.errorText} key={image.id}>
                            圖片 {startIndex + index + 1} 載入失敗
                        </span>
                    ) : (
                        <figure
                            className={`${styles.imageCell} ${documentStyles.figure}`}
                            key={image.id}
                        >
                            <img
                                src={srcOf(image)}
                                alt={altOf(image, index)}
                                onError={() =>
                                    setFailed((previous) => ({
                                        ...previous,
                                        [image.id]: true,
                                    }))
                                }
                            />
                            {image.caption && (
                                <figcaption>{image.caption}</figcaption>
                            )}
                            <ExpandButton
                                label={`放大${altOf(image, index)}`}
                                onClick={() => setExpanded(image)}
                            />
                        </figure>
                    )
                )}
            </div>
            <CourseContentModal
                opened={expanded !== null}
                title={expanded?.alt || "教材圖片"}
                onClose={() => setExpanded(null)}
            >
                {expanded && (
                    <img
                        className={styles.modalImage}
                        src={srcOf(expanded)}
                        alt={expanded.alt}
                    />
                )}
            </CourseContentModal>
        </>
    );
}

/** Student renderer for a v2 page: reading card, answer reference, questions. */
export default function DocumentMaterial({
    data,
    chat,
    answers,
    isCompleted,
    onNext,
    onAnswerChange,
    reviewMode = false,
    reviews = {},
    isLastPage = false,
    onAnswersSubmitted,
    isActive = true,
    simulationState,
    ccmSimulationStates,
    onCCMSimulationChange,
    answerRows,
    onSimulationChange,
}: Props) {
    const page = data.request as DocumentPage;
    const stacked = page.layout.reading === "stacked";
    const isCCM = page.stage?.startsWith("ccm-") ?? false;
    const [expandedText, setExpandedText] = useState<string | null>(null);

    const reading = page.reading ?? [];
    const texts = reading.filter((item) => item.kind === "text");
    const images = reading.filter(
        (item): item is ImageItem => item.kind === "image"
    );
    // A reading card has at most one simulation; the editor blocks a second.
    const simulation = reading.find(
        (item): item is SimulationItem => item.kind === "simulation"
    );
    const hasVisual = images.length > 0 || simulation !== undefined;

    const textQueries = useQueries({
        queries: texts.map((item) => ({
            queryKey: ["content", "text", item.textId],
            queryFn: () =>
                api<{ content: string }>(`/api/content/text/${item.textId}`),
        })),
    });
    const questionQueries = useQueries({
        queries: page.questions.map((question) => ({
            queryKey: ["question", question.questionId],
            queryFn: () =>
                api<QuestionResponse>(`/api/questions/${question.questionId}`),
        })),
    });

    const references = page.answerReference?.references ?? [];
    const referenceQueries = useQueries({
        queries: references.map(({ questionId }, index) => ({
            queryKey: ["question", questionId],
            queryFn: () =>
                api<QuestionResponse>(`/api/questions/${questionId}`),
            enabled: answerRows?.[index]?.answeredQuestionId !== undefined,
        })),
    });
    const referenceAnswer = (index: number) => {
        const row = answerRows?.[index];
        const query = referenceQueries[index];
        return row && answerText(row, query?.data, query?.isError ?? false);
    };

    const submittableQuestions = useMemo(
        () =>
            page.questions.map((question, index) => {
                const query = questionQueries[index];
                return {
                    questionId: question.questionId,
                    required: question.required,
                    question: query.data,
                    isUnavailable:
                        query.isLoading || query.isError || !query.data,
                };
            }),
        [questionQueries, page.questions]
    );

    const {
        clearAnswerError,
        isSubmitting,
        submissionError,
        submit,
        submittedQuestionIds,
        validationErrors,
    } = useAnswerSubmission({
        questions: submittableQuestions,
        answers,
        isCompleted,
        onSubmitted: onAnswersSubmitted,
        onContinue: onNext,
    });

    const textBlocks = texts.map((item, index) => {
        const query = textQueries[index];
        return (
            <div className={styles.courseDescriptionWrapper} key={item.id}>
                <ExpandButton
                    label="展開教材文字"
                    onClick={() => setExpandedText(query.data?.content ?? "")}
                />
                <div className={styles.courseDescription}>
                    {query.isLoading ? (
                        <Skeleton minHeight="4rem" />
                    ) : query.isError ? (
                        <p className={styles.errorText}>內容載入失敗</p>
                    ) : (
                        <ReactMarkdown>
                            {query.data?.content ?? ""}
                        </ReactMarkdown>
                    )}
                </div>
            </div>
        );
    });

    const simulationPanel = (item: SimulationItem) =>
        isActive &&
        (item.simulationId === "dark-room-v1" ? (
            <Simulation
                key={item.id}
                id="dark-room-v1"
                state={simulationState}
                onChange={onSimulationChange}
            />
        ) : (
            <CCMSimulation
                key={item.id}
                id={item.simulationId}
                embedded={stacked}
                state={ccmSimulationStates?.[item.simulationId]}
                onChange={(state) =>
                    onCCMSimulationChange?.({ [item.simulationId]: state })
                }
            />
        ));

    /** One panel of visuals, in order. Adjacent images share a gallery. */
    const visualPanel = (items: VisualItem[], showPreviewLabel: boolean) => {
        const runs: (ImageItem[] | SimulationItem)[] = [];
        for (const item of items) {
            const last = runs.at(-1);
            if (item.kind === "simulation") runs.push(item);
            else if (Array.isArray(last)) last.push(item);
            else runs.push([item]);
        }
        return (
            <div
                className={`${styles.visualPanel} ${documentStyles.visual}`}
                key={items[0].id}
            >
                {page.preview && showPreviewLabel && (
                    <p className={styles.previewLabel}>
                        {page.previewLabel ?? "靜態示意圖"}
                    </p>
                )}
                {runs.map((run) =>
                    Array.isArray(run) ? (
                        <DocumentImages
                            key={run[0].id}
                            images={run}
                            startIndex={images.indexOf(run[0])}
                        />
                    ) : (
                        simulationPanel(run)
                    )
                )}
            </div>
        );
    };

    /** stacked follows the saved order, so text and visuals can alternate. */
    const stackedContent = () => {
        const groups = groupReading(
            reading.filter(
                (item) => item.kind !== "simulation" || item === simulation
            )
        );
        const firstVisual = groups.find(({ kind }) => kind === "visual");
        return groups.map((group) =>
            group.kind === "text"
                ? textBlocks[group.textIndex]
                : visualPanel(group.items, group === firstVisual)
        );
    };

    /** split always keeps text on the left and visuals on the right. */
    const splitContent = () => (
        <>
            <div className={documentStyles.textColumn}>{textBlocks}</div>
            {hasVisual &&
                visualPanel(
                    simulation ? [...images, simulation] : images,
                    true
                )}
        </>
    );

    const readingCard = page.reading && (
        <div
            className={
                stacked
                    ? `${styles.readingRow} ${styles.combinedContent} ${documentStyles.stacked}`
                    : `${styles.readingRow} ${hasVisual ? documentStyles.split : documentStyles.textOnly}`
            }
            data-reading={page.layout.reading}
            data-text-only={hasVisual ? undefined : true}
            aria-label="教材圖文"
        >
            {stacked ? stackedContent() : splitContent()}
        </div>
    );

    const reference = page.answerReference;

    return (
        <div className={styles.pageContainer}>
            <main
                className={`${styles.overviewContent} ${page.chatEnabled ? "" : styles.withoutChat}`}
            >
                <section
                    className={`${styles.courseSection} ${stacked ? `${styles.combinedSection} ${documentStyles.stackedSection}` : ""} ${page.layout.questions === "column" ? documentStyles.scrollSection : ""}`}
                    data-layout={`${page.layout.reading}-${page.layout.questions}`}
                >
                    {!isCCM && page.mentalSet && (
                        <p className={styles.previewLabel}>
                            Mental Set {page.mentalSet}
                        </p>
                    )}
                    {readingCard}
                    {reference && answerRows && (
                        <section
                            className={`${styles.previousAnswer} ${documentStyles.reference}`}
                            aria-label={reference.title || "先前回答"}
                        >
                            <h2>{reference.title || "先前回答"}</h2>
                            {reference.display === "single" ? (
                                <>
                                    <small>{answerRows[0]?.status}</small>
                                    <p>{referenceAnswer(0)}</p>
                                </>
                            ) : (
                                <table className={styles.answerTable}>
                                    <thead>
                                        <tr>
                                            <th>步驟／問題</th>
                                            <th>你的回答</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {answerRows.map((row, i) => (
                                            <tr key={i}>
                                                <th scope="row">{row.label}</th>
                                                <td>
                                                    <small>{row.status}</small>
                                                    <p>{referenceAnswer(i)}</p>
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            )}
                        </section>
                    )}
                    {page.questions.length > 0 && (
                        <div
                            className={`${styles.questionList} ${page.layout.questions === "row" ? documentStyles.questionsRow : documentStyles.questionsColumn}`}
                            data-questions={page.layout.questions}
                        >
                            {page.questions.map((question, index) => {
                                const query = questionQueries[index];
                                return (
                                    <QuizCard
                                        key={question.id}
                                        question={{
                                            id: question.questionId,
                                            title: formatQuestionTitle(
                                                question.label,
                                                index
                                            ),
                                            data: query.data,
                                        }}
                                        textChoices={
                                            question.input.kind ===
                                            "text-choice"
                                                ? question.input.options
                                                : undefined
                                        }
                                        isLoading={query.isLoading}
                                        error={
                                            query.isError
                                                ? (query.error?.message ??
                                                  "載入失敗")
                                                : null
                                        }
                                        answer={
                                            answers[question.questionId] ?? ""
                                        }
                                        disabled={
                                            reviewMode ||
                                            isCompleted ||
                                            isSubmitting ||
                                            submittedQuestionIds.has(
                                                question.questionId
                                            )
                                        }
                                        validationError={
                                            validationErrors[
                                                question.questionId
                                            ]
                                        }
                                        onAnswerChange={(answer) => {
                                            clearAnswerError(
                                                question.questionId
                                            );
                                            onAnswerChange(
                                                question.questionId,
                                                answer
                                            );
                                        }}
                                        reviewMode={reviewMode}
                                        review={reviews[question.questionId]}
                                    />
                                );
                            })}
                        </div>
                    )}
                </section>
                <aside className={styles.chatSidebar}>
                    {page.chatEnabled && chat && (
                        <CourseChat
                            controller={chat}
                            hint={isCCM ? "與 CCM 老師討論你的想法" : undefined}
                        />
                    )}
                    {submissionError && !reviewMode && (
                        <p
                            className={FooterStyles.submissionMessage}
                            role="alert"
                        >
                            {submissionError}
                        </p>
                    )}
                    <Button
                        className={FooterStyles.shadowButton}
                        variant="solid"
                        highContrast
                        onClick={
                            reviewMode || page.questions.length === 0
                                ? onNext
                                : submit
                        }
                        disabled={!reviewMode && isSubmitting}
                        radius="full"
                    >
                        {reviewMode
                            ? isLastPage
                                ? "返回教材首頁"
                                : "前往下一頁"
                            : isSubmitting
                              ? "答案送出中…"
                              : submissionError
                                ? "重試送出"
                                : isCompleted || page.questions.length === 0
                                  ? "前往下一頁"
                                  : "送出並前往下一頁"}
                    </Button>
                </aside>
            </main>
            <CourseContentModal
                opened={expandedText !== null}
                title="教材文字"
                onClose={() => setExpandedText(null)}
            >
                <ReactMarkdown>{expandedText ?? ""}</ReactMarkdown>
            </CourseContentModal>
        </div>
    );
}
