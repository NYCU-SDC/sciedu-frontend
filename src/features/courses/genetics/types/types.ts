import type { DocumentPage } from "../../player/documentPage";
import type { PagePresentation } from "../../player/presentation";
export type MaterialQuestionSection = {
    title: string;
    questionContent: QuestionResponse;
};

export type QuestionOption = {
    id: string;
    label: string;
    content: string;
};

export type QuestionResponse = {
    id: string;
    type: "CHOICE" | "TEXT";
    content: string;
    options: QuestionOption[];
};

export type ChoiceAnswerSubmissionRequest = {
    selectedOptionId: string;
};

export type TextAnswerSubmissionRequest = {
    textAnswer: string;
};

export type AnswerSubmissionRequest =
    | ChoiceAnswerSubmissionRequest
    | TextAnswerSubmissionRequest;

export type SubmittedAnswerResponse = {
    id: string;
    questionId: string;
    experimentId: string;
    userId: string;
    selectedOptionId?: string;
    textAnswer?: string;
    createdAt: string;
};

export type AnswerResultStatus = "PENDING" | "GRADED" | "FAILED";

export type AnswerGradingMethod = "DETERMINISTIC" | "MANUAL" | "LLM";

export type AnswerResultResponse = {
    answerId: string;
    questionId: string;
    status: AnswerResultStatus;
    method?: AnswerGradingMethod;
    resultVisible: boolean;
    isCorrect?: boolean;
    gradedAt?: string;
};

export type AnswerReviewState = {
    result?: AnswerResultResponse;
    isLoading: boolean;
    isError: boolean;
    isUnavailable?: boolean;
};

export type CourseAnswer = string;

export type CourseAnswers = Record<string, CourseAnswer>;

export type MaterialType = {
    type: "material";
    content: {
        imageIds: string[];
        descriptionId: string;
        questionSections: MaterialQuestionSection[];
    };
};

export type MaterialPage = {
    presentation?: PagePresentation;
    type: "material";
    content: {
        imageIds: string[];
        descriptionId: string;
    };
    questionSections: {
        titleId: string;
        questionId: string;
        required?: boolean;
    }[];
};

export type OverviewType = {
    type: "overview";
    content: {
        header: string[];
        content: string[][];
    };
    styling?: {
        titleColumn?: boolean;
        ratio?: number[];
    };
};

export type OverviewPage = {
    type: "overview";
    headerId: string[];
    contentId: string[][];
};

export type QuestionsType = {
    type: "questions";
    content: {
        columns: {
            label: string;
            questions: QuestionResponse[];
        }[];
    };
};

export type QuestionPage = {
    type: "questions";
    columns: {
        labelId?: string;
        labelIds?: string[];
        questions: {
            titleId?: string;
            questionId: string;
            required?: boolean;
        }[];
    }[];
};

export type NavbarType = {
    MainTitle: string;
    SubTitle: string[];
};

export type CourseContent = (QuestionsType | MaterialType | OverviewType) & {
    activeNavbarTitles: number[];
    secondaryTitle: string;
};

export type CoursePageRequest = {
    /** Hidden importer descriptions, never rendered as student body text. */
    contextTextIds?: string[];
    pageId?: string;
    pageIndex: number;
    /** `document` is a v2 page; the others come from the legacy mapper. */
    request: MaterialPage | OverviewPage | QuestionPage | DocumentPage;
    activeNavbarTitles: number[];
    secondaryTitle: string;
};

export type CourseNavigation =
    | {
          variant: "classic";
          mainTitle: string;
          sectionTitles: string[];
      }
    | {
          variant: "stepper";
          mainTitle: string;
      };

export type CourseDefinition = {
    id: string;
    code: string;
    title: string;
    pages: CoursePageRequest[];
    navigation: CourseNavigation;
};

export type CourseQuestionReview = {
    isCorrect: boolean;
    studentAnswer: string;
    correctAnswer: string;
    explanation: string;
};

export type CourseReviews = Record<string, AnswerReviewState>;
