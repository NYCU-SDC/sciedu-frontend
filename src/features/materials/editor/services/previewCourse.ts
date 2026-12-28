import { QueryClient } from "@tanstack/react-query";
import type {
    CourseDefinition,
    QuestionResponse,
} from "../../../courses/genetics/types/types";
import { COURSE_NAVIGATION } from "../../../courses/genetics/services/courseNavigation";
import { toDocumentDefinitionPages } from "../../../courses/genetics/services/fetchCourseDefinition";
import type { EditorState } from "../state/editorState";
import { imageSource } from "./materialImage";

export type PreviewCourse = {
    definition: CourseDefinition;
    /** Holds the texts and questions on screen, saved or not. */
    client: QueryClient;
    mediaUrl: (mediaId: string) => string;
};

/**
 * The course as students would get it if the current content were published.
 * Throws when a page refers to something that does not exist.
 */
export function createPreviewCourse({
    courseId,
    document,
    texts,
    questions,
    media,
}: EditorState): PreviewCourse {
    const client = new QueryClient({
        defaultOptions: {
            queries: { staleTime: Infinity, gcTime: Infinity, retry: false },
        },
    });
    for (const [id, content] of Object.entries(texts))
        client.setQueryData(["content", "text", id], { content });
    for (const [id, { type, content, options = [] }] of Object.entries(
        questions
    ))
        client.setQueryData<QuestionResponse>(["question", id], {
            id,
            type,
            content,
            options,
        });

    return {
        client,
        mediaUrl: (id) => imageSource(id, media[id]),
        definition: {
            id: courseId,
            code: document.code,
            title: document.title,
            navigation: COURSE_NAVIGATION,
            pages: toDocumentDefinitionPages(document.pages),
        },
    };
}
