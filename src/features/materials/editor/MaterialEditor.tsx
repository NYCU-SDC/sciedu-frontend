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
import type { EditorDocument, Warning } from "../types";
import { LIMITS } from "../validation";
import ConflictDialog from "./components/ConflictDialog";
import CopyDialog from "./components/CopyDialog";
import CourseInfoModal from "./components/CourseInfoModal";
import EditorCanvas from "./components/EditorCanvas";
import EditorHeader from "./components/EditorHeader";
import IssueDrawer from "./components/IssueDrawer";
import MaterialPreview from "./components/MaterialPreview";
import PageList from "./components/PageList";
import PublishDialog from "./components/PublishDialog";
import PropertiesPanel from "./components/PropertiesPanel";
import ReferencePicker from "./components/ReferencePicker";
import SaveAlerts from "./components/SaveAlerts";
import {
    EditorContext,
    type ConfirmRequest,
    type EditorContextValue,
} from "./EditorContext";
import { ApiError } from "../../../shared/utils/api";
import { warningMessage } from "../warnings";
import { copyCourse, loadEditorDocument } from "./services/editorRepository";
import {
    createLocalCopy,
    type CopyInput,
    type CopyResult,
} from "./services/localCopy";
import {
    createPreviewCourse,
    type PreviewCourse,
} from "./services/previewCourse";
import { createRequestKeys } from "./services/requestKeys";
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

type CopyRequest = {
    title: string;
    description: string;
    copy: (input: CopyInput) => Promise<CopyResult>;
};

const isRevisionConflict = (error: unknown) =>
    error instanceof ApiError &&
    error.type === "urn:sciedu:problem:REVISION_CONFLICT";

/** Stays until closed: the editor of the copy does not show it again. */
const showWarning = (warning: Warning) =>
    toast.warning(warningMessage(warning), {
        duration: Infinity,
        closeButton: true,
    });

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
    // Naming an action also explains that these issues prevent it.
    const [issuesOpen, setIssuesOpen] = useState<boolean | "發布" | "預覽">(
        false
    );
    const [preview, setPreview] = useState<PreviewCourse | null>(null);
    const previewing = preview !== null;
    const [publishOpen, setPublishOpen] = useState(false);
    const [infoOpen, setInfoOpen] = useState(false);
    // The answer reference whose question picker is open.
    const [pickingFor, setPickingFor] = useState<string | null>(null);
    const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);

    const [conflictOpen, setConflictOpen] = useState(true);
    const [copying, setCopying] = useState<CopyRequest | null>(null);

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
        // Hidden during a preview, where it would cover the student's buttons.
        if (!undo || previewing) return;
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
    }, [undo, store, previewing]);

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
        setCopying({
            title: "把我的版本另存副本",
            description:
                "用你目前看到的內容建立一份新的草稿，原本的教材不會改變。",
            copy: createLocalCopy(store.getState()),
        });
    };
    const startCopy = () => {
        const keyFor = createRequestKeys();
        setCopying({
            title: "複製成新草稿",
            description:
                "建立一份內容相同、可以編輯的草稿。原本的教材和正在使用它的實驗都不會改變。",
            async copy(input) {
                const request = {
                    expectedSourceRevision: store.getState().revision,
                    ...input,
                };
                const { id, warnings = [] } = await copyCourse(
                    store.getState().courseId,
                    request,
                    keyFor(request)
                );
                return { courseId: id, warnings };
            },
        });
    };

    /** The course changed on the server while nothing here was unsaved. */
    const showLatest = async (message: string) => {
        try {
            const latest = await loadEditorDocument(store.getState().courseId);
            toast.info(message);
            onReload?.(latest);
        } catch {
            toast.error("教材已有新的版本，但目前讀取不到，請重新整理頁面。");
        }
    };

    /** Forget local changes only once the server's version is here. */
    const discardChanges = async () => {
        try {
            const latest = await loadEditorDocument(store.getState().courseId);
            queue.discard();
            onReload?.(latest);
        } catch {
            toast.error("目前讀取不到伺服器上的教材，你的變更還保留著。");
        }
    };

    const startPreview = () => {
        try {
            setPreview(createPreviewCourse(store.getState()));
        } catch {
            // A broken reference; the issue list says which one.
            setIssuesOpen("預覽");
        }
    };

    const startPublishing = () => {
        if (issues.length > 0) setIssuesOpen("發布");
        else setPublishOpen(true);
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
                    onPreview={startPreview}
                    onPublish={startPublishing}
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
                            <Group gap="xs">
                                <Button
                                    size="xs"
                                    variant="default"
                                    onClick={startLocalCopy}
                                >
                                    把我的版本另存副本
                                </Button>
                                <Button
                                    size="xs"
                                    variant="subtle"
                                    color="red"
                                    onClick={() =>
                                        setConfirming({
                                            title: "捨棄你的變更？",
                                            body: "還沒儲存的變更會從這台電腦刪除，無法復原。之後會顯示伺服器上的版本。",
                                            confirmLabel: "捨棄變更",
                                            onConfirm: () =>
                                                void discardChanges(),
                                        })
                                    }
                                >
                                    捨棄我的變更
                                </Button>
                            </Group>
                        ) : (
                            <Button
                                size="xs"
                                variant="default"
                                onClick={startCopy}
                            >
                                複製成新草稿
                            </Button>
                        )}
                    </Alert>
                )}
                {loaded.warnings?.map((warning) => (
                    <Alert key={warning.code} color="yellow" radius="lg">
                        {warningMessage(warning)}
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
                opened={issuesOpen !== false}
                blocked={
                    typeof issuesOpen === "string" ? issuesOpen : undefined
                }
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
            {preview && (
                <MaterialPreview
                    course={preview}
                    startIndex={page ? document.pages.indexOf(page) : 0}
                    onClose={() => setPreview(null)}
                />
            )}
            {publishOpen && (
                <PublishDialog
                    onPublish={queue.publish}
                    onConflict={() => {
                        setPublishOpen(false);
                        void showLatest(
                            "教材剛有新的版本，已重新載入。請確認內容後再發布。"
                        );
                    }}
                    onClose={() => {
                        setPublishOpen(false);
                        // Finds out about a publish request without an answer.
                        void queue.retry();
                    }}
                />
            )}
            {copying && (
                <CopyDialog
                    title={copying.title}
                    description={copying.description}
                    initial={{
                        code: `${document.code}-copy`.slice(0, LIMITS.code),
                        title: `${document.title}（副本）`.slice(
                            0,
                            LIMITS.title
                        ),
                    }}
                    onClose={() => setCopying(null)}
                    onCopy={async (input) => {
                        let result: CopyResult;
                        try {
                            result = await copying.copy(input);
                        } catch (error) {
                            if (!isRevisionConflict(error)) throw error;
                            setCopying(null);
                            await showLatest(
                                "教材剛有新的版本，已重新載入。請確認內容後再複製。"
                            );
                            return;
                        }
                        queue.discard();
                        result.warnings.forEach(showWarning);
                        onSaved?.();
                        onOpenCourse?.(result.courseId);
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
