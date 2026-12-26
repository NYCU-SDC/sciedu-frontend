import QuizCard from "../../../courses/genetics/components/QuizCard";
import { formatQuestionTitle } from "../../../courses/genetics/services/formatQuestionTitle";
import type { PageInput, QuestionNode } from "../../types";
import { useEditor } from "../EditorContext";
import { questionOf } from "../state/selectors";
import styles from "./EditorCanvas.module.css";

/** The student question card, with nothing to interact with. */
export default function QuestionView({
    page,
    node,
    index,
}: {
    page: PageInput;
    node: QuestionNode;
    index: number;
}) {
    const { state } = useEditor();
    const question = questionOf(state, page, node.blockId);
    const content = question?.content.trim()
        ? question.content
        : "（尚未輸入題幹）";
    // The card keys choices by text, so unfinished options must be made unique.
    const choices =
        node.input.kind === "text-choice"
            ? [
                  ...new Set(
                      node.input.options.map(
                          (option, at) =>
                              option.trim() || `（空白選項 ${at + 1}）`
                      )
                  ),
              ]
            : undefined;

    return (
        <div inert className={styles.quizCard}>
            <QuizCard
                question={{
                    id: node.id,
                    title: formatQuestionTitle(node.label, index),
                    data: {
                        id: node.id,
                        type: question?.type ?? "TEXT",
                        content,
                        options: question?.options ?? [],
                    },
                }}
                isLoading={false}
                error={null}
                answer=""
                textChoices={choices}
                disabled
                onAnswerChange={() => {}}
            />
        </div>
    );
}
