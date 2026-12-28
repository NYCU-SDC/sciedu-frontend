import { ApiError } from "../../shared/utils/api";
import type { EditBlockedReason } from "../materials/types";

export const editStatusLabels: Record<"EDITABLE" | EditBlockedReason, string> =
    {
        EDITABLE: "可編輯",
        FORMALLY_USED: "已正式使用",
        LEGACY_USAGE_UNCONFIRMED: "使用紀錄未確認",
    };

/**
 * Text for editor GET failures. The contract gives no problem type for a
 * course that cannot be projected (asked in sciedu-api#30), and a new course
 * can hit it too, so the 422 text does not guess the cause.
 */
export const editorErrorMessages: Record<number, string> = {
    401: "登入已過期，請重新登入後再開啟教材。",
    403: "你沒有權限編輯這份教材。",
    404: "找不到這份教材，可能已被刪除。",
    413: "這份教材內容太大，無法在編輯器中開啟，請聯絡管理員。",
    422: "這份教材目前無法在編輯器中開啟，請聯絡管理員。",
};

export const blockedReasonMessages: Record<EditBlockedReason, string> = {
    FORMALLY_USED:
        "這份教材已在正式實驗中使用，為了保護研究資料，不能直接編輯。",
    LEGACY_USAGE_UNCONFIRMED:
        "無法確認這份舊教材是否已被正式使用，為了保護研究資料，不能直接編輯。",
};

const PROBLEM = "urn:sciedu:problem:";
const RETRY_TYPES = new Set([
    `${PROBLEM}IDEMPOTENCY_KEY_REUSED`,
    `${PROBLEM}REQUEST_IN_PROGRESS`,
]);

/** A 409 that is not about the idempotency key means the code is taken. */
export function isCodeConflict(error: unknown): boolean {
    return (
        error instanceof ApiError &&
        error.status === 409 &&
        !RETRY_TYPES.has(error.type)
    );
}
