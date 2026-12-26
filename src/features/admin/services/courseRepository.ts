import { api } from "../../../shared/utils/api";
import type {
    CourseListItem,
    CourseStatus,
    EditorDocument,
    Revision,
    Warning,
} from "../../materials/types";
import { demoCourses } from "../data/demoAdminData";
import type { PaginatedResponse } from "../types";
import { isAdminDemoMode } from "./adminRepository";

export const COURSE_PAGE_SIZE = 20;

export type CourseListParams = {
    page?: number;
    pageSize?: number;
    status?: CourseStatus;
    search?: string;
};

export type CreateCourseInput = {
    code: string;
    title: string;
    description?: string;
};

export type CourseWriteResult = Omit<
    CourseListItem,
    "editable" | "editBlockedReason"
> & {
    revision: Revision;
    warnings?: Warning[];
};

function demoCourseList(
    params: CourseListParams
): PaginatedResponse<CourseListItem> {
    const query = params.search?.trim().toLocaleLowerCase("zh-Hant") ?? "";
    const items: CourseListItem[] = demoCourses
        .map(({ course }) => ({
            ...course,
            editable: true,
            editBlockedReason: null,
        }))
        .filter(
            (course) =>
                (!params.status || course.status === params.status) &&
                (!query ||
                    `${course.code} ${course.title}`
                        .toLocaleLowerCase("zh-Hant")
                        .includes(query))
        );
    const pageSize = params.pageSize ?? COURSE_PAGE_SIZE;
    const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
    const currentPage = Math.min(params.page ?? 1, totalPages);
    return {
        items: items.slice(
            (currentPage - 1) * pageSize,
            currentPage * pageSize
        ),
        totalPages,
        totalItems: items.length,
        currentPage,
        pageSize,
        hasNextPage: currentPage < totalPages,
    };
}

/** GET /api/courses — search and status are filtered by the backend. */
export async function listCourses(
    params: CourseListParams = {}
): Promise<PaginatedResponse<CourseListItem>> {
    if (isAdminDemoMode) return demoCourseList(params);
    const query = new URLSearchParams({
        page: String(params.page ?? 1),
        pageSize: String(params.pageSize ?? COURSE_PAGE_SIZE),
    });
    if (params.status) query.set("status", params.status);
    const search = params.search?.trim();
    if (search) query.set("search", search);
    return api<PaginatedResponse<CourseListItem>>(`/api/courses?${query}`);
}

/** POST /api/courses — one idempotency key per logical create. */
export function createCourse(
    input: CreateCourseInput,
    idempotencyKey: string
): Promise<CourseWriteResult> {
    const description = input.description?.trim();
    return api<CourseWriteResult>("/api/courses", {
        method: "POST",
        idempotencyKey,
        body: JSON.stringify({
            code: input.code.trim(),
            title: input.title.trim(),
            ...(description ? { description } : {}),
        }),
    });
}

/** GET /api/courses/{id}/editor — the source of truth for editability. */
export function fetchEditorDocument(courseId: string): Promise<EditorDocument> {
    return api<EditorDocument>(`/api/courses/${courseId}/editor`);
}
