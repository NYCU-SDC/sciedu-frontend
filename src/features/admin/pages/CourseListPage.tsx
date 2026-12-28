import { useState } from "react";
import {
    Badge,
    Button,
    Card,
    Group,
    Select,
    Table,
    TextInput,
    Title,
} from "@mantine/core";
import { useDebouncedCallback } from "@mantine/hooks";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus, Search } from "lucide-react";
import { useNavigate } from "react-router";

import { useDocumentTitle } from "../../../shared/hooks";
import { isV2Course } from "../../materials/document";
import type { CourseListItem, CourseStatus } from "../../materials/types";
import AdminLayout from "../components/AdminLayout";
import AdminPage from "../components/AdminPage";
import AdminPageHeader from "../components/AdminPageHeader";
import CreateCourseModal from "../components/CreateCourseModal";
import { editStatusLabels } from "../courseLabels";
import { courseStatusLabels, formatShortDateTime } from "../formatters";
import { COURSE_PAGE_SIZE, listCourses } from "../services/courseRepository";

import styles from "./ExperimentAdmin.module.css";
import courseStyles from "./CourseAdmin.module.css";

const statusColors: Record<CourseStatus, string> = {
    DRAFT: "gray",
    PUBLISHED: "teal",
    ARCHIVED: "dark",
};

const SEARCH_DEBOUNCE_MS = 300;

/** Only an explicit null means editable; a backend may not send it yet. */
function editStatus(course: CourseListItem) {
    if (course.editBlockedReason === undefined) return "—";
    return editStatusLabels[course.editBlockedReason ?? "EDITABLE"];
}

/**
 * Legacy courses have no presentation, but neither does any course from a
 * backend without v2 support. That backend also omits editBlockedReason.
 */
function courseFormat(course: CourseListItem) {
    if (isV2Course(course)) return "新版";
    return course.editBlockedReason === undefined ? "—" : "舊版";
}

export default function CourseListPage() {
    useDocumentTitle("教材管理");
    const navigate = useNavigate();
    const [searchInput, setSearchInput] = useState("");
    const [search, setSearch] = useState("");
    const [status, setStatus] = useState<CourseStatus | null>(null);
    const [page, setPage] = useState(1);
    const [creating, setCreating] = useState(false);
    const applySearch = useDebouncedCallback((value: string) => {
        setSearch(value);
        setPage(1);
    }, SEARCH_DEBOUNCE_MS);

    const coursesQuery = useQuery({
        queryKey: ["admin", "courses", "list", search.trim(), status, page],
        queryFn: () =>
            listCourses({
                page,
                pageSize: COURSE_PAGE_SIZE,
                search,
                status: status ?? undefined,
            }),
        placeholderData: keepPreviousData,
    });

    const courses = coursesQuery.data?.items ?? [];
    const totalItems = coursesQuery.data?.totalItems ?? 0;
    const totalPages = Math.max(1, coursesQuery.data?.totalPages ?? 1);
    const currentPage = coursesQuery.data?.currentPage ?? page;
    const openCourse = (course: CourseListItem) =>
        navigate(`/admin/courses/${course.id}/edit`);

    return (
        <AdminLayout>
            <AdminPage>
                <AdminPageHeader
                    title="教材管理"
                    actions={
                        <Button
                            leftSection={<Plus size={18} aria-hidden="true" />}
                            onClick={() => setCreating(true)}
                        >
                            新增教材
                        </Button>
                    }
                />

                <section className={styles.listIntro}>
                    <div>
                        <Title order={2}>所有教材</Title>
                        <p className={styles.muted}>
                            建立與編輯教材。已在正式實驗中使用的教材不能直接編輯，需要複製成新草稿。
                        </p>
                    </div>
                </section>

                <Card
                    className={`${styles.card} ${styles.filters} ${courseStyles.filters}`}
                    radius="lg"
                >
                    <TextInput
                        type="search"
                        aria-label="搜尋教材代碼或名稱"
                        placeholder="搜尋教材代碼或名稱"
                        maxLength={200}
                        value={searchInput}
                        onChange={(event) => {
                            setSearchInput(event.currentTarget.value);
                            applySearch(event.currentTarget.value);
                        }}
                        leftSection={<Search size={16} aria-hidden="true" />}
                    />
                    <Select
                        aria-label="篩選教材狀態"
                        placeholder="全部狀態"
                        clearable
                        value={status}
                        onChange={(value) => {
                            setStatus(value as CourseStatus | null);
                            setPage(1);
                        }}
                        data={Object.entries(courseStatusLabels).map(
                            ([value, label]) => ({ value, label })
                        )}
                    />
                    <Button
                        variant="subtle"
                        onClick={() => {
                            applySearch.cancel();
                            setSearchInput("");
                            setSearch("");
                            setStatus(null);
                            setPage(1);
                        }}
                    >
                        清除篩選
                    </Button>
                </Card>

                <Card
                    className={`${styles.card} ${styles.tableCard}`}
                    radius="lg"
                >
                    <div className={styles.tableTop}>
                        <strong>共 {totalItems} 份教材</strong>
                    </div>
                    {coursesQuery.isPending ? (
                        <p className={styles.empty}>載入教材中⋯</p>
                    ) : coursesQuery.isError ? (
                        <p className={styles.empty}>教材列表載入失敗</p>
                    ) : courses.length === 0 ? (
                        <p className={styles.empty}>找不到符合條件的教材</p>
                    ) : (
                        <div className={styles.tableScroll}>
                            <Table
                                className={styles.table}
                                horizontalSpacing="lg"
                                verticalSpacing="md"
                                highlightOnHover
                            >
                                <Table.Thead>
                                    <Table.Tr>
                                        <Table.Th>代碼</Table.Th>
                                        <Table.Th>名稱</Table.Th>
                                        <Table.Th>狀態</Table.Th>
                                        <Table.Th>編輯狀態</Table.Th>
                                        <Table.Th>格式</Table.Th>
                                        <Table.Th>最後更新</Table.Th>
                                    </Table.Tr>
                                </Table.Thead>
                                <Table.Tbody>
                                    {courses.map((course) => (
                                        <Table.Tr
                                            key={course.id}
                                            className={styles.clickableRow}
                                            tabIndex={0}
                                            onClick={() => openCourse(course)}
                                            onKeyDown={(event) => {
                                                if (
                                                    event.key === "Enter" ||
                                                    event.key === " "
                                                ) {
                                                    event.preventDefault();
                                                    openCourse(course);
                                                }
                                            }}
                                        >
                                            <Table.Td>{course.code}</Table.Td>
                                            <Table.Td
                                                className={
                                                    styles.experimentName
                                                }
                                            >
                                                {course.title}
                                                {course.description && (
                                                    <small
                                                        className={
                                                            courseStyles.description
                                                        }
                                                    >
                                                        {course.description}
                                                    </small>
                                                )}
                                            </Table.Td>
                                            <Table.Td>
                                                <Badge
                                                    className={
                                                        styles.statusBadge
                                                    }
                                                    color={
                                                        statusColors[
                                                            course.status
                                                        ]
                                                    }
                                                    variant="light"
                                                >
                                                    {
                                                        courseStatusLabels[
                                                            course.status
                                                        ]
                                                    }
                                                </Badge>
                                            </Table.Td>
                                            <Table.Td>
                                                {editStatus(course)}
                                            </Table.Td>
                                            <Table.Td>
                                                {courseFormat(course)}
                                            </Table.Td>
                                            <Table.Td>
                                                {formatShortDateTime(
                                                    course.updatedAt
                                                )}
                                            </Table.Td>
                                        </Table.Tr>
                                    ))}
                                </Table.Tbody>
                            </Table>
                        </div>
                    )}
                    <footer className={styles.tableFooter}>
                        <span>
                            顯示 {courses.length} 筆資料，共 {totalItems} 筆
                        </span>
                        <Group gap="xs">
                            <Button
                                variant="default"
                                size="xs"
                                aria-label="上一頁"
                                disabled={
                                    currentPage <= 1 || coursesQuery.isFetching
                                }
                                onClick={() => setPage(currentPage - 1)}
                            >
                                ←
                            </Button>
                            <span>
                                {currentPage} / {totalPages}
                            </span>
                            <Button
                                variant="default"
                                size="xs"
                                aria-label="下一頁"
                                disabled={
                                    currentPage >= totalPages ||
                                    coursesQuery.isFetching
                                }
                                onClick={() => setPage(currentPage + 1)}
                            >
                                →
                            </Button>
                        </Group>
                    </footer>
                </Card>
                {creating && (
                    <CreateCourseModal onClose={() => setCreating(false)} />
                )}
            </AdminPage>
        </AdminLayout>
    );
}
