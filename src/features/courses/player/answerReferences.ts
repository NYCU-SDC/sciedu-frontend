import type {
    CourseAnswers,
    CourseDefinition,
    QuestionResponse,
    SubmittedAnswerResponse,
} from "../genetics/types/types";
import type { DocumentAnswerReference } from "./documentPage";
import type { AnswerReference } from "./presentation";
export type AnswerRow = {
    label: string;
    answer: string;
    status: string;
    /** Set when `answer` is a stored answer, not the placeholder text. */
    answeredQuestionId?: string;
};

function answerRow(
    label: string,
    pageIndex: number,
    questionId: string,
    answers: Record<number, CourseAnswers>,
    submissions: SubmittedAnswerResponse[],
    experimentId: string | undefined,
    practice: boolean
): AnswerRow {
    const submitted = submissions.find(
        (a) => a.questionId === questionId && a.experimentId === experimentId
    );
    const draft = answers[pageIndex]?.[questionId];
    return {
        label,
        answer:
            submitted?.textAnswer ??
            submitted?.selectedOptionId ??
            draft ??
            "尚未取得本次回答",
        status: submitted
            ? "已確認提交"
            : draft
              ? practice
                  ? "本機練習答案"
                  : "本次紀錄（提交狀態未確認）"
              : "尚未取得",
    };
}

export function resolveAnswerReferences(
    refs: AnswerReference[],
    definition: CourseDefinition,
    answers: Record<number, CourseAnswers>,
    submissions: SubmittedAnswerResponse[],
    experimentId?: string,
    practice = false
): AnswerRow[] {
    return refs.map((ref) => {
        const page = definition.pages.find(
            (p) => p.pageIndex === ref.pageIndex
        );
        const section =
            page?.request.type === "material"
                ? page.request.questionSections[ref.questionIndex]
                : undefined;
        if (!section) throw new Error("教材回答表格引用了不存在的題目");
        return answerRow(
            ref.label,
            ref.pageIndex,
            section.questionId,
            answers,
            submissions,
            experimentId,
            practice
        );
    });
}

/** v2 references are already resolved to a page index and question id. */
export function resolveDocumentAnswerReferences(
    refs: DocumentAnswerReference[],
    answers: Record<number, CourseAnswers>,
    submissions: SubmittedAnswerResponse[],
    experimentId?: string,
    practice = false
): AnswerRow[] {
    return refs.map((ref) => {
        const row = answerRow(
            ref.label,
            ref.pageIndex,
            ref.questionId,
            answers,
            submissions,
            experimentId,
            practice
        );
        return row.status === "尚未取得"
            ? row
            : { ...row, answeredQuestionId: ref.questionId };
    });
}

/**
 * CHOICE answers are stored as option ids. Students must see the option text,
 * so an answer is only shown once its question is known.
 */
export function answerText(
    row: AnswerRow,
    question: QuestionResponse | undefined,
    isError: boolean
): string {
    if (!row.answeredQuestionId) return row.answer;
    if (!question) return isError ? "回答載入失敗" : "回答載入中…";
    if (question.type !== "CHOICE") return row.answer;
    const option = question.options.find(({ id }) => id === row.answer);
    return option ? `${option.label}. ${option.content}` : "找不到選項內容";
}
