import { api } from "../../../shared/utils/api";
import {
    isCCMCode,
    materialPreset,
    encodeMaterialMessage,
    type MaterialContext,
} from "../../../shared/network/materialChat";
import type { CourseChatScope } from "../../../shared/auth/courseChatStorage";
import type {
    CourseDefinition,
    CoursePageRequest,
    CourseAnswers,
    QuestionResponse,
    SubmittedAnswerResponse,
} from "../genetics/types/types";
import type {
    SimulationState,
    CCMSimulationStates,
} from "../player/presentation";
import {
    documentSimulationId,
    documentTextIds,
    type DocumentPage,
} from "../player/documentPage";
import { SIMULATION_NOTES } from "./simulationNotes";

/** The fields the snapshot needs, read the same way for legacy and v2 pages. */
type MaterialPageInfo = {
    chatEnabled: boolean;
    stage: string;
    mentalSet?: 1 | 2;
    simulationId?: string;
    bodyTextIds: string[];
    questionIds: string[];
    /** Figure and simulation descriptions kept in the page itself (v2). */
    figures: string[];
};

/** The LLM cannot see images; these are the author's words for them. */
function describeFigures(page: DocumentPage, hasContext: boolean): string[] {
    return (page.reading ?? []).flatMap((item) => {
        // Converted courses already describe their simulations in the context.
        if (item.kind === "simulation")
            return hasContext ? [] : [SIMULATION_NOTES[item.simulationId]];
        if (item.kind !== "image") return [];
        const alt = item.alt.trim();
        const caption = item.caption.trim();
        if (!alt && !caption) return [];
        return [
            `圖片：${alt || "（沒有說明）"}${caption ? `\n圖片下方的文字：${caption}` : ""}`,
        ];
    });
}

function materialPageInfo(page: CoursePageRequest): MaterialPageInfo | null {
    const { request } = page;
    if (request.type === "document")
        return {
            chatEnabled: request.chatEnabled,
            // v2 general material may have no stage.
            stage: request.stage ?? "general",
            mentalSet: request.mentalSet ?? undefined,
            simulationId: documentSimulationId(request),
            bodyTextIds: documentTextIds(request),
            questionIds: request.questions.map((q) => q.questionId),
            figures: describeFigures(
                request,
                Boolean(page.contextTextIds?.length)
            ),
        };
    if (request.type === "material" && request.presentation)
        return {
            chatEnabled: request.presentation.chatEnabled,
            stage: request.presentation.stage,
            mentalSet: request.presentation.mentalSet,
            simulationId: request.presentation.simulationId,
            bodyTextIds: [request.content.descriptionId],
            questionIds: request.questionSections.map((s) => s.questionId),
            figures: [],
        };
    if (request.type === "material")
        return {
            chatEnabled: false,
            stage: "",
            bodyTextIds: [request.content.descriptionId],
            questionIds: request.questionSections.map((s) => s.questionId),
            figures: [],
        };
    return null;
}

/** Whether a message can be prepared for this page. */
export function hasMaterialChat(page: CoursePageRequest): boolean {
    return materialPageInfo(page)?.chatEnabled ?? false;
}

/**
 * Whether the AI speaks first here. Legacy courses need a preset bound to
 * their code; a v2 course cannot be published with chat but without a preset.
 */
export function chatOpensByItself(
    definition: Pick<CourseDefinition, "code">,
    page: CoursePageRequest
): boolean {
    return (
        hasMaterialChat(page) &&
        (page.request.type === "document" ||
            materialPreset(definition.code) !== undefined)
    );
}

/**
 * Legacy pages must have figure and simulation descriptions; none means the
 * page is misconfigured. v2 pages may save an empty list on purpose.
 */
function contextTextIdsOf(page: CoursePageRequest): string[] | null {
    const ids = page.contextTextIds;
    if (!ids) return null;
    return ids.length > 0 || page.request.type === "document" ? ids : null;
}

type Input = {
    kickoff?: boolean;
    practice?: boolean;
    definition: CourseDefinition;
    page: CoursePageRequest;
    scope?: CourseChatScope;
    answersByPage: Record<number, CourseAnswers>;
    submissions: SubmittedAnswerResponse[];
    simulation: SimulationState;
    simulations?: CCMSimulationStates;
};

export async function prepareMaterialMessage(
    text: string,
    input: Input
): Promise<string> {
    // The backend resolves the preset of a v2 course and ignores the client's.
    const isDocument = input.page.request.type === "document";
    const preset = isDocument
        ? undefined
        : materialPreset(input.definition.code);
    if (!isDocument && !preset) return text;
    // Capture synchronous learner state before awaiting content, so one send is one snapshot.
    const {
        definition,
        page,
        scope,
        answersByPage,
        submissions,
        simulation,
        simulations,
        practice,
        kickoff,
    } = structuredClone(input);
    if (
        !scope?.account ||
        scope.courseId !== definition.id ||
        scope.pageId !== page.pageId ||
        !scope.experimentId
    )
        throw new Error("無法確認目前教材與登入身分，請重新載入。");
    const info = materialPageInfo(page);
    if (!info?.chatEnabled) throw new Error("此頁不提供教材討論。");
    const capturedAt = new Date().toISOString();
    const readTextUncached = async (id: string) => {
        const data = await api<{ content: string }>(`/api/content/text/${id}`);
        if (typeof data.content !== "string")
            throw new Error("教材文字載入不完整，請重試。");
        return data.content;
    };
    const textCache = new Map<string, Promise<string>>();
    const readText = (id: string) => {
        if (!textCache.has(id)) textCache.set(id, readTextUncached(id));
        return textCache.get(id)!;
    };
    const readBody = async (ids: string[]) =>
        (await Promise.all(ids.map(readText))).join("\n\n");
    const contextTextIds = contextTextIdsOf(page);
    if (!contextTextIds)
        throw new Error("教材缺少圖說與模擬說明，無法建立完整討論內容。");
    const [body, descriptions, questions, materialPages] = await Promise.all([
        readBody(info.bodyTextIds),
        Promise.all(contextTextIds.map(readText)),
        Promise.all(
            definition.pages.flatMap(
                (p) =>
                    materialPageInfo(p)?.questionIds.map(async (questionId) => {
                        const q = await api<QuestionResponse>(
                            `/api/questions/${questionId}`
                        );
                        if (
                            q.id !== questionId ||
                            typeof q.content !== "string" ||
                            !["TEXT", "CHOICE"].includes(q.type)
                        )
                            throw new Error("教材題目載入不完整，請重試。");
                        const values = answersByPage[p.pageIndex] ?? {};
                        const draft = values[q.id];
                        const confirmed = submissions.find(
                            (a) =>
                                a.questionId === q.id &&
                                a.experimentId === scope.experimentId
                        );
                        const submitted =
                            confirmed?.textAnswer ??
                            confirmed?.selectedOptionId;
                        const answer: MaterialContext["snapshot"]["questions"][number]["answer"] =
                            {
                                state: practice
                                    ? draft?.trim()
                                        ? "practice"
                                        : "unanswered"
                                    : submitted !== undefined
                                      ? "submitted"
                                      : draft?.trim()
                                        ? "draft"
                                        : Object.hasOwn(values, q.id)
                                          ? "unanswered"
                                          : "unknown",
                                submission: practice
                                    ? "local_practice"
                                    : submitted !== undefined
                                      ? "confirmed_in_this_session"
                                      : "unknown",
                                ...(draft !== undefined ? { draft } : {}),
                                ...(submitted !== undefined
                                    ? { submitted }
                                    : {}),
                            };
                        return {
                            id: q.id,
                            pageId: p.pageId ?? String(p.pageIndex),
                            prompt: q.content,
                            type: q.type,
                            options:
                                q.type === "CHOICE"
                                    ? q.options.map((o) => ({
                                          id: o.id,
                                          label: o.label,
                                          content: o.content,
                                      }))
                                    : [],
                            answer,
                        };
                    }) ?? []
            )
        ),
        isCCMCode(definition.code)
            ? Promise.all(
                  definition.pages.map(async (p) => {
                      const pageInfo = materialPageInfo(p);
                      const pageTextIds = contextTextIdsOf(p);
                      if (!pageInfo?.stage || !pageTextIds)
                          throw new Error("教材分頁說明不完整，尚未送出討論。");
                      return {
                          id: p.pageId ?? String(p.pageIndex),
                          title: p.secondaryTitle,
                          stage: pageInfo.stage,
                          mentalSet: pageInfo.mentalSet,
                          simulationId: pageInfo.simulationId,
                          body: await readBody(pageInfo.bodyTextIds),
                          descriptions: [
                              ...(await Promise.all(pageTextIds.map(readText))),
                              ...pageInfo.figures,
                          ],
                      };
                  })
              )
            : undefined,
    ]);
    const context: MaterialContext = {
        version: 1,
        ...(preset ? { preset } : {}),
        ...(kickoff ? { kickoff: true as const } : {}),
        snapshot: {
            capturedAt,
            ...(practice
                ? { mode: "practice" as const, roundId: scope.roundId }
                : {}),
            course: {
                id: definition.id,
                code: definition.code,
                title: definition.title,
            },
            experimentId: scope.experimentId,
            page: {
                id: scope.pageId,
                title: page.secondaryTitle,
                stage: info.stage,
                body,
                descriptions: [...descriptions, ...info.figures],
                mentalSet: info.mentalSet,
            },
            questions,
            ...(materialPages ? { materialPages } : {}),
            ...(isCCMCode(definition.code) ||
            info.simulationId?.startsWith("ccm-")
                ? { simulations: simulations ?? {} }
                : info.simulationId
                  ? { simulation }
                  : {}),
        },
    };
    const message = encodeMaterialMessage(text, context);
    // A frontend safety budget, not a claim about any model's context window.
    if (new TextEncoder().encode(message).length > 64000)
        throw new Error("教材討論內容過長，尚未送出；請聯絡管理者。");
    return message;
}
