export type MarkdownFormat =
    | "heading"
    | "subheading"
    | "bold"
    | "bullets"
    | "numbers";

export type TextRange = { value: string; start: number; end: number };

const LINE_PREFIX = /^(#{1,6} |[-*] |\d+\. )/;

function toggleBold({ value, start, end }: TextRange): TextRange {
    const selected = value.slice(start, end);
    const wrapped =
        value.slice(start - 2, start) === "**" &&
        value.slice(end, end + 2) === "**";
    if (wrapped)
        return {
            value: value.slice(0, start - 2) + selected + value.slice(end + 2),
            start: start - 2,
            end: end - 2,
        };
    const text = selected || "粗體文字";
    return {
        value: `${value.slice(0, start)}**${text}**${value.slice(end)}`,
        start: start + 2,
        end: start + 2 + text.length,
    };
}

/**
 * Apply a toolbar format to the selection. Headings and lists work on whole
 * lines and replace another line format; applying the same one removes it.
 */
export function formatMarkdown(
    range: TextRange,
    format: MarkdownFormat
): TextRange {
    if (format === "bold") return toggleBold(range);

    const { value, start, end } = range;
    // Not lastIndexOf(…, start - 1): a negative position is read as 0.
    const from = value.slice(0, start).lastIndexOf("\n") + 1;
    const nextBreak = value.indexOf("\n", end);
    const to = nextBreak < 0 ? value.length : nextBreak;
    const lines = value.slice(from, to).split("\n");
    const prefix = (index: number) =>
        ({
            heading: "## ",
            subheading: "### ",
            bullets: "- ",
            numbers: `${index + 1}. `,
        })[format];
    const isOn = lines.every((line, index) => line.startsWith(prefix(index)));
    const changed = lines
        .map((line, index) => {
            const text = line.replace(LINE_PREFIX, "");
            return isOn ? text : prefix(index) + text;
        })
        .join("\n");
    const cursor = from + changed.length;
    return {
        value: value.slice(0, from) + changed + value.slice(to),
        start: lines.length > 1 ? from : cursor,
        end: cursor,
    };
}
