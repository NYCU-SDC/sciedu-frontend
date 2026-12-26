import { useEditor } from "../EditorContext";
import { findNode } from "../state/selectors";
import AnswerReferencePanel from "./AnswerReferencePanel";
import PageSettingsPanel from "./PageSettingsPanel";
import QuestionPanel from "./QuestionPanel";
import ReadingCardPanel from "./ReadingCardPanel";

export default function PropertiesPanel({
    onPickReferences,
}: {
    onPickReferences: () => void;
}) {
    const { state } = useEditor();
    const { pages } = state.document;
    const index = pages.findIndex(({ id }) => id === state.selection.pageId);
    const page = pages[index];
    if (!page) return null;
    const node = findNode(page, state.selection.nodeId);
    switch (node?.kind) {
        case "reading-group":
            return <ReadingCardPanel key={node.id} page={page} node={node} />;
        case "question":
            return <QuestionPanel key={node.id} page={page} node={node} />;
        case "answer-reference":
            return (
                <AnswerReferencePanel
                    key={node.id}
                    page={page}
                    node={node}
                    onPick={onPickReferences}
                />
            );
        default:
            return (
                <PageSettingsPanel key={page.id} page={page} index={index} />
            );
    }
}
