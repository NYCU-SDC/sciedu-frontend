import { Activity, Image as ImageIcon, TriangleAlert } from "lucide-react";
import ReactMarkdown from "react-markdown";
import type {
    PageInput,
    ReadingChildNode,
    ReadingGroupNode,
} from "../../types";
import { useEditor } from "../EditorContext";
import { imageSource } from "../services/materialImage";
import {
    resourceIdOf,
    savingIssues,
    SIMULATION_LABELS,
} from "../state/selectors";
import SelectOverlay from "./SelectOverlay";
import styles from "./EditorCanvas.module.css";

const KIND_LABELS = { text: "文字", image: "圖片", simulation: "模擬" };

function ChildContent({
    page,
    child,
}: {
    page: PageInput;
    child: ReadingChildNode;
}) {
    const { state } = useEditor();
    if (child.kind === "simulation")
        return (
            <div className={styles.media}>
                <Activity aria-hidden="true" />
                {SIMULATION_LABELS[child.simulationId]}
                <small>學生端會顯示互動模擬</small>
            </div>
        );

    const resourceId = resourceIdOf(page, child.blockId) ?? "";
    if (child.kind === "text") {
        const content = state.texts[resourceId] ?? "";
        return content.trim() ? (
            <div className={styles.markdown}>
                <ReactMarkdown>{content}</ReactMarkdown>
            </div>
        ) : (
            <p className={styles.placeholder}>（空白文字，點選後在右側輸入）</p>
        );
    }

    const media = state.media[resourceId];
    switch (media?.status) {
        case "missing":
            return (
                <div className={styles.media}>
                    <ImageIcon aria-hidden="true" />
                    尚未選擇圖片
                </div>
            );
        case "failed":
        case "unsupported":
            return (
                <div className={styles.media} data-error>
                    <TriangleAlert aria-hidden="true" />
                    {media.error}
                    <small>{media.fileName}</small>
                </div>
            );
        default:
            return (
                <figure className={styles.figure}>
                    <div
                        className={styles.media}
                        data-uploading={
                            media?.status === "uploading" || undefined
                        }
                    >
                        <img
                            src={imageSource(resourceId, media)}
                            alt={child.alt || "教材圖片"}
                        />
                        {media?.status === "uploading" && <span>上傳中⋯</span>}
                    </div>
                    {child.caption && <figcaption>{child.caption}</figcaption>}
                </figure>
            );
    }
}

/** Images next to each other share a row, as on the student page. */
function groupImages(children: ReadingChildNode[]): ReadingChildNode[][] {
    const groups: ReadingChildNode[][] = [];
    for (const child of children) {
        const last = groups.at(-1);
        if (child.kind === "image" && last?.[0].kind === "image")
            last.push(child);
        else groups.push([child]);
    }
    return groups;
}

/**
 * Same arrangement as the student page. Stacked follows the order of the
 * children; split puts texts on the left, images and then the simulation on
 * the right.
 */
export default function ReadingCardView({
    page,
    node,
}: {
    page: PageInput;
    node: ReadingGroupNode;
}) {
    const { state, store, issues } = useEditor();
    const invalid = new Set(savingIssues(issues).map((issue) => issue.childId));
    const texts = node.children.filter((child) => child.kind === "text");
    const visuals = [
        ...node.children.filter((child) => child.kind === "image"),
        ...node.children.filter((child) => child.kind === "simulation"),
    ];
    const split =
        page.presentation.layout.reading === "split" &&
        texts.length > 0 &&
        visuals.length > 0;
    const columns = split ? [texts, visuals] : [node.children];

    const renderChild = (child: ReadingChildNode) => {
        const position = node.children.indexOf(child) + 1;
        const selected = state.selection.childId === child.id;
        return (
            <div
                key={child.id}
                className={styles.child}
                data-selected={selected || undefined}
                data-error={invalid.has(child.id) || undefined}
            >
                <SelectOverlay
                    label={`選取圖文卡第 ${position} 項：${KIND_LABELS[child.kind]}`}
                    selected={selected}
                    onSelect={() =>
                        store.select({
                            pageId: page.id,
                            nodeId: node.id,
                            childId: child.id,
                        })
                    }
                />
                <div inert>
                    <ChildContent page={page} child={child} />
                </div>
            </div>
        );
    };

    return (
        <div
            className={styles.readingCard}
            data-layout={split ? "split" : "stacked"}
        >
            {columns.map((column, index) => (
                <div key={index} className={styles.stack}>
                    {groupImages(column).map((group) =>
                        group.length === 1 ? (
                            renderChild(group[0])
                        ) : (
                            <div
                                key={group[0].id}
                                className={styles.images}
                                data-image-count={group.length}
                            >
                                {group.map(renderChild)}
                            </div>
                        )
                    )}
                </div>
            ))}
        </div>
    );
}
