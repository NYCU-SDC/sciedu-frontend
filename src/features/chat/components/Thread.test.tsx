// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import Thread from "./Thread";
import type { MessageView } from "../types/chat";

afterEach(cleanup);

const opening = {
    id: "opening",
    role: "user",
    content: "開始",
    status: "completed",
    createdAt: "now",
    materialContext: { kickoff: true },
} as MessageView;
const reply = {
    id: "reply",
    role: "assistant",
    content: "第一個問題",
    status: "completed",
    createdAt: "now",
} as MessageView;

function show(messages: MessageView[], total = 1) {
    const onRegenerate = vi.fn();
    const onSwitchBranch = vi.fn();
    render(
        <Thread
            messages={messages}
            actionsDisabled={false}
            editingMessageId={null}
            editingDraft=""
            getBranchState={(id) => ({
                currentIndex: 1,
                total: id === "opening" ? total : 1,
                canGoPrev: false,
                canGoNext: total > 1,
            })}
            onSwitchBranch={onSwitchBranch}
            onEdit={vi.fn()}
            onEditingDraftChange={vi.fn()}
            onCancelEdit={vi.fn()}
            onSubmitEdit={vi.fn()}
            onRegenerate={onRegenerate}
        />
    );
    return { onRegenerate, onSwitchBranch };
}
const isAfter = (a: Element, b: Element) =>
    Boolean(b.compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING);

it("puts the hidden opening's actions under the AI reply", () => {
    const { onRegenerate, onSwitchBranch } = show([opening, reply], 2);
    const buttons = screen.getAllByRole("button", { name: "重新生成" });
    expect(buttons).toHaveLength(1);
    expect(isAfter(buttons[0], screen.getByText("第一個問題"))).toBe(true);
    expect(screen.queryByText("開始")).toBeNull();
    fireEvent.click(buttons[0]);
    expect(onRegenerate).toHaveBeenCalledWith("opening");
    fireEvent.click(screen.getByRole("button", { name: "下一個版本" }));
    expect(onSwitchBranch).toHaveBeenCalledWith("opening", "next");
});

it("shows no actions while the first reply is still streaming", () => {
    show([opening, { ...reply, status: "streaming" }]);
    expect(screen.queryByRole("button")).toBeNull();
});

it("can still ask again when the first reply failed", () => {
    const { onRegenerate } = show([
        opening,
        { ...reply, content: "", status: "failed" },
    ]);
    fireEvent.click(screen.getByRole("button", { name: "重新生成" }));
    expect(onRegenerate).toHaveBeenCalledWith("opening");
});

it("keeps the actions of a typed message above its reply", () => {
    show([
        opening,
        reply,
        {
            ...opening,
            id: "typed",
            content: "提問",
            materialContext: undefined,
        },
        { ...reply, id: "answer", content: "回答" },
    ]);
    const buttons = screen.getAllByRole("button", { name: "重新生成" });
    expect(buttons).toHaveLength(2);
    expect(isAfter(screen.getByText("回答"), buttons[1])).toBe(true);
});
