import { Alert, Button } from "@mantine/core";
import { useEditor } from "../EditorContext";
import styles from "./SaveAlerts.module.css";

type Props = {
    onRetry: () => void;
    onResend: () => void;
    onResolveConflict: () => void;
};

/** Save problems that need the author. Automatic retries only show in the header. */
export default function SaveAlerts({
    onRetry,
    onResend,
    onResolveConflict,
}: Props) {
    const { state } = useEditor();
    const problem = state.saveProblem;
    return (
        <>
            {problem?.kind === "rejected" && (
                <Alert color="red" radius="lg" title="儲存失敗" role="alert">
                    <p className={styles.text}>{problem.message}</p>
                    <Button size="xs" variant="default" onClick={onRetry}>
                        重試
                    </Button>
                </Alert>
            )}
            {problem?.kind === "conflict" && (
                <Alert
                    color="red"
                    radius="lg"
                    title="教材已被其他人修改"
                    role="alert"
                >
                    <p className={styles.text}>
                        自動儲存已暫停，之後的變更只留在這台電腦。
                    </p>
                    <Button
                        size="xs"
                        variant="default"
                        onClick={onResolveConflict}
                    >
                        比較並處理
                    </Button>
                </Alert>
            )}
            {problem?.kind === "unconfirmed" && (
                <Alert
                    color="yellow"
                    radius="lg"
                    title="需要確認上次的儲存結果"
                    role="alert"
                >
                    <p className={styles.text}>
                        有內容在超過 24
                        小時前送出，但沒有收到伺服器的回應，所以自動儲存先暫停。重新送出最多只會多留下一份沒有用到的文字或題目，不會影響教材內容。
                    </p>
                    <Button size="xs" variant="default" onClick={onResend}>
                        重新送出並繼續儲存
                    </Button>
                </Alert>
            )}
            {!state.draftKept && (
                <Alert
                    color="yellow"
                    radius="lg"
                    title="這台電腦無法保留未儲存的內容"
                    role="alert"
                >
                    瀏覽器的儲存空間不足或已停用。離開前請確認上方顯示「已儲存至伺服器」。
                </Alert>
            )}
        </>
    );
}
