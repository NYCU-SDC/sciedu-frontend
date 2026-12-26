import { useEditor } from "../EditorContext";
import PageSettingsPanel from "./PageSettingsPanel";

export default function PropertiesPanel() {
    const { state } = useEditor();
    const { pages } = state.document;
    const index = pages.findIndex(({ id }) => id === state.selection.pageId);
    const page = pages[index];
    if (!page) return null;
    return <PageSettingsPanel key={page.id} page={page} index={index} />;
}
