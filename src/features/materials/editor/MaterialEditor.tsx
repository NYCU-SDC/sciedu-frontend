import {
    useCallback,
    useEffect,
    useMemo,
    useState,
    useSyncExternalStore,
} from "react";
import { Alert, Button, Group, Modal } from "@mantine/core";
import { useBlocker } from "react-router";
import { toast } from "sonner";
import { blockedReasonMessages } from "../../admin/courseLabels";
import type { EditorDocument } from "../types";
import { LIMITS } from "../validation";
import ConflictDialog from "./components/ConflictDialog";
import CopyDialog from "./components/CopyDialog";
import CourseInfoModal from "./components/CourseInfoModal";
import EditorCanvas from "./components/EditorCanvas";
import EditorHeader from "./components/EditorHeader";
import IssueDrawer from "./components/IssueDrawer";
import PageList from "./components/PageList";
import PropertiesPanel from "./components/PropertiesPanel";
import ReferencePicker from "./components/ReferencePicker";
import SaveAlerts from "./components/SaveAlerts";
import {
    EditorContext,
    type ConfirmRequest,
    type EditorContextValue,
} from "./EditorContext";
import { createLocalCopy } from "./services/localCopy";
import { restoreDraft } from "./services/localDraft";
import { releasePreviews } from "./services/materialImage";
import { createSaveQueue } from "./services/saveQueue";
import { createEditorStore } from "./state/editorStore";
import {
    editorIssues,
    findNode,
    findPage,
    savingIssues,
} from "./state/selectors";
import styles from "./MaterialEditor.module.css";

type Props = {
    /** Read once on mount. Remount with a new key to load another document. */
    document: EditorDocument;
    /** Owner of the local draft. Without it nothing is kept in the browser. */
    account?: string;
    onBack: () => void;
    onSaved?: () => void;
    /** Open the editor again with this version of the same course. */
    onReload?: (latest: EditorDocument) => void;
    onOpenCourse?: (courseId: string) => void;
};

function openEditor(
    loaded: EditorDocument,
    account: string | undefined,
    onSaved: (() => void) | undefined
) {
    const scope = account ? { account, courseId: loaded.id } : null;
    const draft = scope && restoreDraft(scope, loaded);
    const store = createEditorStore(loaded, draft?.state);
    const queue = createSaveQueue(store, {
        scope,
        pending: draft?.pending,
        latestRevision: loaded.revision,
        onSaved,
    });
    return { store, queue, restored: draft !== null };
}

export default function MaterialEditor({
    document: loaded,
    account,
    onBack,
    onSaved,
    onReload,
    onOpenCourse,
}: Props) {
    const [{ store, queue, restored }] = useState(() =>
        openEditor(loaded, account, onSaved)
    );
    const state = useSyncExternalStore(store.subscribe, store.getState);
    const [issuesOpen, setIssuesOpen] = useState(false);
    const [infoOpen, setInfoOpen] = useState(false);
    // The answer reference whose question picker is open.
    const [pickingFor, setPickingFor] = useState<string | null>(null);
    const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);

    const [conflictOpen, setConflictOpen] = useState(true);
    // Set while asking for the code and title of a copy of the local content.
    const [localCopy, setLocalCopy] = useState<ReturnType<
        typeof createLocalCopy
    > | null>(null);

    const { status, document, texts, questions, media, presetId, undo } = state;
    const issues = useMemo(
        () =>
            editorIssues({
                status,
                document,
                texts,
                questions,
                media,
                presetId,
            }),
        [status, document, texts, questions, media, presetId]
    );

    const run = useCallback<EditorContextValue["run"]>(
        (command) => store.apply(command(store.getState())),
        [store]
    );

    // The toast lives as long as the undo step, so 「復原」 always works. Each
    // step needs its own toast: sonner dismisses late and would hit a reused ID.
    useEffect(() => {
        if (!undo) return;
        const id = toast(undo.message, {
            duration: 6000,
            position: "bottom-center",
            action: {
                label: "復原",
                // An older toast can linger while it fades out.
                onClick: () => {
                    if (store.getState().undo === undo) store.undo();
                },
            },
        });
        return () => {
            toast.dismiss(id);
        };
    }, [undo, store]);

    useEffect(() => () => releasePreviews(store), [store]);

    useEffect(() => queue.start(), [queue]);
    useEffect(() => {
        if (restored)
            toast("已還原這台電腦上還沒儲存的變更", { id: "draft-restored" });
    }, [restored]);

    const dirty = document !== state.savedDocument || state.saving;
    const blocker = useBlocker(({ currentLocation, nextLocation }) => {
        const now = store.getState();
        return (
            (now.document !== now.savedDocument || now.saving) &&
            currentLocation.pathname !== nextLocation.pathname
        );
    });
    const leaving = blocker.state === "blocked";
    // Leaving saves at once and goes on by itself when that works.
    useEffect(() => {
        if (leaving) void queue.retry();
    }, [leaving, queue]);
    useEffect(() => {
        if (!dirty && blocker.state === "blocked") blocker.proceed();
    }, [dirty, blocker]);
    useEffect(() => {
        if (!dirty) return;
        const warn = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [dirty]);
    const kept = Boolean(account) && state.draftKept;

    const blocking = savingIssues(issues).length;
    const startLocalCopy = () => {
        setConflictOpen(false);
        if (blocking > 0) {
            toast.error(`請先修正 ${blocking} 個問題，才能另存副本`);
            setIssuesOpen(true);
            return;
        }
        const copy = createLocalCopy(store.getState());
        setLocalCopy(() => copy);
    };

    const context = useMemo<EditorContextValue>(
        () => ({ store, state, issues, run, confirm: setConfirming }),
        [store, state, issues, run]
    );

    const openPicker = () => setPickingFor(store.getState().selection.nodeId);
    const page = findPage(document, state.selection.pageId);
    const node = findNode(page, state.selection.nodeId);

    return (
        <EditorContext value={context}>
            <div className={styles.editor}>
                <EditorHeader
                    onBack={onBack}
                    onOpenInfo={() => setInfoOpen(true)}
                />
                <SaveAlerts
                    onRetry={() => void queue.retry()}
                    onResend={() => void queue.resendUnconfirmed()}
                    onResolveConflict={() => setConflictOpen(true)}
                />
                {state.readOnly && (
                    <Alert
                        color="yellow"
                        radius="lg"
                        title="這份教材目前只能檢視"
                        role="status"
                    >
                        <p className={styles.blocked}>
                            {state.blockedReason
                                ? blockedReasonMessages[state.blockedReason]
                                : "這份教材已被正式使用，不能直接編輯。"}
                            {dirty &&
                                "你還沒儲存的變更只留在這台電腦，可以另存成新的草稿。"}
                        </p>
                        {dirty ? (
                            <Button
                                size="xs"
                                variant="default"
                                onClick={startLocalCopy}
                            >
                                把我的版本另存副本
                            </Button>
                        ) : (
                            <Button
                                size="xs"
                                variant="default"
                                disabled
                                title="複製功能即將開放"
                            >
                                複製成新草稿
                            </Button>
                        )}
                    </Alert>
                )}
                {loaded.warnings?.map((warning) => (
                    <Alert key={warning.code} color="yellow" radius="lg">
                        {warning.message}
                    </Alert>
                ))}
                <div className={styles.body}>
                    <div className={styles.pages}>
                        <PageList />
                    </div>
                    <main className={styles.canvas}>
                        {page ? (
                            <EditorCanvas
                                page={page}
                                index={document.pages.indexOf(page)}
                                onOpenIssues={() => setIssuesOpen(true)}
                                onReferenceAdded={openPicker}
                            />
                        ) : (
                            <p className={styles.noPages}>
                                這份教材還沒有頁面，用左側的「新增頁面」開始。
                            </p>
                        )}
                    </main>
                    <aside className={styles.properties} aria-label="內容設定">
                        <PropertiesPanel onPickReferences={openPicker} />
                    </aside>
                </div>
            </div>
            <IssueDrawer
                opened={issuesOpen}
                onClose={() => setIssuesOpen(false)}
                onOpenInfo={() => setInfoOpen(true)}
            />
            {infoOpen && <CourseInfoModal onClose={() => setInfoOpen(false)} />}
            {page &&
                node?.kind === "answer-reference" &&
                node.id === pickingFor && (
                    <ReferencePicker
                        page={page}
                        node={node}
                        onClose={() => setPickingFor(null)}
                    />
                )}
            {state.saveProblem?.kind === "conflict" && conflictOpen && (
                <ConflictDialog
                    onClose={() => setConflictOpen(false)}
                    onSaveCopy={startLocalCopy}
                    onDiscard={(latest) => {
                        queue.discard();
                        onReload?.(latest);
                    }}
                />
            )}
            {localCopy && (
                <CopyDialog
                    title="把我的版本另存副本"
                    description="用你目前看到的內容建立一份新的草稿，原本的教材不會改變。"
                    initial={{
                        code: `${document.code}-copy`.slice(0, LIMITS.code),
                        title: `${document.title}（副本）`.slice(
                            0,
                            LIMITS.title
                        ),
                    }}
                    onClose={() => setLocalCopy(null)}
                    onCopy={async (input) => {
                        const { courseId, warnings } = await localCopy(input);
                        queue.discard();
                        warnings.forEach((message) => toast.warning(message));
                        onSaved?.();
                        onOpenCourse?.(courseId);
                    }}
                />
            )}
            <Modal
                opened={leaving}
                onClose={() => blocker.reset?.()}
                title="離開編輯器？"
                centered
                radius="lg"
            >
                <p>
                    {state.saving
                        ? "正在儲存變更，完成後會自動離開。"
                        : "有變更還沒有儲存到伺服器。"}
                    {kept
                        ? "變更會留在這台電腦，下次用同一個帳號開啟這份教材時會還原。"
                        : "現在離開會遺失這些變更。"}
                </p>
                <Group justify="flex-end" gap="sm" mt="md">
                    <Button variant="default" onClick={() => blocker.reset?.()}>
                        留在這裡
                    </Button>
                    <Button
                        color={kept ? undefined : "red"}
                        onClick={() => blocker.proceed?.()}
                    >
                        {kept ? "直接離開" : "不儲存，直接離開"}
                    </Button>
                </Group>
            </Modal>
            <Modal
                opened={confirming !== null}
                onClose={() => setConfirming(null)}
                title={confirming?.title}
                centered
                radius="lg"
            >
                {confirming?.body}
                <Group justify="flex-end" gap="sm" mt="md">
                    <Button
                        variant="default"
                        onClick={() => setConfirming(null)}
                    >
                        取消
                    </Button>
                    <Button
                        color="red"
                        onClick={() => {
                            confirming?.onConfirm();
                            setConfirming(null);
                        }}
                    >
                        {confirming?.confirmLabel}
                    </Button>
                </Group>
            </Modal>
        </EditorContext>
    );
}
