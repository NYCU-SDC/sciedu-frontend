import { useId, useState } from "react";
import {
    Collapse,
    SegmentedControl,
    Select,
    Switch,
    TextInput,
} from "@mantine/core";
import { ChevronRight } from "lucide-react";
import type { PageInput, PageLayout, Stage } from "../../types";
import { LIMITS } from "../../validation";
import { useEditor } from "../EditorContext";
import {
    setChatEnabled,
    setLayout,
    setPageTitle,
    updatePageSettings,
    type PageSettings,
} from "../state/commands";
import { questionNodes, readingGroup } from "../state/selectors";
import InfoTip from "./InfoTip";
import { Controls, FieldLabel, Messages } from "./PanelParts";
import PresetPicker from "./PresetPicker";
import styles from "./EditorPanel.module.css";

const STAGES: { value: Stage; label: string }[] = [
    { value: "initial", label: "初步想法（initial）" },
    { value: "argumentation", label: "論證（argumentation）" },
    { value: "simulation", label: "模擬（simulation）" },
    { value: "final", label: "總結（final）" },
    { value: "ccm-initial", label: "CCM 初步想法（ccm-initial）" },
    { value: "ccm-observation", label: "CCM 觀察（ccm-observation）" },
    { value: "ccm-discussion", label: "CCM 討論（ccm-discussion）" },
    { value: "ccm-final", label: "CCM 總結（ccm-final）" },
];

/** Shown when nothing on the canvas is selected. */
export default function PageSettingsPanel({
    page,
    index,
}: {
    page: PageInput;
    index: number;
}) {
    const { state, issues, run } = useEditor();
    const [advanced, setAdvanced] = useState(false);
    const id = useId();
    const { presentation } = page;
    const { layout } = presentation;
    const questionCount = questionNodes(page).length;
    const tooManyForRow = questionCount > LIMITS.rowQuestions;

    const pageIssues = issues.filter(
        (issue) => issue.pageId === page.id && issue.nodeId === null
    );
    const titleIssues = pageIssues.filter((issue) =>
        issue.path.endsWith("/title")
    );
    const chatIssues = pageIssues.filter((issue) =>
        issue.path.endsWith("/chatEnabled")
    );
    const otherIssues = pageIssues.filter(
        (issue) =>
            !titleIssues.includes(issue) &&
            !chatIssues.includes(issue) &&
            issue.severity !== "publish"
    );

    const changeLayout = (patch: Partial<PageLayout>) =>
        run((current) => setLayout(current, page.id, patch));
    const changeSettings = (settings: PageSettings) =>
        run((current) => updatePageSettings(current, page.id, settings));

    const hasSimulation = readingGroup(page)?.children.some(
        (child) => child.kind === "simulation"
    );

    return (
        <div className={styles.panel}>
            <div className={styles.heading}>
                <span>頁面設定</span>
                <h2>第 {index + 1} 頁</h2>
            </div>
            <Messages issues={otherIssues} />
            <Controls>
                <div>
                    <FieldLabel htmlFor={`${id}-title`}>頁面標題</FieldLabel>
                    <TextInput
                        id={`${id}-title`}
                        value={page.title}
                        maxLength={LIMITS.pageTitle}
                        error={titleIssues.length > 0}
                        onChange={(event) => {
                            const { value } = event.currentTarget;
                            run((current) =>
                                setPageTitle(current, page.id, value)
                            );
                        }}
                    />
                    <Messages issues={titleIssues} />
                </div>

                <section className={styles.section}>
                    <h3>
                        版型
                        <InfoTip about="版型">
                            {`閱讀區決定圖文卡裡文字和圖片／模擬的排法；題目排列決定題目卡的方向，橫向最多 ${LIMITS.rowQuestions} 題。`}
                        </InfoTip>
                    </h3>
                    <div>
                        <FieldLabel>閱讀區</FieldLabel>
                        <SegmentedControl
                            fullWidth
                            aria-label="閱讀區"
                            data={[
                                { value: "split", label: "左右分欄" },
                                { value: "stacked", label: "上下排列" },
                            ]}
                            value={layout.reading}
                            onChange={(reading) => changeLayout({ reading })}
                        />
                    </div>
                    <div>
                        <FieldLabel>題目排列</FieldLabel>
                        <SegmentedControl
                            fullWidth
                            aria-label="題目排列"
                            data={[
                                {
                                    value: "row",
                                    label: "橫向",
                                    disabled: tooManyForRow,
                                },
                                { value: "column", label: "縱向" },
                            ]}
                            value={layout.questions}
                            onChange={(questions) =>
                                changeLayout({ questions })
                            }
                        />
                        {tooManyForRow && (
                            <p className={styles.hint}>
                                這頁有 {questionCount} 題，橫向最多{" "}
                                {LIMITS.rowQuestions} 題。
                            </p>
                        )}
                    </div>
                </section>

                <section className={styles.section}>
                    <h3>
                        聊天
                        <InfoTip about="聊天">
                            開啟後，學生在這一頁可以和 AI 對話，由 AI 先開口。AI
                            會讀到這一頁的文字、圖片說明和模擬設定，以及整份教材的題目和學生自己的回答。
                        </InfoTip>
                    </h3>
                    <SegmentedControl
                        fullWidth
                        aria-label="聊天"
                        data={[
                            { value: "off", label: "關閉" },
                            { value: "llm", label: "LLM 聊天" },
                            {
                                value: "peer",
                                label: "同儕聊天",
                                disabled: true,
                            },
                        ]}
                        value={presentation.chatEnabled ? "llm" : "off"}
                        onChange={(value) =>
                            run((current) =>
                                setChatEnabled(
                                    current,
                                    page.id,
                                    value === "llm"
                                )
                            )
                        }
                    />
                    <p className={styles.hint}>同儕聊天尚未開放。</p>
                    {presentation.chatEnabled && <PresetPicker />}
                    <Messages issues={chatIssues} />
                </section>
            </Controls>
            <section className={styles.section}>
                <button
                    type="button"
                    className={styles.disclosure}
                    aria-expanded={advanced}
                    onClick={() => setAdvanced(!advanced)}
                >
                    進階設定
                    <ChevronRight aria-hidden="true" />
                </button>
                <Collapse expanded={advanced}>
                    <Controls>
                        <div className={styles.panel}>
                            <Select
                                label="階段（stage）"
                                placeholder="不設定"
                                clearable
                                disabled={state.readOnly}
                                data={STAGES}
                                value={presentation.stage}
                                onChange={(stage) => changeSettings({ stage })}
                            />
                            <Select
                                label="Mental Set"
                                placeholder="不設定"
                                clearable
                                disabled={state.readOnly}
                                data={["1", "2"]}
                                value={
                                    presentation.mentalSet === null
                                        ? null
                                        : `${presentation.mentalSet}`
                                }
                                onChange={(value) =>
                                    changeSettings({
                                        mentalSet:
                                            value === "1"
                                                ? 1
                                                : value === "2"
                                                  ? 2
                                                  : null,
                                    })
                                }
                            />
                            <Select
                                label="頁面提示（notice）"
                                placeholder="不顯示提示"
                                clearable
                                disabled={state.readOnly}
                                data={[
                                    {
                                        value: "ccm-linear-test",
                                        label: "CCM 線性測試提示",
                                    },
                                ]}
                                value={presentation.notice}
                                onChange={(notice) =>
                                    changeSettings({ notice })
                                }
                            />
                            <Switch
                                label="靜態示意頁"
                                description={
                                    hasSimulation
                                        ? "這頁有模擬，不能設為靜態示意頁。"
                                        : "圖片上方會標示這是示意圖。"
                                }
                                disabled={
                                    hasSimulation && !presentation.preview
                                }
                                checked={presentation.preview ?? false}
                                onChange={(event) =>
                                    changeSettings({
                                        preview: event.currentTarget.checked,
                                        // Without a label the student page
                                        // falls back to a SciArg sentence.
                                        previewLabel:
                                            presentation.previewLabel ??
                                            "靜態示意圖",
                                    })
                                }
                            />
                            {presentation.preview && (
                                <TextInput
                                    label="示意圖的標示文字"
                                    maxLength={LIMITS.previewLabel}
                                    value={presentation.previewLabel ?? ""}
                                    onChange={(event) =>
                                        changeSettings({
                                            previewLabel:
                                                event.currentTarget.value,
                                        })
                                    }
                                />
                            )}
                        </div>
                    </Controls>
                </Collapse>
            </section>
        </div>
    );
}
