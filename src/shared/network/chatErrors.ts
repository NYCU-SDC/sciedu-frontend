import { ApiError } from "../utils/api";
import { problemMessage } from "../utils/problemMessage";

const PROBLEM = "urn:sciedu:problem:";
/** Failure kinds the backend sends after a reply was accepted. */
const REPLY_ERROR_CODES = [
    "COURSE_CHAT_PRESET_UNAVAILABLE",
    "CHAT_SERVICE_UNAVAILABLE",
];

/**
 * Text for an SSE `error.code` or a stored `Message.errorCode`. Undefined for
 * codes that say nothing useful, such as `stream_error`.
 */
export function replyErrorMessage(code?: string): string | undefined {
    return code && REPLY_ERROR_CODES.includes(code)
        ? problemMessage(PROBLEM + code)
        : undefined;
}

/** The experiment ended: the chat can still be read, but not written to. */
export function isChatReadOnly(error: unknown): boolean {
    return (
        error instanceof ApiError &&
        error.type === `${PROBLEM}COURSE_CHAT_READ_ONLY`
    );
}

/** True when a failed send may have reached the server anyway. */
export function isUnknownSendResult(error: unknown): boolean {
    return (
        !(error instanceof ApiError) ||
        // The backend reports this one before it accepts the message.
        (error.status >= 500 &&
            error.type !== `${PROBLEM}CHAT_SERVICE_UNAVAILABLE`)
    );
}
