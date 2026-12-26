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
import CourseInfoModal from "./components/CourseInfoModal";
import EditorCanvas from "./components/EditorCanvas";
import EditorHeader from "./components/EditorHeader";
import IssueDrawer from "./components/IssueDrawer";
import PageList from "./components/PageList";
import PropertiesPanel from "./components/PropertiesPanel";
import ReferencePicker from "./components/ReferencePicker";
import {
    EditorContext,
    type ConfirmRequest,
    type EditorContextValue,
} from "./EditorContext";
import { releasePreviews } from "./services/materialImage";
import { createSaver } from "./services/saveMaterial";
import { createEditorStore } from "./state/editorStore";
import { editorIssues, findNode, findPage } from "./state/selectors";
import styles from "./MaterialEditor.module.css";

type Props = {
    /** Read once on mount. Remount with a new key to load another document. */
    document: EditorDocument;
    onBack: () => void;
    onSaved?: () => void;
};

export default function MaterialEditor({
    document: loaded,
    onBack,
    onSaved,
}: Props) {
    const [store] = useState(() => createEditorStore(loaded));
    const [save] = useState(() => createSaver(store));
    const state = useSyncExternalStore(store.subscribe, store.getState);
    const [issuesOpen, setIssuesOpen] = useState(false);
    const [infoOpen, setInfoOpen] = useState(false);
    // The answer reference whose question picker is open.
    const [pickingFor, setPickingFor] = useState<string | null>(null);
    const [confirming, setConfirming] = useState<ConfirmRequest | null>(null);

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

    const dirty = document !== state.savedDocument || state.saving;
    const blocker = useBlocker(
        ({ currentLocation, nextLocation }) =>
            dirty && currentLocation.pathname !== nextLocation.pathname
    );
    useEffect(() => {
        if (!dirty) return;
        const warn = (event: BeforeUnloadEvent) => event.preventDefault();
        window.addEventListener("beforeunload", warn);
        return () => window.removeEventListener("beforeunload", warn);
    }, [dirty]);

    const saveNow = async () => {
        const result = await save();
        if (result === "blocked") setIssuesOpen(true);
        if (result === "saved") onSaved?.();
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
                    onSave={() => void saveNow()}
                />
                {state.saveError && (
                    <Alert
                        color="red"
                        radius="lg"
                        title="儲存失敗"
                        role="alert"
                    >
                        {state.saveError}
                    </Alert>
                )}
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
                                : "這份教材目前不能編輯。"}
                        </p>
                        <Button
                            size="xs"
                            variant="default"
                            disabled
                            title="複製功能即將開放"
                        >
                            複製成新草稿
                        </Button>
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
            <Modal
                opened={blocker.state === "blocked"}
                onClose={() => blocker.reset?.()}
                title="離開編輯器？"
                centered
                radius="lg"
            >
                <p>有變更還沒有儲存到伺服器，離開後會遺失這些變更。</p>
                <Group justify="flex-end" gap="sm" mt="md">
                    <Button variant="default" onClick={() => blocker.reset?.()}>
                        留在這裡
                    </Button>
                    <Button color="red" onClick={() => blocker.proceed?.()}>
                        不儲存，直接離開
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
