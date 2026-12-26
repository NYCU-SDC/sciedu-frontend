import { describe, expect, it } from "vitest";
import { formatMarkdown } from "./markdownFormat";

const at = (value: string, start: number, end = start) => ({
    value,
    start,
    end,
});

describe("formatMarkdown", () => {
    it("wraps and unwraps bold, keeping the text selected", () => {
        const bold = formatMarkdown(at("心臟是肌肉", 3, 5), "bold");
        expect(bold).toEqual(at("心臟是**肌肉**", 5, 7));
        expect(formatMarkdown(bold, "bold")).toEqual(at("心臟是肌肉", 3, 5));
    });

    it("inserts sample text when nothing is selected", () => {
        expect(formatMarkdown(at("", 0), "bold")).toEqual(
            at("**粗體文字**", 2, 6)
        );
    });

    it("toggles a heading on the current line only", () => {
        const result = formatMarkdown(at("第一行\n第二行", 5), "heading");
        expect(result.value).toBe("第一行\n## 第二行");
        expect(formatMarkdown(result, "heading").value).toBe("第一行\n第二行");
    });

    it("replaces one line format with another", () => {
        expect(formatMarkdown(at("## 標題", 3), "subheading").value).toBe(
            "### 標題"
        );
    });

    it("numbers every selected line", () => {
        expect(
            formatMarkdown(at("- 甲\n- 乙\n丙", 0, 7), "numbers").value
        ).toBe("1. 甲\n2. 乙\n丙");
    });

    it("formats an empty first line in place", () => {
        expect(
            formatMarkdown({ value: "\nabc", start: 0, end: 0 }, "heading")
        ).toEqual({ value: "## \nabc", start: 3, end: 3 });
    });
});
