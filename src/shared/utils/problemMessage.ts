/**
 * User-facing text for API problem types (RFC 9457 `type`).
 * Identify failures by `type` and status only; never parse `detail`.
 * Business types come from sciedu-api (`urn:sciedu:problem:<KIND>`).
 */
const PROBLEM_PREFIX = "urn:sciedu:problem:";

const problemMessages: Record<string, string> = {
    REVISION_CONFLICT: "教材已被其他人更新，請重新載入後再編輯。",
    COURSE_NOT_EDITABLE: "這份教材已被正式使用，不能直接編輯，請複製成新草稿。",
    EDITOR_DOCUMENT_REQUIRED:
        "這份教材已改用新版編輯器，請在教材編輯器中修改。",
    IDEMPOTENCY_KEY_REUSED: "這次操作與先前的請求不一致，請重新整理後再試。",
    REQUEST_IN_PROGRESS: "相同的操作正在處理中，請稍候再確認結果。",
    ASSIGNMENT_CONFLICT: "教材指派與目前狀態衝突，請重新整理後再試。",
    DOCUMENT_TOO_LARGE: "教材內容超過大小上限，請減少內容後再儲存。",
    MEDIA_TOO_LARGE: "圖片超過大小或像素上限（10 MiB、4,000 萬像素）。",
    UNSUPPORTED_MEDIA: "不支援這種檔案格式，請上傳 JPEG、PNG 或 WebP。",
    INVALID_PRESENTATION: "教材版面設定有誤，請檢查後再儲存。",
    INVALID_REFERENCE: "教材中有無效的引用，請檢查先前回答與題目設定。",
    UNSUPPORTED_VERSION: "教材格式版本不受支援，請重新整理頁面。",
    INVALID_TEMPLATE: "頁面版型不符合規則，例如橫向最多 3 題。",
    INVALID_INPUT_TYPE: "題目的作答方式與題型不符。",
    PRESET_NOT_AVAILABLE: "選擇的 AI 設定已無法使用，請重新選擇。",
    PRESET_CATALOG_UNAVAILABLE: "暫時無法確認 AI 設定，請稍後再試。",
    COURSE_CHAT_READ_ONLY: "實驗已結束，這個聊天室只能查看。",
    COURSE_CHAT_PRESET_UNAVAILABLE: "這份教材的 AI 設定暫時無法使用。",
    CHAT_SERVICE_UNAVAILABLE: "AI 服務暫時無法使用，請稍後再試。",
};

const statusMessages: Record<number, string> = {
    400: "請求內容有誤，請檢查後再試。",
    401: "登入已過期，請重新登入。",
    403: "你沒有權限執行這個操作。",
    404: "找不到資料，可能已被刪除。",
    409: "資料狀態已變更，請重新整理後再試。",
    413: "內容超過大小上限。",
    415: "不支援這種檔案格式。",
    422: "內容不符合規則，請檢查後再試。",
    503: "服務暫時無法使用，請稍後再試。",
};

export const GENERIC_PROBLEM_MESSAGE = "操作失敗，請稍後再試。";

export function problemMessage(type?: string, status?: number): string {
    if (type?.startsWith(PROBLEM_PREFIX)) {
        const message = problemMessages[type.slice(PROBLEM_PREFIX.length)];
        if (message) return message;
    }
    return (status && statusMessages[status]) || GENERIC_PROBLEM_MESSAGE;
}
