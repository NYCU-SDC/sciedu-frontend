import { Button, Card, Group, Title } from "@mantine/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router";

import { useDocumentTitle } from "../../../shared/hooks";
import { ApiError } from "../../../shared/utils/api";
import MaterialEditor from "../../materials/editor/MaterialEditor";
import { loadEditorDocument } from "../../materials/editor/services/editorRepository";
import { editorErrorMessages } from "../courseLabels";
import AdminLayout from "../components/AdminLayout";
import AdminPage from "../components/AdminPage";
import AdminPageHeader from "../components/AdminPageHeader";

import styles from "./ExperimentAdmin.module.css";
import courseStyles from "./CourseAdmin.module.css";

function editorErrorMessage(error: unknown): string {
    if (error instanceof ApiError)
        return editorErrorMessages[error.status] ?? error.message;
    return "教材載入失敗，請稍後再試。";
}

/** Entry point to the material editor: loads the document or explains why it cannot open. */
export default function CourseEditorPage() {
    const { courseId = "" } = useParams<{ courseId: string }>();
    const navigate = useNavigate();
    const queryClient = useQueryClient();
    const editorQuery = useQuery({
        queryKey: ["admin", "courses", courseId, "editor"],
        queryFn: () => loadEditorDocument(courseId),
        retry: false,
        // The editor owns the document while it is open and must start from the
        // server's copy each time, so never refetch under it or reuse a cache.
        staleTime: Infinity,
        gcTime: 0,
    });
    const doc = editorQuery.data;
    useDocumentTitle(doc ? `編輯教材：${doc.title}` : "編輯教材");

    // Not this page's own query: a refetch could replace the open editor.
    const refreshLists = () =>
        void queryClient.invalidateQueries({
            queryKey: ["admin", "courses"],
            predicate: ({ queryKey }) => !queryKey.includes("editor"),
        });

    const backToList = (
        <Button variant="default" onClick={() => navigate("/admin/courses")}>
            返回教材列表
        </Button>
    );

    let body;
    if (editorQuery.isPending) {
        body = <p className={styles.empty}>載入教材中⋯</p>;
    } else if (editorQuery.isError) {
        const status =
            editorQuery.error instanceof ApiError
                ? editorQuery.error.status
                : undefined;
        body = (
            <div className={courseStyles.editorState} data-status={status}>
                <Title order={2}>無法開啟教材</Title>
                <p role="alert">{editorErrorMessage(editorQuery.error)}</p>
                <Group gap="sm">
                    {backToList}
                    {status === 401 && (
                        <Button onClick={() => navigate("/login")}>
                            重新登入
                        </Button>
                    )}
                    {status === undefined || status >= 500 ? (
                        <Button onClick={() => editorQuery.refetch()}>
                            重試
                        </Button>
                    ) : null}
                </Group>
            </div>
        );
    } else {
        return (
            <MaterialEditor
                key={courseId}
                document={editorQuery.data}
                onBack={() => navigate("/admin/courses")}
                onSaved={refreshLists}
            />
        );
    }

    return (
        <AdminLayout>
            <AdminPage>
                <AdminPageHeader title="編輯教材" />
                <Card className={styles.card} radius="lg">
                    {body}
                </Card>
            </AdminPage>
        </AdminLayout>
    );
}
