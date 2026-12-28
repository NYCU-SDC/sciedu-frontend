import { useState } from "react";
import { Button, Modal } from "@mantine/core";
import { QueryClientProvider } from "@tanstack/react-query";
import { Eye, X } from "lucide-react";
import { toast } from "sonner";
import CoursePlayer from "../../../courses/player/CoursePlayer";
import { CoursePreviewContext } from "../../../courses/player/CoursePreviewContext";
import type { PreviewCourse } from "../services/previewCourse";
import styles from "./MaterialPreview.module.css";

type Props = {
    course: PreviewCourse;
    /** Index of the page the author is editing. */
    startIndex: number;
    onClose: () => void;
};

/** The student player over the editor, which keeps its state underneath. */
export default function MaterialPreview({
    course,
    startIndex,
    onClose,
}: Props) {
    // A new round starts the player again, without the earlier answers.
    const [{ round, start }, setRun] = useState({
        round: 0,
        start: startIndex,
    });
    return (
        <Modal
            opened
            onClose={onClose}
            fullScreen
            // Radix styles only apply inside the app's theme element.
            withinPortal={false}
            withCloseButton={false}
            closeOnEscape={false}
            transitionProps={{ duration: 0 }}
            padding={0}
            aria-label="學生視角預覽"
            classNames={{ content: styles.content, body: styles.body }}
        >
            <div className={styles.bar} role="status">
                <Eye size={16} aria-hidden="true" />
                <strong>預覽模式</strong>
                <span className={styles.note}>
                    這是學生會看到的畫面，包含還沒儲存的變更。作答和聊天都不會送出。
                </span>
                <Button
                    size="xs"
                    variant="default"
                    onClick={() => setRun({ round: round + 1, start: 0 })}
                >
                    從第 1 頁重新開始
                </Button>
                <Button
                    size="xs"
                    leftSection={<X size={14} aria-hidden="true" />}
                    onClick={onClose}
                >
                    關閉預覽
                </Button>
            </div>
            <QueryClientProvider client={course.client}>
                <CoursePreviewContext
                    value={{ startIndex: start, mediaUrl: course.mediaUrl }}
                >
                    <CoursePlayer
                        key={round}
                        definition={course.definition}
                        onComplete={() =>
                            toast.info(
                                "這是最後一頁。學生完成後會看到教材總結。",
                                { id: "preview-end" }
                            )
                        }
                    />
                </CoursePreviewContext>
            </QueryClientProvider>
        </Modal>
    );
}
