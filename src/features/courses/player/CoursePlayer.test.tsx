// @vitest-environment jsdom
import {
    cleanup,
    fireEvent,
    render,
    screen,
    within,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MantineProvider } from "@mantine/core";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CCM_CODE } from "../../../shared/network/materialChat";
import type {
    CourseDefinition,
    CourseNavigation,
} from "../genetics/types/types";
import CoursePlayer, { type CoursePlayerProps } from "./CoursePlayer";
import type { CCMSimulationStates } from "./presentation";

vi.mock("@posthog/react", () => ({ usePostHog: () => ({ capture: vi.fn() }) }));
vi.mock("../../../shared/hooks", () => ({ useDocumentTitle: vi.fn() }));
vi.mock("../../../shared/utils/api", () => ({
    api: vi.fn(async () => ({ content: "" })),
}));
vi.mock("../genetics/components/useCourseChatController", () => ({
    useCourseChatController: () => ({}),
}));
vi.mock("../genetics/layouts/DocumentMaterial", () => ({
    default: (props: { ccmSimulationStates?: CCMSimulationStates }) => (
        <output>{JSON.stringify(props.ccmSimulationStates)}</output>
    ),
}));

const definition: CourseDefinition = {
    id: "c",
    code: CCM_CODE,
    title: "CCM",
    navigation: { variant: "stepper", mainTitle: "CCM" },
    pages: [
        {
            pageId: "p",
            pageIndex: 0,
            secondaryTitle: "心臟",
            activeNavbarTitles: [0],
            contextTextIds: [],
            request: {
                type: "document",
                stage: "ccm-observation",
                mentalSet: 1,
                notice: null,
                preview: false,
                chatEnabled: true,
                layout: { reading: "stacked", questions: "column" },
                reading: [
                    {
                        kind: "simulation",
                        id: "s",
                        simulationId: "ccm-heart-v1",
                    },
                ],
                answerReference: null,
                questions: [],
            },
        },
    ],
};

beforeEach(() => {
    sessionStorage.clear();
    localStorage.clear();
    window.matchMedia = vi.fn().mockReturnValue({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
    });
});
afterEach(cleanup);

function renderPlayer(props: Partial<CoursePlayerProps> = {}) {
    return render(
        <MantineProvider>
            <QueryClientProvider client={new QueryClient()}>
                <MemoryRouter>
                    <CoursePlayer
                        definition={definition}
                        chatScope={{
                            account: "student",
                            experimentId: "e",
                            courseId: "c",
                        }}
                        onComplete={vi.fn()}
                        {...props}
                    />
                </MemoryRouter>
            </QueryClientProvider>
        </MantineProvider>
    );
}

it("starts a v2 CCM page with its simulation's initial state, before any interaction", async () => {
    renderPlayer();
    const state = (await screen.findByRole("status")).textContent;
    expect(JSON.parse(state!)).toEqual({
        "ccm-heart-v1": { position: 0, speed: 0.65 },
    });
});

const navigations: CourseNavigation[] = [
    { variant: "stepper", mainTitle: "CCM" },
    { variant: "classic", mainTitle: "遺傳學", sectionTitles: ["概念"] },
];
it.each(navigations)(
    "links back to the course home from the $variant navbar",
    (navigation) => {
        renderPlayer({ definition: { ...definition, navigation } });
        const navbar = screen.getByRole("navigation", { name: "教材進度" });
        expect(
            within(navbar)
                .getByRole("link", { name: "返回教材首頁" })
                .getAttribute("href")
        ).toBe("/courses");
    }
);

it("shows the practice notice and restart in the footer", () => {
    const onRestart = vi.fn();
    renderPlayer({ practice: true, onRestart });
    const footer = within(screen.getByRole("contentinfo"));
    expect(footer.getByText("本機練習，不計正式成績")).toBeTruthy();
    fireEvent.click(footer.getByRole("button", { name: "重新練習" }));
    expect(onRestart).toHaveBeenCalledOnce();
});

it("keeps the practice notice without a restart when reviewing a round", () => {
    renderPlayer({ practice: true, reviewMode: true });
    expect(screen.getByText("本機練習，不計正式成績")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "重新練習" })).toBeNull();
});

it("shows no practice notice in a standard run", () => {
    renderPlayer();
    expect(screen.queryByText("本機練習，不計正式成績")).toBeNull();
    expect(screen.queryByRole("button", { name: "重新練習" })).toBeNull();
});
