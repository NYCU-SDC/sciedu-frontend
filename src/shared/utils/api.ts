import { problemMessage } from "./problemMessage";

const BASE_URL = import.meta.env.VITE_BACKEND_BASE_URL;

/** RFC 9457 default when the response carries no problem type. */
export const BLANK_PROBLEM_TYPE = "about:blank";

export type ApiErrorInit = {
    /** Problem type URI, e.g. `urn:sciedu:problem:REVISION_CONFLICT`. */
    type?: string;
    /** Short problem summary from the server. */
    title?: string;
    /** Occurrence-specific server text. For logs only; never show or parse it. */
    detail?: string;
};

export class ApiError extends Error {
    readonly status: number;
    readonly type: string;
    readonly title: string;
    readonly detail?: string;

    /** `message` is the user-facing text; build it with `problemMessage`. */
    constructor(message: string, status: number, init: ApiErrorInit = {}) {
        super(message);
        this.name = "ApiError";
        this.status = status;
        this.type = init.type || BLANK_PROBLEM_TYPE;
        this.title = init.title ?? "";
        this.detail = init.detail;
    }
}

export type ApiOptions = RequestInit & {
    /** Sent as the `Idempotency-Key` header. Reuse the same key when retrying. */
    idempotencyKey?: string;
};

/** New key for one logical create request; keep it for that request's retries. */
export function newIdempotencyKey(): string {
    return crypto.randomUUID();
}

/** Bodyless requests keep the JSON header, as before, for existing backends. */
function hasJsonBody(body: RequestInit["body"]): boolean {
    return !(
        body instanceof FormData ||
        body instanceof Blob ||
        body instanceof URLSearchParams ||
        body instanceof ArrayBuffer ||
        ArrayBuffer.isView(body) ||
        body instanceof ReadableStream
    );
}

async function readProblem(res: Response): Promise<ApiErrorInit> {
    try {
        const body: unknown = await res.json();
        if (!body || typeof body !== "object") return {};
        const { type, title, detail } = body as Record<string, unknown>;
        return {
            type: typeof type === "string" ? type : undefined,
            title: typeof title === "string" ? title : undefined,
            detail: typeof detail === "string" ? detail : undefined,
        };
    } catch {
        // Non-JSON error bodies (proxy pages, empty bodies) carry no problem fields.
        return {};
    }
}

export async function api<T>(
    path: string,
    options: ApiOptions = {}
): Promise<T> {
    const { idempotencyKey, ...init } = options;
    const headers = new Headers(init.headers);
    // Let the browser set the multipart boundary for FormData and similar bodies.
    if (!headers.has("Content-Type") && hasJsonBody(init.body))
        headers.set("Content-Type", "application/json");
    if (idempotencyKey) headers.set("Idempotency-Key", idempotencyKey);

    const res = await fetch(`${BASE_URL}${path}`, {
        credentials: "include",
        ...init,
        headers,
    });

    if (!res.ok) {
        const problem = await readProblem(res);
        throw new ApiError(
            problemMessage(problem.type, res.status),
            res.status,
            { ...problem, title: problem.title ?? res.statusText }
        );
    }

    // 204 means no content, so it will cause error when return res.json()
    if (res.status === 204) {
        return { message: "success" } as T;
    }

    return res.json();
}
