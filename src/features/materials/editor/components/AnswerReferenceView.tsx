import type { AnswerReferenceNode } from "../../types";
import { useEditor } from "../EditorContext";
import { excerpt, questionOf, referenceTarget } from "../state/selectors";
import styles from "./EditorCanvas.module.css";

/** Answers do not exist while editing, so rows show where they come from. */
export default function AnswerReferenceView({
    node,
}: {
    node: AnswerReferenceNode;
}) {
    const { state } = useEditor();
    const [first] = node.references;
    const target = first && referenceTarget(state.document, first);
    const stem = target
        ? excerpt(
              questionOf(state, target.page, first.questionBlockId)?.content ??
                  "",
              24
          )
        : "已刪除的題目";

    return (
        <div inert className={styles.reference}>
            <h4>{node.title.trim() || "（未命名）"}</h4>
            {node.display === "single" ? (
                <p>
                    {first
                        ? `學生在「${stem || "尚未輸入題幹的題目"}」的回答會顯示在這裡`
                        : "尚未選擇題目"}
                </p>
            ) : (
                <table>
                    <thead>
                        <tr>
                            <th>步驟／問題</th>
                            <th>你的回答</th>
                        </tr>
                    </thead>
                    <tbody>
                        {node.references.map((reference) => (
                            <tr key={reference.questionBlockId}>
                                <th scope="row">
                                    {reference.label.trim() || "（缺少標籤）"}
                                </th>
                                <td>學生的回答會顯示在這裡</td>
                            </tr>
                        ))}
                        {node.references.length === 0 && (
                            <tr>
                                <td colSpan={2}>尚未選擇題目</td>
                            </tr>
                        )}
                    </tbody>
                </table>
            )}
        </div>
    );
}
