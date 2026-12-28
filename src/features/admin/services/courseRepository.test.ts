// @vitest-environment jsdom
import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.resetModules();
});

it("creates and opens demo courses without calling fetch", async () => {
    vi.stubEnv("VITE_ADMIN_DEMO_MODE", "true");
    vi.resetModules();
    const fetchMock = vi.fn().mockRejectedValue(new Error("no network"));
    vi.stubGlobal("fetch", fetchMock);
    const repo = await import("./courseRepository");

    const input = { code: " NEW-01 ", title: "新教材", description: "" };
    const created = await repo.createCourse(input, "key-1");
    expect(created).toMatchObject({ code: "NEW-01", status: "DRAFT" });
    expect((await repo.listCourses({ search: "NEW-01" })).totalItems).toBe(1);
    expect(await repo.fetchEditorDocument(created.id)).toMatchObject({
        title: "新教材",
        editable: true,
        pages: [],
    });
    await expect(repo.createCourse(input, "key-2")).rejects.toMatchObject({
        status: 409,
    });
    await expect(repo.fetchEditorDocument("missing")).rejects.toMatchObject({
        status: 404,
    });
    expect(fetchMock).not.toHaveBeenCalled();
});
