import { useLayoutEffect, useRef, useState } from "react";
import { ActionIcon, Button, Group, Modal, Textarea } from "@mantine/core";
import {
    Bold,
    Heading2,
    Heading3,
    List,
    ListOrdered,
    Maximize2,
} from "lucide-react";
import ReactMarkdown from "react-markdown";
import {
    formatMarkdown,
    type MarkdownFormat,
} from "../services/markdownFormat";
import canvasStyles from "./EditorCanvas.module.css";
import styles from "./MarkdownEditor.module.css";

const TOOLS: [MarkdownFormat, string, typeof Bold][] = [
    ["heading", "標題", Heading2],
    ["subheading", "小標題", Heading3],
    ["bold", "粗體", Bold],
    ["bullets", "項目符號", List],
    ["numbers", "編號清單", ListOrdered],
];

type FieldProps = {
    id: string;
    value: string;
    invalid?: boolean;
    onChange: (value: string) => void;
    onExpand?: () => void;
    fill?: boolean;
};

function MarkdownField({
    id,
    value,
    invalid,
    onChange,
    onExpand,
    fill = false,
}: FieldProps) {
    const ref = useRef<HTMLTextAreaElement>(null);
    const selection = useRef<{ start: number; end: number } | null>(null);

    // Put the cursor back after a toolbar button rewrote the text.
    useLayoutEffect(() => {
        if (!selection.current || !ref.current) return;
        const { start, end } = selection.current;
        selection.current = null;
        ref.current.focus();
        ref.current.setSelectionRange(start, end);
    }, [value]);

    const format = (kind: MarkdownFormat) => {
        const input = ref.current;
        if (!input) return;
        const { value: next, ...range } = formatMarkdown(
            {
                value,
                start: input.selectionStart,
                end: input.selectionEnd,
            },
            kind
        );
        selection.current = range;
        onChange(next);
    };

    return (
        <div className={styles.field} data-fill={fill || undefined}>
            <div className={styles.toolbar} role="group" aria-label="文字格式">
                {TOOLS.map(([kind, label, Icon]) => (
                    <ActionIcon
                        key={kind}
                        variant="subtle"
                        color="gray"
                        aria-label={label}
                        title={label}
                        onClick={() => format(kind)}
                    >
                        <Icon size={16} aria-hidden="true" />
                    </ActionIcon>
                ))}
                {onExpand && (
                    <Button
                        size="compact-xs"
                        variant="subtle"
                        color="gray"
                        ml="auto"
                        leftSection={<Maximize2 size={14} aria-hidden="true" />}
                        onClick={onExpand}
                    >
                        展開編輯
                    </Button>
                )}
            </div>
            <Textarea
                id={id}
                ref={ref}
                value={value}
                error={invalid}
                autosize={!fill}
                minRows={7}
                maxRows={18}
                placeholder="輸入教材文字，可以用上方按鈕加標題、粗體或清單"
                classNames={{
                    root: styles.root,
                    wrapper: styles.wrapper,
                    input: styles.input,
                }}
                onChange={(event) => onChange(event.currentTarget.value)}
            />
        </div>
    );
}

/** Markdown source with a toolbar, and a large view with a live preview. */
export default function MarkdownEditor(
    props: Omit<FieldProps, "onExpand" | "fill">
) {
    const [expanded, setExpanded] = useState(false);
    return (
        <>
            <MarkdownField {...props} onExpand={() => setExpanded(true)} />
            <Modal
                opened={expanded}
                onClose={() => setExpanded(false)}
                title="編輯文字"
                centered
                size="min(68rem, 94vw)"
                radius="lg"
            >
                <div className={styles.panes}>
                    <div className={styles.pane}>
                        <label htmlFor={`${props.id}-large`}>編輯</label>
                        <MarkdownField
                            {...props}
                            id={`${props.id}-large`}
                            fill
                        />
                    </div>
                    <div className={styles.pane}>
                        <span>學生會看到</span>
                        <div
                            className={`${styles.preview} ${canvasStyles.markdown}`}
                        >
                            <ReactMarkdown>{props.value}</ReactMarkdown>
                        </div>
                    </div>
                </div>
                <Group justify="flex-end" mt="md">
                    <Button onClick={() => setExpanded(false)}>完成</Button>
                </Group>
            </Modal>
        </>
    );
}
