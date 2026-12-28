import { createContext } from "react";
import type {
    QuestionResponse,
    SubmittedAnswerResponse,
} from "../genetics/types/types";

/**
 * Set when an author looks at a course in the editor. The player then renders
 * exactly what students see, but answers, chat and analytics stay in memory.
 *
 * Not the same as practice mode, which writes real chats.
 */
export type CoursePreview = {
    /** Page to open. The pages before it count as reached. */
    startIndex: number;
    /** Images may not be uploaded yet. */
    mediaUrl: (mediaId: string) => string;
};

export const CoursePreviewContext = createContext<CoursePreview | null>(null);

export const PREVIEW_EXPERIMENT_ID = "preview";

/** Stands in for `submitAnswer`, so later pages can refer to the answer. */
export function previewAnswer(
    questionId: string,
    type: QuestionResponse["type"],
    answer: string
): SubmittedAnswerResponse {
    return {
        id: `preview:${questionId}`,
        questionId,
        experimentId: PREVIEW_EXPERIMENT_ID,
        userId: "preview",
        ...(type === "CHOICE"
            ? { selectedOptionId: answer }
            : { textAnswer: answer }),
        createdAt: new Date().toISOString(),
    };
}
