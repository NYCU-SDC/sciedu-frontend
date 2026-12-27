import { api, ApiError } from "../../../shared/utils/api";
import type {
    CourseListItem,
    CoursePresentation,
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

const demoCourseItems: CourseListItem[] = demoCourses.map(({ course }) => ({
    ...course,
    editable: true,
    editBlockedReason: null,
}));

const demoPresentation: CoursePresentation = {
    version: 2,
    profile: "general",
    navigation: "stepper",
    chatAppearance: null,
};

function demoCreateCourse(input: CreateCourseInput): CourseWriteResult {
    if (demoCourseItems.some(({ code }) => code === input.code))
        throw new ApiError("教材代碼已被使用", 409);
    const now = new Date().toISOString();
    const course = {
        ...input,
        id: crypto.randomUUID(),
        status: "DRAFT" as const,
        revision: 1,
        presentation: demoPresentation,
        createdAt: now,
        updatedAt: now,
    };
    demoCourseItems.unshift({
        ...course,
        editable: true,
        editBlockedReason: null,
    });
    return course;
}

function demoEditorDocument(courseId: string): EditorDocument {
    const course = demoCourseItems.find(({ id }) => id === courseId);
    if (!course) throw new ApiError("找不到教材", 404);
    return {
        ...course,
        schemaVersion: 2,
        revision: course.revision ?? 1,
        presentation: course.presentation ?? demoPresentation,
        preset: { selection: "UNSELECTED", presetId: null, availability: null },
        pages: [],
        resources: { texts: [], questions: [], media: [] },
    };
}

function demoCourseList(
    params: CourseListParams
): PaginatedResponse<CourseListItem> {
    const query = params.search?.trim().toLocaleLowerCase("zh-Hant") ?? "";
    const items = demoCourseItems.filter(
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
export async function createCourse(
    input: CreateCourseInput,
    idempotencyKey: string
): Promise<CourseWriteResult> {
    const description = input.description?.trim();
    const body: CreateCourseInput = {
        code: input.code.trim(),
        title: input.title.trim(),
        ...(description ? { description } : {}),
    };
    if (isAdminDemoMode) return demoCreateCourse(body);
    return api<CourseWriteResult>("/api/courses", {
        method: "POST",
        idempotencyKey,
        body: JSON.stringify(body),
    });
}

/** GET /api/courses/{id}/editor — the source of truth for editability. */
export async function fetchEditorDocument(
    courseId: string
): Promise<EditorDocument> {
    if (isAdminDemoMode) return demoEditorDocument(courseId);
    return api<EditorDocument>(`/api/courses/${courseId}/editor`);
}
