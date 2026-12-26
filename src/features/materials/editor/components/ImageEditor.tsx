import { useId, useRef, useState } from "react";
import { Button, Loader, Textarea, TextInput } from "@mantine/core";
import { RefreshCw, TriangleAlert, Upload } from "lucide-react";
import type { ImageNode, PageInput } from "../../types";
import { LIMITS } from "../../validation";
import { useEditor } from "../EditorContext";
import {
    chooseImage,
    IMAGE_TYPES,
    imageSource,
    retryImage,
} from "../services/materialImage";
import { updateChild } from "../state/commands";
import type { Selection } from "../state/editorState";
import { resourceIdOf, type EditorIssue } from "../state/selectors";
import { FieldLabel, Messages } from "./PanelParts";
import panelStyles from "./EditorPanel.module.css";
import styles from "./ImageEditor.module.css";

export default function ImageEditor({
    page,
    child,
    at,
    issues,
}: {
    page: PageInput;
    child: ImageNode;
    at: Selection;
    issues: EditorIssue[];
}) {
    const { state, store, run } = useEditor();
    const id = useId();
    const input = useRef<HTMLInputElement>(null);
    const [dragging, setDragging] = useState(false);
    const resourceId = resourceIdOf(page, child.blockId) ?? "";
    const media = state.media[resourceId];
    const status = media?.status ?? "ready";
    const failed = status === "failed" || status === "unsupported";
    const chat = page.presentation.chatEnabled;

    const choose = (file: File | undefined) => {
        if (file && !state.readOnly) void chooseImage(store, at, file);
    };
    const chooseButton = (label: string, primary = false) => (
        <Button
            size="xs"
            variant={primary ? "filled" : "default"}
            onClick={() => input.current?.click()}
        >
            {label}
        </Button>
    );

    return (
        <>
            <div
                className={styles.drop}
                data-error={failed || undefined}
                data-dragging={dragging || undefined}
                onDragOver={(event) => {
                    event.preventDefault();
                    setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(event) => {
                    event.preventDefault();
                    setDragging(false);
                    choose(event.dataTransfer.files[0]);
                }}
            >
                <input
                    ref={input}
                    type="file"
                    hidden
                    aria-label="選擇圖片檔案"
                    accept={IMAGE_TYPES.join(",")}
                    onChange={(event) => {
                        choose(event.currentTarget.files?.[0]);
                        // Lets the same file be chosen again.
                        event.currentTarget.value = "";
                    }}
                />
                {dragging ? (
                    <>
                        <Upload aria-hidden="true" />
                        <strong>放開以上傳</strong>
                    </>
                ) : status === "missing" ? (
                    <>
                        <Upload aria-hidden="true" />
                        <span>拖曳圖片到這裡，或</span>
                        {chooseButton("選擇圖片", true)}
                    </>
                ) : status === "uploading" ? (
                    <>
                        <Loader size="sm" />
                        <strong role="status">上傳中⋯</strong>
                        <small>{media?.fileName}</small>
                    </>
                ) : failed ? (
                    <>
                        <strong role="alert">
                            <TriangleAlert aria-hidden="true" />
                            {media?.error}
                        </strong>
                        <small>{media?.fileName}</small>
                        <div className={panelStyles.row}>
                            {status === "failed" && (
                                <Button
                                    size="xs"
                                    leftSection={
                                        <RefreshCw
                                            size={14}
                                            aria-hidden="true"
                                        />
                                    }
                                    onClick={() =>
                                        void retryImage(store, resourceId)
                                    }
                                >
                                    重試
                                </Button>
                            )}
                            {chooseButton(
                                status === "failed"
                                    ? "更換圖片"
                                    : "選擇其他圖片"
                            )}
                        </div>
                    </>
                ) : (
                    <>
                        <img src={imageSource(resourceId, media)} alt="" />
                        <small>{media?.fileName}</small>
                        {chooseButton("更換圖片")}
                    </>
                )}
                {(dragging || status === "missing") && (
                    <small>JPEG、PNG、WebP，最大 10 MiB</small>
                )}
            </div>
            <div>
                <FieldLabel
                    htmlFor={`${id}-alt`}
                    required={chat}
                    info={
                        chat
                            ? "LLM 看不到圖片，會讀這段文字來理解圖片內容；看不到圖片的學生也會用到。"
                            : "看不到圖片的學生會讀到這段文字。這頁沒有開啟 LLM 聊天，可以不填。"
                    }
                >
                    這張圖在呈現什麼？
                </FieldLabel>
                <Textarea
                    id={`${id}-alt`}
                    autosize
                    minRows={3}
                    maxRows={10}
                    maxLength={LIMITS.alt}
                    placeholder="例如：心臟剖面圖。左半邊是右心房與右心室⋯⋯"
                    value={child.alt}
                    onChange={(event) => {
                        const { value } = event.currentTarget;
                        run((current) =>
                            updateChild(current, at, { alt: value })
                        );
                    }}
                />
            </div>
            <div>
                <FieldLabel
                    htmlFor={`${id}-caption`}
                    info="學生會看到，顯示在圖片下方。"
                >
                    圖片下方的文字（選填）
                </FieldLabel>
                <TextInput
                    id={`${id}-caption`}
                    maxLength={LIMITS.caption}
                    placeholder="例如：圖 1：心臟的四個腔室"
                    value={child.caption}
                    onChange={(event) => {
                        const { value } = event.currentTarget;
                        run((current) =>
                            updateChild(current, at, { caption: value })
                        );
                    }}
                />
            </div>
            <Messages issues={failed ? [] : issues} />
            {status !== "ready" && (
                <p className={panelStyles.hint}>
                    圖片還沒上傳完成時，教材只會存在本機，不會送到伺服器。
                </p>
            )}
        </>
    );
}
