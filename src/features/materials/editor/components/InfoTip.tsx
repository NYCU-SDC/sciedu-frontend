import { Tooltip } from "@mantine/core";
import { Info } from "lucide-react";
import styles from "./EditorPanel.module.css";

/** Explanation behind an ⓘ button, shown on hover, focus or touch. */
export default function InfoTip({
    about,
    children,
}: {
    about: string;
    children: string;
}) {
    return (
        <Tooltip
            label={children}
            multiline
            w={280}
            withArrow
            events={{ hover: true, focus: true, touch: true }}
        >
            <button
                type="button"
                className={styles.info}
                aria-label={`說明：${about}`}
            >
                <Info aria-hidden="true" />
            </button>
        </Tooltip>
    );
}
