import { ApiError } from "../../../../shared/utils/api";
import { Sparkles, RefreshCcw } from "lucide-react";
import ChatRecovery from "../../../chat/components/ChatRecovery";
import Thread from "../../../chat/components/Thread";
import Composer from "../../../chat/components/Composer";
import type { CourseChatController } from "./useCourseChatController";
import styles from "./CourseChat.module.css";

type Props = {
    controller: CourseChatController;
    hint?: string;
};

export default function CourseChat({ controller, hint }: Props) {
    const {
        chat,
        title,
        handleRecover,
        startupUncertain,
        messages,
        busy,
        creating,
        looking,
        unavailable,
        restartDisabled,
        draft,
        setDraft,
        editingMessageId,
        editingDraft,
        setEditingDraft,
        errorMessage,
        kickingOff,
        kickoffFailed,
        canKickoff,
        handleKickoff,
        handleSend,
        handleEdit,
        handleSubmitEdit,
        handleCancelEdit,
        handleRegenerate,
        handleRefresh,
    } = controller;

    return (
        <div className={styles.container}>
            <header className={styles.header}>
                <div className={styles.chatTitle}>
                    <Sparkles className={styles.icon} />
                    <div className={styles.title}>{title}</div>
                </div>
                <button
                    type="button"
                    className={styles.refresh}
                    onClick={handleRefresh}
                    disabled={restartDisabled}
                    title="重新開始"
                    aria-label="重新開始"
                >
                    <RefreshCcw className={styles.icon} />
                </button>
            </header>

            {messages.length === 0 ? (
                <div className={styles.welcome}>
                    <h1 className={styles.heading}>您好，歡迎回來</h1>
                    {(kickingOff ||
                        creating ||
                        looking ||
                        chat.status === "loading") && (
                        <p className={styles.status} role="status">
                            {kickingOff
                                ? "AI 正在準備問題…"
                                : creating
                                  ? "正在建立對話…"
                                  : "正在載入對話…"}
                        </p>
                    )}
                    {errorMessage && (
                        <p className={styles.error} role="alert">
                            {errorMessage}
                        </p>
                    )}
                    {canKickoff && (
                        <button
                            type="button"
                            className={styles.kickoff}
                            onClick={handleKickoff}
                        >
                            {kickoffFailed ? "重試" : "請 AI 開始對話"}
                        </button>
                    )}
                </div>
            ) : (
                <>
                    <Thread
                        messages={messages}
                        actionsDisabled={busy}
                        editingMessageId={editingMessageId}
                        editingDraft={editingDraft}
                        getBranchState={chat.getBranchState}
                        onSwitchBranch={chat.switchBranch}
                        onEdit={handleEdit}
                        onEditingDraftChange={setEditingDraft}
                        onCancelEdit={handleCancelEdit}
                        onSubmitEdit={handleSubmitEdit}
                        onRegenerate={handleRegenerate}
                    />
                    {errorMessage && (
                        <p className={styles.error} role="alert">
                            {errorMessage}
                        </p>
                    )}
                </>
            )}

            <ChatRecovery
                chat={chat}
                onReload={handleRecover}
                onRestart={handleRefresh}
                // The welcome area already shows this error with a retry button.
                extraError={canKickoff ? null : errorMessage}
            />
            <div className={styles.dock}>
                <Composer
                    hint={hint}
                    value={draft}
                    onChange={setDraft}
                    onSubmit={handleSend}
                    busy={chat.status === "streaming"}
                    onStop={chat.abort}
                    disabled={
                        (chat.error instanceof ApiError &&
                            [401, 404].includes(chat.error.status)) ||
                        startupUncertain ||
                        creating ||
                        looking ||
                        unavailable ||
                        chat.status === "loading" ||
                        Boolean(chat.recoveryMessage)
                    }
                />
            </div>
        </div>
    );
}
