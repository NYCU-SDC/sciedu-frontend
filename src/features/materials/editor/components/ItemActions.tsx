import { ActionIcon } from "@mantine/core";
import { ArrowDown, ArrowUp, X } from "lucide-react";

type Props = {
    /** Names the item in button labels, e.g. 「上移第 1 項」. */
    name: string;
    index: number;
    count: number;
    onMove: (to: number) => void;
    onDelete: () => void;
    deleteBlocked?: string;
};

/** Move up, move down and remove buttons for a row in a list. */
export default function ItemActions({
    name,
    index,
    count,
    onMove,
    onDelete,
    deleteBlocked,
}: Props) {
    const common = {
        size: "sm",
        variant: "subtle",
        color: "gray",
    } as const;
    return (
        <>
            <ActionIcon
                {...common}
                aria-label={`上移${name}`}
                disabled={index === 0}
                onClick={() => onMove(index - 1)}
            >
                <ArrowUp size={14} aria-hidden="true" />
            </ActionIcon>
            <ActionIcon
                {...common}
                aria-label={`下移${name}`}
                disabled={index === count - 1}
                onClick={() => onMove(index + 1)}
            >
                <ArrowDown size={14} aria-hidden="true" />
            </ActionIcon>
            <ActionIcon
                {...common}
                aria-label={`刪除${name}`}
                disabled={deleteBlocked !== undefined}
                title={deleteBlocked}
                onClick={onDelete}
            >
                <X size={14} aria-hidden="true" />
            </ActionIcon>
        </>
    );
}
