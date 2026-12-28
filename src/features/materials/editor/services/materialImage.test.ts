import {
    afterEach,
    beforeEach,
    describe,
    expect,
    it,
    vi,
    type Mock,
} from "vitest";
import { ApiError } from "../../../../shared/utils/api";
import { exampleDocument } from "../testDocuments";
import { createEditorStore, type EditorStore } from "../state/editorStore";
import {
    editorIssues,
    readingGroup,
    resourceIdOf,
    savingIssues,
} from "../state/selectors";
import { uploadMaterialImage } from "./editorRepository";
import {
    chooseImage,
    imageSource,
    releasePreviews,
    retryImage,
} from "./materialImage";

vi.mock("./editorRepository", () => ({ uploadMaterialImage: vi.fn() }));

let store: EditorStore;
let revoke: Mock<(url: string) => void>;

const image = () => {
    const [page] = store.getState().document.pages;
    const group = readingGroup(page)!;
    const child = group.children.find(({ kind }) => kind === "image")!;
    const resourceId =
        child.kind === "image" ? resourceIdOf(page, child.blockId)! : "";
    return {
        at: { pageId: page.id, nodeId: group.id, childId: child.id },
        resourceId,
        media: store.getState().media[resourceId],
    };
};
const file = (type = "image/png", size = 10, name = "heart.png") => {
    const result = new File(["x"], name, { type });
    Object.defineProperty(result, "size", { value: size });
    return result;
};
const codes = () =>
    savingIssues(editorIssues(store.getState())).map(({ code }) => code);

beforeEach(() => {
    vi.resetAllMocks();
    store = createEditorStore(exampleDocument());
    revoke = vi.fn();
    let count = 0;
    vi.stubGlobal(
        "URL",
        Object.assign(class extends URL {}, {
            createObjectURL: () => `blob:preview-${++count}`,
            revokeObjectURL: revoke,
        })
    );
});
afterEach(() => vi.unstubAllGlobals());

describe("chooseImage", () => {
    it("blocks saving until the upload finishes, then uses the server ID", async () => {
        const old = image().resourceId;
        let finish = (__value: { id: string }) => {};
        vi.mocked(uploadMaterialImage).mockReturnValue(
            new Promise((resolve) => (finish = resolve))
        );
        const upload = chooseImage(store, image().at, file());
        expect(image().media.status).toBe("uploading");
        expect(image().resourceId).not.toBe(old);
        expect(codes()).toEqual(["RESOURCE_PENDING"]);

        finish({ id: "server-image" });
        await upload;
        expect(image().media.status).toBe("ready");
        expect(store.getState().serverIds[image().resourceId]).toBe(
            "server-image"
        );
        expect(codes()).toEqual([]);
        // The preview is display state only.
        expect(JSON.stringify(store.getState().document)).not.toContain(
            "blob:"
        );
        expect(imageSource(image().resourceId, image().media)).toMatch(
            /^blob:/
        );
        releasePreviews(store);
        expect(revoke).toHaveBeenCalledWith("blob:preview-1");
    });

    it.each([
        ["image/gif", 10, "只支援 JPEG、PNG、WebP"],
        ["image/png", 14.2 * 1024 * 1024, "檔案 14.2 MiB，超過 10 MiB"],
    ])("rejects %s of %d bytes without a request", async (type, size, text) => {
        await chooseImage(store, image().at, file(type, size));
        expect(image().media).toMatchObject({
            status: "unsupported",
            error: text,
        });
        expect(uploadMaterialImage).not.toHaveBeenCalled();
    });

    it("rejects images above 40 million pixels", async () => {
        vi.stubGlobal("createImageBitmap", async () => ({
            width: 8000,
            height: 6000,
            close: () => {},
        }));
        await chooseImage(store, image().at, file());
        expect(image().media.error).toContain("4000 萬像素");
        expect(uploadMaterialImage).not.toHaveBeenCalled();
    });

    it("retries a failed upload with the same key", async () => {
        vi.mocked(uploadMaterialImage)
            .mockRejectedValueOnce(new TypeError("network"))
            .mockResolvedValueOnce({ id: "server-image" });
        await chooseImage(store, image().at, file());
        expect(image().media).toMatchObject({
            status: "failed",
            error: "上傳失敗，請重試",
        });
        await retryImage(store, image().resourceId);
        expect(image().media.status).toBe("ready");
        const keys = vi
            .mocked(uploadMaterialImage)
            .mock.calls.map(([, key]) => key);
        expect(keys).toEqual([image().resourceId, image().resourceId]);
    });

    it("explains a file type the server refuses and does not offer a retry", async () => {
        vi.mocked(uploadMaterialImage).mockRejectedValue(
            new ApiError("x", 415)
        );
        await chooseImage(store, image().at, file());
        expect(image().media).toMatchObject({
            status: "unsupported",
            error: "只支援 JPEG、PNG、WebP",
        });
    });

    it("ignores an upload that finishes after the image was replaced", async () => {
        let finish = (__value: { id: string }) => {};
        vi.mocked(uploadMaterialImage)
            .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
            .mockResolvedValueOnce({ id: "second" });
        const first = chooseImage(store, image().at, file());
        await chooseImage(store, image().at, file());
        finish({ id: "first" });
        await first;
        expect(store.getState().serverIds[image().resourceId]).toBe("second");
    });
});
