import { newIdempotencyKey } from "../../../../shared/utils/api";

/**
 * Idempotency keys for a form the author can change and send again: the same
 * request keeps its key, a different one gets its own.
 */
export function createRequestKeys() {
    const keys = new Map<string, string>();
    return (request: unknown): string => {
        const body = JSON.stringify(request);
        const key = keys.get(body) ?? newIdempotencyKey();
        keys.set(body, key);
        return key;
    };
}
