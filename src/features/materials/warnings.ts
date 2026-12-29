import type { Warning } from "./types";

/** The backend's warning messages are English and meant for logs. */
const MESSAGES: Record<string, string> = {
    CORRECT_ANSWER_NOT_COPIED:
        "選擇題的標準答案沒有一起複製，需要為新教材重新設定。",
    /** Made by this app when it copies local content, not by the backend. */
    PRESET_NOT_COPIED:
        "原本的 AI 設定已無法使用，沒有一起複製，請為新教材重新選擇。",
    PRESET_REMOVED: "這份教材使用的 AI 設定已下架，請重新選擇。",
    PRESET_AVAILABILITY_UNKNOWN:
        "目前無法確認這份教材的 AI 設定是否還能使用，請稍後再檢查。",
};

export function warningMessage({ code, message }: Warning): string {
    return MESSAGES[code] ?? message;
}
