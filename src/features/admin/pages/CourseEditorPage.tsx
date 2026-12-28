import { Alert, Button, Card, Group, Title } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { useNavigate, useParams } from "react-router";

import { useDocumentTitle } from "../../../shared/hooks";
import { ApiError } from "../../../shared/utils/api";
import { blockedReasonMessages, editorErrorMessages } from "../courseLabels";
import AdminLayout from "../components/AdminLayout";
import AdminPage from "../components/AdminPage";
import AdminPageHeader from "../components/AdminPageHeader";
import { fetchEditorDocument } from "../services/courseRepository";

import styles from "./ExperimentAdmin.module.css";
import courseStyles from "./CourseAdmin.module.css";

function editorErrorMessage(error: unknown): string {
    if (error instanceof ApiError)
        return editorErrorMessages[error.status] ?? error.message;
    return "教材載入失敗，請稍後再試。";
}

/** Entry point to the material editor: decides from editor GET whether editing is allowed. */
export default function CourseEditorPage() {
    const { courseId = "" } = useParams<{ courseId: string }>();
    const navigate = useNavigate();
    const editorQuery = useQuery({
        queryKey: ["admin", "courses", courseId, "editor"],
        queryFn: () => fetchEditorDocument(courseId),
        retry: false,
    });
    const doc = editorQuery.data;
    useDocumentTitle(doc ? `編輯教材：${doc.title}` : "編輯教材");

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
    } else if (!doc!.editable) {
        body = (
            <div className={courseStyles.editorState}>
                <Title order={2}>{doc!.title}</Title>
                <p role="status">
                    {doc!.editBlockedReason
                        ? blockedReasonMessages[doc!.editBlockedReason]
                        : "這份教材目前不能編輯。"}
                </p>
                <Group gap="sm">
                    {backToList}
                    <Button disabled title="複製功能即將開放（SCIEDU-159）">
                        複製成新草稿
                    </Button>
                </Group>
            </div>
        );
    } else {
        body = (
            <div className={courseStyles.editorState}>
                <Title order={2}>{doc!.title}</Title>
                <p>
                    代碼 {doc!.code}・版本 {doc!.revision}・共{" "}
                    {doc!.pages.length} 頁
                </p>
                {doc!.warnings?.map((warning) => (
                    <Alert key={warning.code} color="yellow" mb="sm">
                        {warning.message}
                    </Alert>
                ))}
                <p role="status">
                    教材編輯器開發中，之後會在這裡編輯頁面內容。
                </p>
                <Group gap="sm">{backToList}</Group>
            </div>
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
