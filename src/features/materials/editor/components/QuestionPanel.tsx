import { useId, useState } from "react";
import {
    ActionIcon,
    Alert,
    Button,
    SegmentedControl,
    Textarea,
    TextInput,
} from "@mantine/core";
import { Plus, X } from "lucide-react";
import type { PageInput, QuestionNode } from "../../types";
import { LIMITS } from "../../validation";
import { useEditor } from "../EditorContext";
import {
    deleteNode,
    moveQuestion,
    setQuestionContent,
    updateQuestion,
} from "../state/commands";
import {
    questionNodes,
    questionOf,
    referencesTo,
    savingIssues,
} from "../state/selectors";
import { Controls, FieldLabel, Messages, SelectedHeading } from "./PanelParts";
import styles from "./EditorPanel.module.css";

/** CreateQuestionRequest.content in sciedu-api. */
const MAX_STEM_LENGTH = 2000;

export default function QuestionPanel({
    page,
    node,
}: {
    page: PageInput;
    node: QuestionNode;
}) {
    const { state, issues, run, confirm } = useEditor();
    const id = useId();
    // Keeps typed options while the author switches the answer type back and forth.
    const [spareOptions, setSpareOptions] = useState(["", ""]);

    const questions = questionNodes(page);
    const index = questions.findIndex((question) => question.id === node.id);
    const question = questionOf(state, page, node.blockId);
    const isChoice = question?.type === "CHOICE";
    const options =
        node.input.kind === "text-choice" ? node.input.options : null;

    const own = savingIssues(issues).filter(
        (issue) => issue.nodeId === node.id
    );
    const optionIssues = own.filter((issue) => issue.path.includes("/input"));
    const labelIssues = own.filter((issue) => issue.path.endsWith("/label"));
    const otherIssues = own.filter(
        (issue) => !optionIssues.includes(issue) && !labelIssues.includes(issue)
    );

    const setOptions = (next: string[]) =>
        run((current) =>
            updateQuestion(current, page.id, node.id, {
                input: { kind: "text-choice", options: next },
            })
        );
    const setAnswerType = (kind: string) => {
        if (kind === "text-choice") {
            setOptions(spareOptions);
            return;
        }
        if (options) setSpareOptions(options);
        run((current) =>
            updateQuestion(current, page.id, node.id, {
                input: { kind: "text" },
            })
        );
    };

    const remove = () => {
        const references = referencesTo(
            state.document,
            (reference) => reference.questionBlockId === node.blockId
        );
        const onConfirm = () =>
            run((current) => deleteNode(current, page.id, node.id));
        if (references.length === 0) {
            onConfirm();
            return;
        }
        const where = [
            ...new Set(
                references.map(({ pageIndex }) => `第 ${pageIndex + 1} 頁`)
            ),
        ].join("、");
        confirm({
            title: "刪除題目",
            confirmLabel: "刪除",
            body: (
                <p>
                    這題被 {references.length} 處先前回答引用（{where}
                    ）。刪除後會一併移除這些引用。
                </p>
            ),
            onConfirm,
        });
    };

    return (
        <div className={styles.panel}>
            <SelectedHeading title={`題目 ${index + 1}`} />
            {isChoice && (
                <Alert color="yellow">
                    這是有標準答案的選擇題。修改題幹或選項會遺失答案設定，所以這裡只能調整順序或刪除。
                </Alert>
            )}
            <Controls>
                <section className={styles.section}>
                    <div>
                        <FieldLabel htmlFor={`${id}-stem`}>題幹</FieldLabel>
                        <Textarea
                            id={`${id}-stem`}
                            autosize
                            minRows={4}
                            maxRows={14}
                            maxLength={MAX_STEM_LENGTH}
                            readOnly={isChoice}
                            value={question?.content ?? ""}
                            error={otherIssues.length > 0}
                            onChange={(event) => {
                                const { value } = event.currentTarget;
                                run((current) =>
                                    setQuestionContent(
                                        current,
                                        page.id,
                                        node.id,
                                        value
                                    )
                                );
                            }}
                        />
                        <Messages issues={otherIssues} />
                    </div>
                    <div>
                        <FieldLabel
                            htmlFor={`${id}-label`}
                            info="顯示在題號後面，例如「題目 1｜你的觀察」。留空就只顯示題號。"
                        >
                            題目名稱（選填）
                        </FieldLabel>
                        <TextInput
                            id={`${id}-label`}
                            maxLength={LIMITS.label}
                            value={node.label}
                            error={labelIssues.length > 0}
                            onChange={(event) => {
                                const { value } = event.currentTarget;
                                run((current) =>
                                    updateQuestion(current, page.id, node.id, {
                                        label: value,
                                    })
                                );
                            }}
                        />
                        <Messages issues={labelIssues} />
                    </div>
                    {isChoice ? (
                        <div>
                            <FieldLabel>選項</FieldLabel>
                            <ul className={styles.list}>
                                {question.options?.map((option) => (
                                    <li key={option.id}>
                                        {option.label}. {option.content}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    ) : (
                        <div>
                            <FieldLabel info="選項作答會顯示選項給學生點選，但答案仍以文字送出。">
                                作答方式
                            </FieldLabel>
                            <SegmentedControl
                                fullWidth
                                aria-label="作答方式"
                                data={[
                                    { value: "text", label: "文字作答" },
                                    { value: "text-choice", label: "選項作答" },
                                ]}
                                value={options ? "text-choice" : "text"}
                                onChange={setAnswerType}
                            />
                        </div>
                    )}
                    {!isChoice && options && (
                        <div>
                            <FieldLabel>
                                {`選項（${LIMITS.textChoiceOptionsMin}–${LIMITS.textChoiceOptionsMax} 個，不可重複）`}
                            </FieldLabel>
                            <div className={styles.list}>
                                {options.map((option, at) => (
                                    <div className={styles.optionRow} key={at}>
                                        <TextInput
                                            aria-label={`選項 ${at + 1}`}
                                            maxLength={LIMITS.textChoiceOption}
                                            value={option}
                                            error={optionIssues.some((issue) =>
                                                issue.path.endsWith(
                                                    `/options/${at}`
                                                )
                                            )}
                                            onChange={(event) =>
                                                setOptions(
                                                    options.map(
                                                        (other, index) =>
                                                            index === at
                                                                ? event
                                                                      .currentTarget
                                                                      .value
                                                                : other
                                                    )
                                                )
                                            }
                                        />
                                        <ActionIcon
                                            variant="subtle"
                                            color="gray"
                                            size="lg"
                                            aria-label={`刪除選項 ${at + 1}`}
                                            disabled={
                                                options.length <=
                                                LIMITS.textChoiceOptionsMin
                                            }
                                            onClick={() =>
                                                setOptions(
                                                    options.filter(
                                                        (__option, other) =>
                                                            other !== at
                                                    )
                                                )
                                            }
                                        >
                                            <X size={14} aria-hidden="true" />
                                        </ActionIcon>
                                    </div>
                                ))}
                                <div>
                                    <Button
                                        size="compact-sm"
                                        variant="default"
                                        leftSection={
                                            <Plus
                                                size={14}
                                                aria-hidden="true"
                                            />
                                        }
                                        disabled={
                                            options.length >=
                                            LIMITS.textChoiceOptionsMax
                                        }
                                        onClick={() =>
                                            setOptions([...options, ""])
                                        }
                                    >
                                        選項
                                    </Button>
                                </div>
                            </div>
                            <Messages issues={optionIssues} />
                        </div>
                    )}
                </section>
                <section className={styles.section}>
                    <h3>題目操作</h3>
                    <div className={styles.row}>
                        <Button
                            size="xs"
                            variant="default"
                            disabled={index <= 0}
                            onClick={() =>
                                run((current) =>
                                    moveQuestion(
                                        current,
                                        page.id,
                                        node.id,
                                        index - 1
                                    )
                                )
                            }
                        >
                            上移
                        </Button>
                        <Button
                            size="xs"
                            variant="default"
                            disabled={index === questions.length - 1}
                            onClick={() =>
                                run((current) =>
                                    moveQuestion(
                                        current,
                                        page.id,
                                        node.id,
                                        index + 1
                                    )
                                )
                            }
                        >
                            下移
                        </Button>
                        <Button
                            size="xs"
                            variant="outline"
                            color="red"
                            onClick={remove}
                        >
                            刪除題目
                        </Button>
                    </div>
                </section>
            </Controls>
        </div>
    );
}
