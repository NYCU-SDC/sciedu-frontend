import { useId } from "react";
import { Button, SegmentedControl, TextInput } from "@mantine/core";
import type {
    AnswerReference,
    AnswerReferenceNode,
    PageInput,
} from "../../types";
import { LIMITS } from "../../validation";
import { useEditor } from "../EditorContext";
import {
    deleteNode,
    deleteReference,
    moveReference,
    setReferenceDisplay,
    setReferenceLabel,
    setReferenceTitle,
} from "../state/commands";
import {
    excerpt,
    questionOf,
    referenceTarget,
    savingIssues,
} from "../state/selectors";
import InfoTip from "./InfoTip";
import ItemActions from "./ItemActions";
import { Controls, FieldLabel, Messages, SelectedHeading } from "./PanelParts";
import styles from "./EditorPanel.module.css";

export default function AnswerReferencePanel({
    page,
    node,
    onPick,
}: {
    page: PageInput;
    node: AnswerReferenceNode;
    onPick: () => void;
}) {
    const { state, issues, run } = useEditor();
    const id = useId();
    const { document } = state;
    // The union's "single" side is a one-item tuple; read both as a list.
    const references: AnswerReference[] = node.references;
    const own = savingIssues(issues).filter(
        (issue) => issue.nodeId === node.id
    );
    const titleIssues = own.filter((issue) => issue.path.endsWith("/title"));
    const rowIssues = (index: number) =>
        own.filter((issue) =>
            `${issue.path}/`.includes(`/references/${index}/`)
        );
    const listIssues = own.filter((issue) =>
        issue.path.endsWith("/references")
    );

    const source = (reference: AnswerReference) => {
        const target = referenceTarget(document, reference);
        if (!target) return "題目已被刪除";
        const stem = excerpt(
            questionOf(state, target.page, reference.questionBlockId)
                ?.content ?? "",
            14
        );
        return `第 ${target.pageIndex + 1} 頁 · 題目 ${target.questionIndex + 1}：${stem || "（尚未輸入題幹）"}`;
    };

    return (
        <div className={styles.panel}>
            <SelectedHeading title="先前回答" note="顯示學生在前面頁面的回答" />
            <Controls>
                <section className={styles.section}>
                    <div>
                        <FieldLabel htmlFor={`${id}-title`}>標題</FieldLabel>
                        <TextInput
                            id={`${id}-title`}
                            maxLength={LIMITS.label}
                            value={node.title}
                            error={titleIssues.length > 0}
                            onChange={(event) => {
                                const { value } = event.currentTarget;
                                run((current) =>
                                    setReferenceTitle(
                                        current,
                                        page.id,
                                        node.id,
                                        value
                                    )
                                );
                            }}
                        />
                        <Messages issues={titleIssues} />
                    </div>
                    <div>
                        <FieldLabel>顯示方式</FieldLabel>
                        <SegmentedControl
                            fullWidth
                            aria-label="顯示方式"
                            data={[
                                {
                                    value: "single",
                                    label: "單段（1 題）",
                                    disabled: references.length > 1,
                                },
                                {
                                    value: "table",
                                    label: `表格（1–${LIMITS.tableReferences} 題）`,
                                },
                            ]}
                            value={node.display}
                            onChange={(display) =>
                                run((current) =>
                                    setReferenceDisplay(
                                        current,
                                        page.id,
                                        node.id,
                                        display
                                    )
                                )
                            }
                        />
                        {references.length > 1 && (
                            <p className={styles.hint}>
                                目前有 {references.length} 題，先移除到剩 1
                                題才能改成單段。
                            </p>
                        )}
                    </div>
                </section>
                <section className={styles.section}>
                    <h3>
                        引用的題目
                        <InfoTip about="引用的題目">
                            只能引用這頁之前的題目。移動頁面後，失效的引用會標示錯誤，不會自動改指。
                        </InfoTip>
                        <span className={styles.count}>
                            {references.length} /{" "}
                            {node.display === "single"
                                ? 1
                                : LIMITS.tableReferences}
                        </span>
                    </h3>
                    <ol className={styles.list}>
                        {references.map((reference, index) => (
                            <li
                                key={reference.questionBlockId}
                                className={`${styles.item} ${styles.itemStacked}`}
                                data-error={
                                    rowIssues(index).length > 0 || undefined
                                }
                            >
                                <div className={styles.itemHead}>
                                    <span>{source(reference)}</span>
                                    <ItemActions
                                        name={`第 ${index + 1} 列`}
                                        index={index}
                                        count={references.length}
                                        onMove={(to) =>
                                            run((current) =>
                                                moveReference(
                                                    current,
                                                    page.id,
                                                    node.id,
                                                    index,
                                                    to
                                                )
                                            )
                                        }
                                        onDelete={() =>
                                            run((current) =>
                                                deleteReference(
                                                    current,
                                                    page.id,
                                                    node.id,
                                                    index
                                                )
                                            )
                                        }
                                    />
                                </div>
                                {/* The contract requires a label for both displays. */}
                                {(node.display === "table" ||
                                    !reference.label.trim()) && (
                                    <TextInput
                                        size="xs"
                                        aria-label={`第 ${index + 1} 列的標籤`}
                                        placeholder="這一列的標籤，例如「第一頁：原始預測」"
                                        maxLength={LIMITS.label}
                                        value={reference.label}
                                        onChange={(event) => {
                                            const { value } =
                                                event.currentTarget;
                                            run((current) =>
                                                setReferenceLabel(
                                                    current,
                                                    page.id,
                                                    node.id,
                                                    index,
                                                    value
                                                )
                                            );
                                        }}
                                    />
                                )}
                                <Messages issues={rowIssues(index)} />
                            </li>
                        ))}
                    </ol>
                    <Messages issues={listIssues} />
                    <div>
                        <Button size="xs" variant="default" onClick={onPick}>
                            {references.length ? "更改引用的題目" : "選擇題目"}
                        </Button>
                    </div>
                </section>
                <section className={styles.section}>
                    <div>
                        <Button
                            size="xs"
                            variant="outline"
                            color="red"
                            onClick={() =>
                                run((current) =>
                                    deleteNode(current, page.id, node.id)
                                )
                            }
                        >
                            刪除先前回答
                        </Button>
                    </div>
                </section>
            </Controls>
        </div>
    );
}
