import { useState } from "react";
import { Button, Checkbox, Group, Modal, Radio, Stack } from "@mantine/core";
import type { AnswerReferenceNode, PageInput } from "../../types";
import { LIMITS } from "../../validation";
import { useEditor } from "../EditorContext";
import { pickReferences } from "../state/commands";
import { questionNodes, questionOf } from "../state/selectors";
import styles from "./ReferencePicker.module.css";

/** Choose which earlier questions an answer reference shows. */
export default function ReferencePicker({
    page,
    node,
    onClose,
}: {
    page: PageInput;
    node: AnswerReferenceNode;
    onClose: () => void;
}) {
    const { state, run } = useEditor();
    const { pages } = state.document;
    const pageIndex = pages.indexOf(page);
    const single = node.display === "single";
    const max = single ? 1 : LIMITS.tableReferences;
    const [picked, setPicked] = useState<ReadonlySet<string>>(() => {
        const available = new Set(
            pages
                .slice(0, pageIndex)
                .flatMap(questionNodes)
                .map(({ blockId }) => blockId)
        );
        return new Set(
            node.references
                .map(({ questionBlockId }) => questionBlockId)
                .filter((blockId) => available.has(blockId))
        );
    });

    const toggle = (blockId: string) => {
        if (single) {
            setPicked(new Set([blockId]));
            return;
        }
        const next = new Set(picked);
        if (!next.delete(blockId)) next.add(blockId);
        setPicked(next);
    };
    const Control = single ? Radio : Checkbox;

    return (
        <Modal
            opened
            onClose={onClose}
            title="選擇要引用的題目"
            centered
            size="lg"
            radius="lg"
        >
            <p className={styles.note}>
                {single
                    ? "單段：選 1 題。"
                    : `表格：可選 1–${max} 題，依頁面順序排列。`}
                只能引用這頁之前的頁面。
            </p>
            <Stack gap="xs">
                {pages.map((candidate, index) => {
                    const questions = questionNodes(candidate);
                    if (questions.length === 0) return null;
                    const blocked = index >= pageIndex;
                    return (
                        <fieldset
                            key={candidate.id}
                            className={styles.page}
                            disabled={blocked}
                        >
                            <legend>
                                第 {index + 1} 頁 ·{" "}
                                {candidate.title.trim() || "（未命名）"}
                                {blocked &&
                                    `（${index === pageIndex ? "這一頁" : "在這頁之後"}，不能引用）`}
                            </legend>
                            {questions.map((question, at) => (
                                <Control
                                    key={question.blockId}
                                    disabled={blocked}
                                    checked={picked.has(question.blockId)}
                                    onChange={() => toggle(question.blockId)}
                                    label={`題目 ${at + 1}：${
                                        questionOf(
                                            state,
                                            candidate,
                                            question.blockId
                                        )?.content.trim() || "（尚未輸入題幹）"
                                    }`}
                                />
                            ))}
                        </fieldset>
                    );
                })}
            </Stack>
            <Group justify="space-between" mt="md">
                <span className={styles.note} role="status">
                    已選 {picked.size} 題
                </span>
                <Group gap="sm">
                    <Button variant="default" onClick={onClose}>
                        取消
                    </Button>
                    <Button
                        disabled={picked.size === 0 || picked.size > max}
                        onClick={() => {
                            run((current) =>
                                pickReferences(
                                    current,
                                    page.id,
                                    node.id,
                                    picked
                                )
                            );
                            onClose();
                        }}
                    >
                        確定
                    </Button>
                </Group>
            </Group>
        </Modal>
    );
}
