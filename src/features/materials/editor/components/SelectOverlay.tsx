import styles from "./EditorCanvas.module.css";

/**
 * Covers a piece of canvas content and makes it selectable by mouse and
 * keyboard. Not a <button>: Firefox will not start a drag from one, and
 * questions are dragged by this surface.
 */
export default function SelectOverlay({
    label,
    selected,
    onSelect,
}: {
    label: string;
    selected: boolean;
    onSelect: () => void;
}) {
    return (
        <div
            role="button"
            tabIndex={0}
            className={styles.overlay}
            aria-label={label}
            aria-pressed={selected}
            onClick={(event) => {
                event.stopPropagation();
                onSelect();
            }}
            onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                onSelect();
            }}
        />
    );
}
