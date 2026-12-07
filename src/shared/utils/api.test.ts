import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError, api, newIdempotencyKey } from "./api";
import { GENERIC_PROBLEM_MESSAGE, problemMessage } from "./problemMessage";

const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
    vi.unstubAllGlobals();
    fetchMock.mockReset();
});

const json = (body: unknown, init: ResponseInit = {}) =>
    new Response(JSON.stringify(body), {
        headers: { "Content-Type": "application/json" },
        ...init,
    });
const sentHeaders = (call = 0) =>
    new Headers(fetchMock.mock.calls[call][1]?.headers);
const rejection = async (promise: Promise<unknown>) => {
    try {
        await promise;
    } catch (error) {
        return error as ApiError;
    }
    throw new Error("expected the request to fail");
};

describe("api requests", () => {
    it("sends JSON with cookies and no Idempotency-Key by default", async () => {
        fetchMock.mockResolvedValue(json({ ok: true }));
        await expect(
            api("/api/x", { method: "POST", body: "{}" })
        ).resolves.toEqual({ ok: true });
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toMatch(/\/api\/x$/);
        expect(init?.credentials).toBe("include");
        expect(sentHeaders().get("Content-Type")).toBe("application/json");
        expect(sentHeaders().has("Idempotency-Key")).toBe(false);
    });

    it("keeps the JSON header on bodyless requests, as before", async () => {
        fetchMock.mockResolvedValue(json({ chatId: "c" }));
        await api("/api/chat", { method: "POST" });
        expect(sentHeaders().get("Content-Type")).toBe("application/json");
    });

    it("sends the Idempotency-Key header without passing the option to fetch", async () => {
        fetchMock.mockResolvedValue(json({ id: "1" }, { status: 201 }));
        const key = newIdempotencyKey();
        await api("/api/courses", {
            method: "POST",
            body: "{}",
            idempotencyKey: key,
        });
        expect(sentHeaders().get("Idempotency-Key")).toBe(key);
        expect(fetchMock.mock.calls[0][1]).not.toHaveProperty("idempotencyKey");
    });

    it("does not force a JSON Content-Type on multipart bodies", async () => {
        fetchMock.mockResolvedValue(json({ id: "m" }, { status: 201 }));
        const form = new FormData();
        form.append("content", new Blob(["x"], { type: "image/png" }), "a.png");
        await api("/api/content/media", {
            method: "POST",
            body: form,
            idempotencyKey: "k",
        });
        expect(sentHeaders().has("Content-Type")).toBe(false);
        expect(sentHeaders().get("Idempotency-Key")).toBe("k");
        expect(fetchMock.mock.calls[0][1]?.body).toBe(form);
    });

    it("keeps a caller-provided Content-Type", async () => {
        fetchMock.mockResolvedValue(json({}));
        await api("/api/x", {
            method: "POST",
            body: "a=1",
            headers: { "Content-Type": "text/plain" },
        });
        expect(sentHeaders().get("Content-Type")).toBe("text/plain");
    });

    it("returns a success marker for 204 without parsing a body", async () => {
        fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
        await expect(api("/api/x", { method: "DELETE" })).resolves.toEqual({
            message: "success",
        });
    });

    it("generates distinct UUID keys", () => {
        const a = newIdempotencyKey();
        expect(a).toMatch(/^[0-9a-f-]{36}$/);
        expect(newIdempotencyKey()).not.toBe(a);
    });
});

describe("api errors", () => {
    it("parses problem+json into type, title and status, keeping detail out of the message", async () => {
        fetchMock.mockResolvedValue(
            new Response(
                JSON.stringify({
                    type: "urn:sciedu:problem:REVISION_CONFLICT",
                    title: "Conflict",
                    status: 409,
                    detail: "revision 3 != 4",
                }),
                {
                    status: 409,
                    headers: { "Content-Type": "application/problem+json" },
                }
            )
        );
        const error = await rejection(api("/api/x"));
        expect(error).toBeInstanceOf(ApiError);
        expect(error.status).toBe(409);
        expect(error.type).toBe("urn:sciedu:problem:REVISION_CONFLICT");
        expect(error.title).toBe("Conflict");
        expect(error.detail).toBe("revision 3 != 4");
        expect(error.message).toBe(
            problemMessage("urn:sciedu:problem:REVISION_CONFLICT", 409)
        );
        expect(error.message).not.toContain("revision 3");
    });

    it("handles a non-JSON error body", async () => {
        fetchMock.mockResolvedValue(
            new Response("<html>Bad Gateway</html>", {
                status: 502,
                statusText: "Bad Gateway",
                headers: { "Content-Type": "text/html" },
            })
        );
        const error = await rejection(api("/api/x"));
        expect(error.status).toBe(502);
        expect(error.type).toBe("about:blank");
        expect(error.title).toBe("Bad Gateway");
        expect(error.detail).toBeUndefined();
        expect(error.message).toBe(GENERIC_PROBLEM_MESSAGE);
    });

    it("falls back to a status message for unknown or standard types", async () => {
        fetchMock.mockResolvedValue(
            json(
                {
                    type: "https://developer.mozilla.org/en-US/docs/Web/HTTP/Status/403",
                    title: "Forbidden",
                    status: 403,
                    detail: "role STUDENT cannot access",
                },
                { status: 403 }
            )
        );
        const error = await rejection(api("/api/x"));
        expect(error.message).toBe(problemMessage(undefined, 403));
        expect(error.message).not.toContain("STUDENT");
    });

    it("keeps the two-argument constructor for local errors", () => {
        const error = new ApiError("找不到實驗", 404);
        expect(error.message).toBe("找不到實驗");
        expect(error.type).toBe("about:blank");
        expect(error.title).toBe("");
    });
});

describe("problemMessage", () => {
    it("maps known business types", () => {
        expect(problemMessage("urn:sciedu:problem:INVALID_TEMPLATE", 422)).toBe(
            "頁面版型不符合規則，例如橫向最多 3 題。"
        );
    });

    it("uses a generic message for unknown types and statuses", () => {
        expect(problemMessage("urn:sciedu:problem:SOMETHING_NEW", 418)).toBe(
            GENERIC_PROBLEM_MESSAGE
        );
        expect(problemMessage()).toBe(GENERIC_PROBLEM_MESSAGE);
    });

    it("prefers the business type over the status", () => {
        expect(
            problemMessage("urn:sciedu:problem:REQUEST_IN_PROGRESS", 409)
        ).not.toBe(problemMessage(undefined, 409));
    });
});
