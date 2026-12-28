import {
    LearningSessionContext,
    type SubmissionState,
} from "../../experience/LearningSessionContext";
import CourseContentModal from "../genetics/components/CourseContentModal";
import {
    CCM_NOTICE,
    defaultCCMStates,
    type CCMSimulationStates,
} from "./presentation";
import {
    resolveAnswerReferences,
    resolveDocumentAnswerReferences,
    type AnswerRow,
} from "./answerReferences";
import { documentSimulationId } from "./documentPage";
import {
    CoursePreviewContext,
    PREVIEW_EXPERIMENT_ID,
} from "./CoursePreviewContext";
import { usePreviewChat } from "./usePreviewChat";
import {
    hasMaterialChat,
    prepareMaterialMessage,
} from "../chat/prepareMaterialMessage";
import {
    backendEnvironment,
    isCCMCode,
    CCM_PRESET,
    materialPreset,
} from "../../../shared/network/materialChat";
import { DEFAULT_SIMULATION_STATE, type SimulationState } from "./presentation";
import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { usePostHog } from "@posthog/react";
import { useNavigate } from "react-router";

import {
    PLAYER_SESSION_PREFIX,
    type PlayerSession,
    readPlayerSession,
    writePlayerSession,
} from "./playerSession";
import { api } from "../../../shared/utils/api";
import { useDocumentTitle } from "../../../shared/hooks";
import { generateRQRequestFromPage } from "../genetics/services/fetchPageContent";
import styles from "../genetics/GeneticsCourse.module.css";
import Navbar from "../genetics/components/Navbar";
import Material from "../genetics/layouts/Material";
import DocumentMaterial from "../genetics/layouts/DocumentMaterial";
import Overview from "../genetics/layouts/Overview";
import Questions from "../genetics/layouts/Questions";
import {
    useCourseChatController,
    type CourseChatController,
    type PrepareCourseMessage,
} from "../genetics/components/useCourseChatController";
import type {
    CourseAnswer,
    CourseAnswers,
    CourseDefinition,
    CoursePageRequest,
    CourseReviews,
    SubmittedAnswerResponse,
} from "../genetics/types/types";

import type { CourseChatScope } from "../../../shared/auth/courseChatStorage";

type PageContentProps = {
    prepareMessage?: PrepareCourseMessage;
    /** Let the AI speak first when a discussion page opens without a chat. */
    autoStartChat?: boolean;
    data: CoursePageRequest;
    chat: CourseChatController;
    isActive: boolean;
    previousAnswer?: string;
    simulationState: SimulationState;
    ccmSimulationStates: CCMSimulationStates;
    onCCMSimulationChange: (states: CCMSimulationStates) => void;
    answerRows?: AnswerRow[];
    onSimulationChange: (state: SimulationState) => void;
    answers: CourseAnswers;
    isCompleted: boolean;
    onNext: () => void;
    onAnswerChange: (questionId: string, answer: CourseAnswer) => void;
    reviewMode: boolean;
    reviews: CourseReviews;
    isLastPage: boolean;
    onAnswersSubmitted: (answers: SubmittedAnswerResponse[]) => void;
};

function CoursePage({
    isActive,
    chatScope,
    chatTitle,
    ...props
}: Omit<PageContentProps, "chat"> & {
    isActive: boolean;
    chatScope?: CourseChatScope;
    chatTitle: string;
}) {
    const preview = useContext(CoursePreviewContext);
    const { request } = props.data;
    const noChat =
        (request.type === "material" &&
            request.presentation?.chatEnabled === false) ||
        (request.type === "document" && !request.chatEnabled);
    return (
        <section
            className={styles.pageSlot}
            hidden={!isActive}
            aria-hidden={!isActive}
        >
            {noChat ? (
                <PageContent {...props} isActive={isActive} />
            ) : preview ? (
                <PageWithPreviewChat
                    {...props}
                    isActive={isActive}
                    chatTitle={chatTitle}
                />
            ) : (
                <PageWithChat
                    {...props}
                    isActive={isActive}
                    chatScope={chatScope}
                    chatTitle={chatTitle}
                />
            )}
        </section>
    );
}

function PageWithChat({
    chatScope,
    chatTitle,
    ...props
}: Omit<PageContentProps, "chat"> & {
    chatScope?: CourseChatScope;
    chatTitle: string;
}) {
    const chat = useCourseChatController(
        chatScope,
        chatTitle,
        props.isActive,
        props.prepareMessage,
        props.autoStartChat
    );
    return <PageContent {...props} chat={chat} />;
}

function PageWithPreviewChat({
    chatTitle,
    ...props
}: Omit<PageContentProps, "chat"> & { chatTitle: string }) {
    const chat = usePreviewChat(chatTitle, props.autoStartChat ?? false);
    return <PageContent {...props} chat={chat} />;
}

function PageContent(
    props: Omit<PageContentProps, "chat"> & { chat?: CourseChatController }
) {
    switch (props.data.request.type) {
        case "document":
            return <DocumentMaterial {...props} />;
        case "material":
            return <Material {...props} />;
        case "questions":
            return props.chat ? (
                <Questions {...props} chat={props.chat} />
            ) : null;
        case "overview":
            // Only material and document pages can turn chat off.
            if (!props.chat) return null;
            return (
                <Overview
                    data={props.data}
                    chat={props.chat}
                    onNext={props.onNext}
                    reviewMode={props.reviewMode}
                    isLastPage={props.isLastPage}
                />
            );
        default:
            return null;
    }
}

export type CoursePlayerProps = {
    practice?: boolean;
    onRestart?: () => void;
    definition: CourseDefinition;
    chatScope?: Omit<CourseChatScope, "pageId">;
    reviewMode?: boolean;
    reviews?: CourseReviews;
    initialAnswers?: Record<number, CourseAnswers>;
    onComplete?: (completion: CourseCompletion) => void;
};

export type CourseCompletion = {
    practice?: boolean;
    roundId?: string;
    answersByPage: Record<number, CourseAnswers>;
    submissions: SubmittedAnswerResponse[];
    startedAt: string;
    completedAt: string;
};

/** A reusable player for either API-backed or locally defined courses. */
export default function CoursePlayer({
    definition,
    practice = false,
    onRestart,
    chatScope,
    reviewMode = false,
    reviews = {},
    initialAnswers = {},
    onComplete,
}: CoursePlayerProps) {
    const preview = useContext(CoursePreviewContext);
    const experimentId = preview
        ? PREVIEW_EXPERIMENT_ID
        : chatScope?.experimentId;
    const storageKey =
        !reviewMode && chatScope
            ? PLAYER_SESSION_PREFIX +
              JSON.stringify([
                  backendEnvironment(),
                  chatScope.account,
                  chatScope.experimentId,
                  chatScope.courseId,
                  ...(practice ? ["practice", chatScope.roundId] : []),
              ])
            : null;
    const revision = JSON.stringify(
        definition.pages.map((page) => [
            page.pageId ?? page.pageIndex,
            page.secondaryTitle,
            page.request,
        ])
    );
    const [restored] = useState(() =>
        readPlayerSession(storageKey, revision, definition.pages.length)
    );
    const [currentIndex, setCurrentIndex] = useState(
        restored?.currentIndex ?? preview?.startIndex ?? 0
    );
    const [highestUnlockedIndex, setHighestUnlockedIndex] = useState(
        restored?.highestUnlockedIndex ?? preview?.startIndex ?? 0
    );
    const [completedQuestionPages, setCompletedQuestionPages] = useState(
        new Set<number>(restored?.completed ?? [])
    );
    const [answersByPage, setAnswersByPage] = useState<
        Record<number, CourseAnswers>
    >(restored?.answersByPage ?? initialAnswers);
    const [simulationState, setSimulationState] = useState<SimulationState>(
        restored?.simulationState ?? DEFAULT_SIMULATION_STATE
    );
    const [ccmSimulationStates, setCCMSimulationStates] =
        useState<CCMSimulationStates>({
            ...defaultCCMStates(
                definition.pages.map((page) =>
                    page.request.type === "document"
                        ? documentSimulationId(page.request)
                        : page.request.type === "material"
                          ? page.request.presentation?.simulationId
                          : undefined
                )
            ),
            ...restored?.ccmSimulationStates,
        });
    const [dismissedNotices, setDismissedNotices] = useState<string[]>(
        restored?.dismissedNotices ?? []
    );
    const [storageError, setStorageError] = useState<string | null>(null);
    const [operations, setOperations] = useState<
        Record<string, SubmissionState>
    >(restored?.operations ?? {});
    const operationsRef = useRef<Record<string, SubmissionState>>(
        restored?.operations ?? {}
    );
    const [confirmedAnswers, setConfirmedAnswers] = useState<
        SubmittedAnswerResponse[]
    >(restored?.submissions ?? []);
    const submissionsRef = useRef<SubmittedAnswerResponse[]>(
        restored?.submissions ?? []
    );
    const startedAtRef = useRef(
        restored?.startedAt ?? new Date().toISOString()
    );
    const containerRef = useRef<HTMLDivElement>(null);
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);

    useEffect(() => {
        if (containerRef.current) containerRef.current.scrollTop = 0;
    }, [currentIndex]);

    const queryClient = useQueryClient();
    const posthog = usePostHog();
    const navigate = useNavigate();
    const pageRequests = useMemo(
        () =>
            [...definition.pages].sort(
                (left, right) => left.pageIndex - right.pageIndex
            ),
        [definition.pages]
    );
    const currentPage = pageRequests[currentIndex];

    useDocumentTitle(definition.title);
    const persist = (patch: Partial<PlayerSession> = {}) => {
        try {
            writePlayerSession(storageKey, revision, {
                currentIndex,
                highestUnlockedIndex,
                completed: [...completedQuestionPages],
                answersByPage,
                submissions: submissionsRef.current,
                startedAt: startedAtRef.current,
                simulationState,
                ccmSimulationStates,
                dismissedNotices,
                operations: operationsRef.current,
                ...patch,
            });
            setStorageError(null);
        } catch (error) {
            setStorageError((error as Error).message);
            throw error;
        }
    };
    useEffect(() => {
        // Persist reports storage failures in UI; this effect intentionally synchronizes the checkpoint.
        try {
            // eslint-disable-next-line react-hooks/set-state-in-effect
            persist();
        } catch {
            /* Visible error; user may retry without leaving. */
        }
        // persist captures the state explicitly listed below.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
        storageKey,
        revision,
        currentIndex,
        highestUnlockedIndex,
        completedQuestionPages,
        answersByPage,
        simulationState,
        ccmSimulationStates,
        dismissedNotices,
        confirmedAnswers,
    ]);

    useEffect(() => {
        const nextPage = pageRequests[currentIndex + 1];
        if (!nextPage) return;
        generateRQRequestFromPage(nextPage).forEach((request) =>
            queryClient.prefetchQuery({
                queryKey: request.queryKey,
                queryFn: () => api<unknown>(request.queryPath),
            })
        );
    }, [pageRequests, currentIndex, queryClient]);

    if (!currentPage) {
        return <CourseStatus message="找不到教材內容" isError />;
    }

    const handleNext = () => {
        if (!mounted.current) return;
        if (currentIndex === pageRequests.length - 1) {
            if (!reviewMode && onComplete) {
                onComplete({
                    answersByPage,
                    submissions: submissionsRef.current,
                    startedAt: startedAtRef.current,
                    completedAt: new Date().toISOString(),
                });
                return;
            }
            navigate(
                reviewMode
                    ? "/courses"
                    : `/courses/summary?courseId=${encodeURIComponent(definition.id)}`
            );
            return;
        }
        const nextIndex = Math.min(
            currentIndex + 1,
            reviewMode ? pageRequests.length - 1 : highestUnlockedIndex + 1,
            pageRequests.length - 1
        );
        if (!preview)
            posthog.capture("course_page_advanced", {
                course_id: definition.id,
                from_page_index: currentIndex,
                to_page_index: nextIndex,
                page_type: currentPage.request.type,
                total_pages: pageRequests.length,
            });
        setHighestUnlockedIndex((previous) => Math.max(previous, nextIndex));
        setCurrentIndex(nextIndex);
    };

    const handlePageComplete = () => {
        if (currentPage.request.type !== "overview") {
            setCompletedQuestionPages((previous) => {
                const next = new Set(previous);
                next.add(currentPage.pageIndex);
                return next;
            });
        }
        handleNext();
    };

    const handleStepChange = (step: number) => {
        if (
            step < 0 ||
            step >= pageRequests.length ||
            (!reviewMode && step > highestUnlockedIndex)
        ) {
            return;
        }
        if (!preview)
            posthog.capture("course_page_navigated", {
                course_id: definition.id,
                from_page_index: currentIndex,
                to_page_index: step,
                total_pages: pageRequests.length,
            });
        setCurrentIndex(step);
    };

    const unlockedIndex = reviewMode
        ? pageRequests.length - 1
        : highestUnlockedIndex;
    const currentYear = new Date().getFullYear();

    return (
        <LearningSessionContext.Provider
            value={{
                practice,
                submissions: confirmedAnswers,
                operations,
                beforeSubmit: (id) => {
                    if (!mounted.current)
                        throw new Error("教材已離開，停止送出");
                    if (storageError) throw new Error(storageError);
                    const before = operationsRef.current;
                    operationsRef.current = { ...before, [id]: "pending" };
                    try {
                        persist();
                        setOperations(operationsRef.current);
                    } catch (error) {
                        operationsRef.current = before;
                        throw error;
                    }
                },
                rejected: (id, known) => {
                    if (!mounted.current) return;
                    const next = { ...operationsRef.current };
                    if (known) delete next[id];
                    else next[id] = "unknown";
                    operationsRef.current = next;
                    setOperations(next);
                    persist();
                },
            }}
        >
            <div
                ref={containerRef}
                className={`${styles.courseContainer} ${currentIndex === 0 ? styles.hasGradient : ""} ${currentPage.request.type === "material" || currentPage.request.type === "document" ? styles.responsiveMaterial : ""}`}
            >
                {pageNotice(currentPage) && (
                    <CourseContentModal
                        opened={
                            !reviewMode &&
                            pageNotice(currentPage) === "ccm-linear-test" &&
                            !dismissedNotices.includes("ccm-linear-test")
                        }
                        title="Mental Set 2"
                        onClose={() =>
                            setDismissedNotices((previous) => [
                                ...previous,
                                "ccm-linear-test",
                            ])
                        }
                    >
                        <p>{CCM_NOTICE}</p>
                    </CourseContentModal>
                )}
                <div className={styles.mobileBlocker}>
                    <div className={styles.blockerIcon}>
                        <div className={styles.phoneShape}>
                            <div className={styles.phoneLine} />
                        </div>
                    </div>
                    <h2>本教材尚未支援用手機觀看</h2>
                    <p>
                        教材皆為特定螢幕比例排版
                        <br />
                        請於平板/電腦螢幕上檢視此教材
                    </p>
                </div>
                <div className={styles.courseWrapper}>
                    {storageError && (
                        <p className={styles.storageWarning} role="alert">
                            {storageError}{" "}
                            <button
                                onClick={() => {
                                    try {
                                        persist();
                                    } catch {
                                        /* retain error */
                                    }
                                }}
                            >
                                重試保存
                            </button>
                        </p>
                    )}
                    <Navbar
                        activeTitles={currentPage.activeNavbarTitles}
                        activeStep={currentIndex}
                        highestUnlockedStep={unlockedIndex}
                        secondaryTitle={currentPage.secondaryTitle}
                        onStepChange={handleStepChange}
                        navigation={definition.navigation}
                        stepLabels={pageRequests.map(
                            (page) => page.secondaryTitle
                        )}
                    />
                    {pageRequests
                        .slice(0, unlockedIndex + 1)
                        .map((page, index) => (
                            <CoursePage
                                key={JSON.stringify([
                                    backendEnvironment(),
                                    chatScope?.account,
                                    chatScope?.experimentId,
                                    definition.id,
                                    page.pageId ?? page.pageIndex,
                                ])}
                                isActive={index === currentIndex}
                                chatScope={
                                    chatScope
                                        ? {
                                              ...chatScope,
                                              profile: isCCMCode(
                                                  definition.code
                                              )
                                                  ? `${CCM_PRESET}:material-context-v2`
                                                  : undefined,
                                              pageId:
                                                  page.pageId ??
                                                  `legacy:${page.pageIndex}`,
                                          }
                                        : undefined
                                }
                                chatTitle={`${definition.title} · ${page.secondaryTitle}`}
                                autoStartChat={
                                    !reviewMode &&
                                    Boolean(materialPreset(definition.code)) &&
                                    hasMaterialChat(page)
                                }
                                prepareMessage={(text, options) =>
                                    prepareMaterialMessage(text, {
                                        kickoff: options?.kickoff,
                                        definition,
                                        page,
                                        scope: chatScope
                                            ? {
                                                  ...chatScope,
                                                  pageId:
                                                      page.pageId ??
                                                      `legacy:${page.pageIndex}`,
                                              }
                                            : undefined,
                                        answersByPage,
                                        practice,
                                        submissions: submissionsRef.current,
                                        simulation: simulationState,
                                        simulations: ccmSimulationStates,
                                    })
                                }
                                ccmSimulationStates={ccmSimulationStates}
                                onCCMSimulationChange={(states) =>
                                    setCCMSimulationStates((previous) => ({
                                        ...previous,
                                        ...states,
                                    }))
                                }
                                answerRows={
                                    page.request.type === "document"
                                        ? page.request.answerReference
                                            ? resolveDocumentAnswerReferences(
                                                  page.request.answerReference
                                                      .references,
                                                  answersByPage,
                                                  confirmedAnswers,
                                                  experimentId,
                                                  practice
                                              )
                                            : undefined
                                        : page.request.type === "material" &&
                                            page.request.presentation
                                                ?.answerReferences
                                          ? resolveAnswerReferences(
                                                page.request.presentation
                                                    .answerReferences,
                                                definition,
                                                answersByPage,
                                                confirmedAnswers,
                                                experimentId,
                                                practice
                                            )
                                          : undefined
                                }
                                simulationState={simulationState}
                                onSimulationChange={setSimulationState}
                                previousAnswer={
                                    page.request.type === "material" &&
                                    page.request.presentation
                                        ?.previousAnswerPageIndex !== undefined
                                        ? Object.values(
                                              answersByPage[
                                                  page.request.presentation
                                                      .previousAnswerPageIndex
                                              ] ?? {}
                                          ).join("\n\n")
                                        : undefined
                                }
                                data={page}
                                answers={answersByPage[page.pageIndex] ?? {}}
                                isCompleted={completedQuestionPages.has(
                                    page.pageIndex
                                )}
                                onNext={() => {
                                    try {
                                        persist();
                                        handlePageComplete();
                                    } catch (error) {
                                        setStorageError(
                                            error instanceof Error
                                                ? error.message
                                                : "無法保存完成紀錄"
                                        );
                                    }
                                }}
                                onAnswerChange={(questionId, answer) => {
                                    const next = {
                                        ...answersByPage,
                                        [page.pageIndex]: {
                                            ...answersByPage[page.pageIndex],
                                            [questionId]: answer,
                                        },
                                    };
                                    setAnswersByPage(next);
                                    try {
                                        persist({ answersByPage: next });
                                    } catch {
                                        /* keep input in memory */
                                    }
                                }}
                                reviewMode={reviewMode}
                                reviews={reviews}
                                onAnswersSubmitted={(submitted) => {
                                    if (!mounted.current) return;
                                    const byQuestion = new Map(
                                        submissionsRef.current.map((answer) => [
                                            answer.questionId,
                                            answer,
                                        ])
                                    );
                                    submitted.forEach((answer) =>
                                        byQuestion.set(
                                            answer.questionId,
                                            answer
                                        )
                                    );
                                    submissionsRef.current = [
                                        ...byQuestion.values(),
                                    ];
                                    const operations = {
                                        ...operationsRef.current,
                                    };
                                    submitted.forEach(
                                        (a) => delete operations[a.questionId]
                                    );
                                    operationsRef.current = operations;
                                    setOperations(operations);
                                    setConfirmedAnswers(submissionsRef.current);
                                    persist({
                                        submissions: submissionsRef.current,
                                        operations,
                                    });
                                }}
                                isLastPage={index === pageRequests.length - 1}
                            />
                        ))}
                    <footer className={styles.copyrightFooter}>
                        <span>
                            ©{currentYear} Institute of Education, Science
                            Education division, NYCU. All Rights Reserved
                        </span>
                        {practice && (
                            <div className={styles.practiceStatus}>
                                <span>本機練習，不計正式成績</span>
                                {onRestart && (
                                    <button type="button" onClick={onRestart}>
                                        重新練習
                                    </button>
                                )}
                            </div>
                        )}
                    </footer>
                </div>
            </div>
        </LearningSessionContext.Provider>
    );
}

function pageNotice(page: CoursePageRequest) {
    if (page.request.type === "document") return page.request.notice;
    if (page.request.type === "material")
        return page.request.presentation?.notice;
    return undefined;
}

export function CourseStatus({
    message,
    isError = false,
}: {
    message: string;
    isError?: boolean;
}) {
    return (
        <div className={styles.courseContainer}>
            <div className={styles.courseWrapper}>
                <p role={isError ? "alert" : "status"}>{message}</p>
            </div>
        </div>
    );
}
