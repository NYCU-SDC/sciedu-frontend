import { ApiError } from "../../../../shared/utils/api";
import { setImage } from "../state/commands";
import type { EditorMedia, Selection } from "../state/editorState";
import type { EditorStore } from "../state/editorStore";
import { uploadMaterialImage } from "./editorRepository";

const BASE_URL = import.meta.env.VITE_BACKEND_BASE_URL as string;

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"];
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PIXELS = 40_000_000;

const WRONG_TYPE = "只支援 JPEG、PNG、WebP";
const TOO_MANY_PIXELS = "圖片太大（最多 4000 萬像素）";
const FAILED = "上傳失敗，請重試";

function checkFile(file: File): string | null {
    if (!IMAGE_TYPES.includes(file.type)) return WRONG_TYPE;
    if (file.size > MAX_BYTES)
        return `檔案 ${(file.size / 1024 / 1024).toFixed(1)} MiB，超過 10 MiB`;
    return null;
}

/** Decoded size check. A browser that cannot tell leaves it to the backend. */
async function hasTooManyPixels(file: File): Promise<boolean> {
    if (typeof createImageBitmap !== "function") return false;
    try {
        const bitmap = await createImageBitmap(file);
        const pixels = bitmap.width * bitmap.height;
        bitmap.close();
        return pixels > MAX_PIXELS;
    } catch {
        return false;
    }
}

async function upload(store: EditorStore, id: string, file: File) {
    if (await hasTooManyPixels(file)) {
        store.updateMedia(id, {
            status: "unsupported",
            error: TOO_MANY_PIXELS,
        });
        return;
    }
    try {
        // The local ID is the idempotency key, so a retry cannot upload twice.
        const { id: serverId } = await uploadMaterialImage(file, id);
        store.setServerId(id, serverId);
        store.updateMedia(id, { status: "ready", file: undefined });
    } catch (error) {
        const status = error instanceof ApiError ? error.status : undefined;
        store.updateMedia(
            id,
            status === 413 || status === 415
                ? {
                      status: "unsupported",
                      error: status === 415 ? WRONG_TYPE : "圖片超過大小上限",
                  }
                : { status: "failed", error: FAILED }
        );
    }
}

/** Check a chosen file and upload it as the image at `at`. */
export async function chooseImage(
    store: EditorStore,
    at: Selection,
    file: File
): Promise<void> {
    const id = crypto.randomUUID();
    const error = checkFile(file);
    store.apply(
        setImage(
            store.getState(),
            at,
            id,
            error
                ? { status: "unsupported", error, fileName: file.name }
                : {
                      status: "uploading",
                      fileName: file.name,
                      file,
                      url: URL.createObjectURL(file),
                  }
        )
    );
    if (!error && store.getState().media[id]) await upload(store, id, file);
}

export async function retryImage(
    store: EditorStore,
    resourceId: string
): Promise<void> {
    const media = store.getState().media[resourceId];
    if (media?.status !== "failed" || !media.file) return;
    store.updateMedia(resourceId, { status: "uploading", error: undefined });
    await upload(store, resourceId, media.file);
}

/** Image source: local previews as they are, saved images from the API. */
export function imageSource(
    resourceId: string,
    media: EditorMedia | undefined
): string {
    return media?.url && /^(blob|data):/.test(media.url)
        ? media.url
        : `${BASE_URL}/api/content/media/${resourceId}`;
}

/** Free the object URLs created for previews. */
export function releasePreviews(store: EditorStore) {
    for (const { url } of Object.values(store.getState().media))
        if (url?.startsWith("blob:")) URL.revokeObjectURL(url);
}
