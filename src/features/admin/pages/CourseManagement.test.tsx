// @vitest-environment jsdom

import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
    within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MantineProvider } from "@mantine/core";
import type { ReactElement } from "react";
import {
    createMemoryRouter,
    MemoryRouter,
    Route,
    RouterProvider,
    Routes,
    useLocation,
} from "react-router";
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";

import { theme } from "../../../mantineTheme";
import { ApiError } from "../../../shared/utils/api";
import { materialEditorResponse } from "../../materials/fixtures/materialEditorResponse";
import type { CourseListItem } from "../../materials/types";
import RequireAdminRole from "../components/RequireAdminRole";
import { fetchCurrentUser } from "../services/adminRepository";
import {
    createCourse,
    fetchEditorDocument,
    listCourses,
} from "../services/courseRepository";
import CourseEditorPage from "./CourseEditorPage";
import CourseListPage from "./CourseListPage";

vi.mock("../services/adminRepository", () => ({
    isAdminDemoMode: false,
    fetchCurrentUser: vi.fn(),
}));
vi.mock("../services/courseRepository", () => ({
    COURSE_PAGE_SIZE: 20,
    listCourses: vi.fn(),
    createCourse: vi.fn(),
    fetchEditorDocument: vi.fn(),
}));

const user = (roles: string[]) => ({
    id: "user-1",
    email: "admin@example.com",
    name: "管理員",
    roles,
    createdAt: "2026-09-01T00:00:00Z",
    updatedAt: "2026-09-01T00:00:00Z",
});

const course = (overrides: Partial<CourseListItem>): CourseListItem => ({
    id: "course-1",
    code: "GEN-01",
    title: "遺傳機制",
    status: "DRAFT",
    createdAt: "2026-09-01T00:00:00Z",
    updatedAt: "2026-09-02T00:00:00Z",
    editable: true,
    editBlockedReason: null,
    ...overrides,
});

const page = (items: CourseListItem[], extra = {}) => ({
    items,
    totalItems: items.length,
    totalPages: 1,
    currentPage: 1,
    pageSize: 20,
    hasNextPage: false,
    ...extra,
});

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
    window.HTMLElement.prototype.scrollIntoView = vi.fn();
    globalThis.ResizeObserver ??= class {
        observe() {}
        unobserve() {}
        disconnect() {}
    } as unknown as typeof ResizeObserver;
});

beforeEach(() => {
    vi.mocked(fetchCurrentUser).mockResolvedValue(user(["ADMIN"]) as never);
});
afterEach(() => {
    cleanup();
    vi.clearAllMocks();
});

function LocationProbe() {
    const location = useLocation();
    return <div data-testid="location">{location.pathname}</div>;
}

function renderAt(path: string, routes: Record<string, ReactElement>) {
    const queryClient = new QueryClient({
        defaultOptions: {
            queries: { retry: false },
            mutations: { retry: false },
        },
    });
    return render(
        <QueryClientProvider client={queryClient}>
            <MantineProvider theme={theme}>
                <MemoryRouter initialEntries={[path]}>
                    <Routes>
                        {Object.entries(routes).map(([routePath, element]) => (
                            <Route
                                key={routePath}
                                path={routePath}
                                element={
                                    <>
                                        {element}
                                        <LocationProbe />
                                    </>
                                }
                            />
                        ))}
                        <Route path="*" element={<LocationProbe />} />
                    </Routes>
                </MemoryRouter>
            </MantineProvider>
        </QueryClientProvider>
    );
}

const renderList = () =>
    renderAt("/admin/courses", { "/admin/courses": <CourseListPage /> });

describe("CourseListPage", () => {
    it("shows code, title, status, edit status, format and update time", async () => {
        vi.mocked(listCourses).mockResolvedValue(
            page([
                course({ description: "生物學・3 頁" }),
                course({
                    id: "course-2",
                    code: "ARG-01",
                    title: "論證",
                    status: "PUBLISHED",
                    editable: false,
                    editBlockedReason: "FORMALLY_USED",
                    presentation: materialEditorResponse.presentation,
                }),
                course({
                    id: "course-3",
                    code: "OLD-01",
                    title: "舊教材",
                    status: "ARCHIVED",
                    editable: false,
                    editBlockedReason: "LEGACY_USAGE_UNCONFIRMED",
                }),
            ])
        );
        renderList();

        expect(await screen.findByText("GEN-01")).toBeTruthy();
        expect(screen.getByText("生物學・3 頁").tagName).toBe("SMALL");
        expect(screen.getByText("共 3 份教材")).toBeTruthy();
        const rows = screen.getAllByRole("row").slice(1);
        const cells = rows.map((row) =>
            [...row.querySelectorAll("td")].map((td) => td.textContent)
        );
        expect(cells.map((row) => row[3])).toEqual([
            "可編輯",
            "已正式使用",
            "使用紀錄未確認",
        ]);
        expect(cells.map((row) => row[4])).toEqual(["舊版", "新版", "舊版"]);
        expect(cells.map((row) => row[2])).toEqual([
            "草稿",
            "已發布",
            "已封存",
        ]);
    });

    it("does not guess edit status or format when the backend omits the fields", async () => {
        const legacy: Partial<CourseListItem> = course({});
        delete legacy.editable;
        delete legacy.editBlockedReason;
        vi.mocked(listCourses).mockResolvedValue(
            page([legacy as CourseListItem])
        );
        renderList();
        await screen.findByText("GEN-01");
        expect(screen.queryByText("可編輯")).toBeNull();
        expect(screen.queryByText("舊版")).toBeNull();
        expect(screen.getAllByText("—")).toHaveLength(2);
    });

    it("sends one request after typing stops", async () => {
        vi.mocked(listCourses).mockResolvedValue(page([course({})]));
        renderList();
        await screen.findByText("GEN-01");
        vi.mocked(listCourses).mockClear();
        for (const value of ["G", "GE", "GEN"])
            fireEvent.change(screen.getByLabelText("搜尋教材代碼或名稱"), {
                target: { value },
            });
        await waitFor(() => expect(listCourses).toHaveBeenCalled());
        expect(listCourses).toHaveBeenCalledTimes(1);
        expect(listCourses).toHaveBeenCalledWith(
            expect.objectContaining({ search: "GEN", page: 1 })
        );
    });

    it("sends search and status to the backend and resets to page 1", async () => {
        vi.mocked(listCourses).mockResolvedValue(
            page([course({})], { totalPages: 3, totalItems: 41 })
        );
        renderList();
        await screen.findByText("GEN-01");

        fireEvent.click(screen.getByRole("button", { name: "下一頁" }));
        await waitFor(() =>
            expect(listCourses).toHaveBeenLastCalledWith(
                expect.objectContaining({ page: 2 })
            )
        );

        fireEvent.change(screen.getByLabelText("搜尋教材代碼或名稱"), {
            target: { value: "遺傳" },
        });
        await waitFor(() =>
            expect(listCourses).toHaveBeenLastCalledWith({
                page: 1,
                pageSize: 20,
                search: "遺傳",
                status: undefined,
            })
        );

        fireEvent.click(screen.getByRole("button", { name: "清除篩選" }));
        await waitFor(() =>
            expect(listCourses).toHaveBeenLastCalledWith(
                expect.objectContaining({ search: "", page: 1 })
            )
        );
    });

    it("shows the empty and error states", async () => {
        vi.mocked(listCourses).mockResolvedValueOnce(page([]));
        renderList();
        expect(await screen.findByText("找不到符合條件的教材")).toBeTruthy();
        cleanup();

        vi.mocked(listCourses).mockRejectedValueOnce(new Error("boom"));
        renderList();
        expect(await screen.findByText("教材列表載入失敗")).toBeTruthy();
    });

    it("opens the editor by click, Enter and Space", async () => {
        vi.mocked(listCourses).mockResolvedValue(page([course({})]));
        for (const open of [
            (row: HTMLElement) => fireEvent.click(row),
            (row: HTMLElement) => fireEvent.keyDown(row, { key: "Enter" }),
            (row: HTMLElement) => fireEvent.keyDown(row, { key: " " }),
        ]) {
            renderList();
            const row = (await screen.findByText("GEN-01")).closest("tr")!;
            open(row);
            expect(screen.getByTestId("location").textContent).toBe(
                "/admin/courses/course-1/edit"
            );
            cleanup();
        }
    });
});

describe("CreateCourseModal", () => {
    async function openModal() {
        vi.mocked(listCourses).mockResolvedValue(page([]));
        renderList();
        fireEvent.click(
            await screen.findByRole("button", { name: "新增教材" })
        );
        fireEvent.change(
            within(await screen.findByRole("dialog")).getByLabelText(
                /教材代碼/
            ),
            {
                target: { value: "GEN-01" },
            }
        );
        fireEvent.change(
            within(screen.getByRole("dialog")).getByLabelText(/教材名稱/),
            {
                target: { value: "遺傳" },
            }
        );
    }
    const submit = () =>
        fireEvent.click(screen.getByRole("button", { name: "建立並開始編輯" }));

    it("keeps the modal open and flags the code on a 409", async () => {
        vi.mocked(createCourse).mockRejectedValue(
            new ApiError("資料狀態已變更", 409)
        );
        await openModal();
        submit();
        expect(
            await screen.findByText("這個教材代碼已被使用，請換一個。")
        ).toBeTruthy();
        expect(screen.getByRole("dialog")).toBeTruthy();
    });

    it("does not call an idempotency conflict a duplicate code", async () => {
        vi.mocked(createCourse).mockRejectedValue(
            new ApiError("相同的操作正在處理中", 409, {
                type: "urn:sciedu:problem:REQUEST_IN_PROGRESS",
            })
        );
        await openModal();
        submit();
        expect(await screen.findByText("相同的操作正在處理中")).toBeTruthy();
        expect(
            screen.queryByText("這個教材代碼已被使用，請換一個。")
        ).toBeNull();
    });

    it("reuses the key on retry and starts a new key after editing", async () => {
        vi.mocked(createCourse).mockRejectedValue(new Error("network"));
        await openModal();
        submit();
        await screen.findByText("建立教材失敗，請稍後再試。");
        submit();
        await waitFor(() => expect(createCourse).toHaveBeenCalledTimes(2));
        const [first, second] = vi.mocked(createCourse).mock.calls;
        expect(second[1]).toBe(first[1]);

        fireEvent.change(
            within(screen.getByRole("dialog")).getByLabelText(/教材代碼/),
            {
                target: { value: "GEN-02" },
            }
        );
        submit();
        await waitFor(() => expect(createCourse).toHaveBeenCalledTimes(3));
        expect(vi.mocked(createCourse).mock.calls[2][1]).not.toBe(first[1]);
    });

    it("cannot be closed while the course is being created", async () => {
        let fail!: (error: Error) => void;
        vi.mocked(createCourse).mockReturnValue(
            new Promise((__, reject) => {
                fail = reject;
            })
        );
        await openModal();
        submit();

        const cancel = screen.getByRole("button", { name: "取消" });
        await waitFor(() => expect(cancel).toHaveProperty("disabled", true));
        const dialog = screen.getByRole("dialog");
        // No close button in the header while pending.
        expect(dialog.querySelector(".mantine-Modal-close")).toBeNull();
        fireEvent.keyDown(dialog, { key: "Escape" });
        fireEvent.click(document.querySelector(".mantine-Modal-inner")!);
        expect(screen.getByRole("dialog")).toBeTruthy();

        // After a failure the modal can be closed again.
        fail(new Error("network"));
        await screen.findByText("建立教材失敗，請稍後再試。");
        fireEvent.click(cancel);
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    });

    it("opens the editor for the new course", async () => {
        vi.mocked(createCourse).mockResolvedValue({
            ...course({ id: "new-course" }),
            revision: 1,
        });
        await openModal();
        submit();
        await waitFor(() =>
            expect(screen.getByTestId("location").textContent).toBe(
                "/admin/courses/new-course/edit"
            )
        );
        expect(createCourse).toHaveBeenCalledWith(
            { code: "GEN-01", title: "遺傳", description: "" },
            expect.any(String)
        );
    });
});

describe("CourseEditorPage", () => {
    const renderEditor = () =>
        renderAt("/admin/courses/course-1/edit", {
            "/admin/courses/:courseId/edit": <CourseEditorPage />,
            "/admin/courses": <p>列表</p>,
        });

    it.each([
        [401, "登入已過期，請重新登入後再開啟教材。"],
        [403, "你沒有權限編輯這份教材。"],
        [404, "找不到這份教材，可能已被刪除。"],
        [413, "這份教材內容太大，無法在編輯器中開啟，請聯絡管理員。"],
        [422, "這份教材目前無法在編輯器中開啟，請聯絡管理員。"],
    ])("shows a screen for %i", async (status, message) => {
        vi.mocked(fetchEditorDocument).mockRejectedValue(
            new ApiError("x", status)
        );
        renderEditor();
        expect((await screen.findByRole("alert")).textContent).toBe(message);
        fireEvent.click(screen.getByRole("button", { name: "返回教材列表" }));
        expect(screen.getByTestId("location").textContent).toBe(
            "/admin/courses"
        );
    });

    // The editor blocks navigation while unsaved, which needs a data router.
    const renderLoadedEditor = () =>
        render(
            <QueryClientProvider client={new QueryClient()}>
                <MantineProvider theme={theme}>
                    <RouterProvider
                        router={createMemoryRouter(
                            [
                                {
                                    path: "/admin/courses/:courseId/edit",
                                    element: <CourseEditorPage />,
                                },
                            ],
                            {
                                initialEntries: [
                                    "/admin/courses/course-1/edit",
                                ],
                            }
                        )}
                    />
                </MantineProvider>
            </QueryClientProvider>
        );

    it("uses editable and editBlockedReason, not status", async () => {
        vi.mocked(fetchEditorDocument).mockResolvedValue({
            ...materialEditorResponse,
            status: "DRAFT",
            editable: false,
            editBlockedReason: "FORMALLY_USED",
        });
        renderLoadedEditor();
        expect((await screen.findByRole("status")).textContent).toContain(
            "已在正式實驗中使用"
        );
        expect(
            screen.getByRole("button", { name: "複製成新草稿" })
        ).toHaveProperty("disabled", false);
        expect(screen.queryByRole("button", { name: "新增頁面" })).toBeNull();
    });

    it("opens an editable course even when it is published", async () => {
        vi.mocked(fetchEditorDocument).mockResolvedValue({
            ...materialEditorResponse,
            status: "PUBLISHED",
        });
        renderLoadedEditor();
        expect(
            await screen.findByRole("button", { name: "新增頁面" })
        ).toBeTruthy();
        expect(
            screen.queryByRole("button", { name: "複製成新草稿" })
        ).toBeNull();
    });
});

describe("course management access", () => {
    it.each([
        [["ADMIN"], true],
        [["EXPERIMENTER"], true],
        [["STUDENT"], false],
    ])("roles %j can use it: %s", async (roles, allowed) => {
        vi.mocked(fetchCurrentUser).mockResolvedValue(user(roles) as never);
        vi.mocked(listCourses).mockResolvedValue(page([]));
        renderAt("/admin/courses", {
            "/admin/courses": (
                <RequireAdminRole>
                    <CourseListPage />
                </RequireAdminRole>
            ),
        });
        if (allowed) expect(await screen.findByText("所有教材")).toBeTruthy();
        else
            expect(
                await screen.findByText("你沒有研究管理後台的使用權限")
            ).toBeTruthy();
    });

    it("enables the sidebar entry and marks it active", async () => {
        vi.mocked(listCourses).mockResolvedValue(page([]));
        renderList();
        const entry = await screen.findByRole("button", { name: "教材管理" });
        expect(entry).toHaveProperty("disabled", false);
        expect(entry.getAttribute("aria-current")).toBe("page");
    });
});
