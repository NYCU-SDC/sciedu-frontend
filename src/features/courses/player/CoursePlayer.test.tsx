// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MantineProvider } from "@mantine/core";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { CCM_CODE } from "../../../shared/network/materialChat";
import type { CourseDefinition } from "../genetics/types/types";
import CoursePlayer from "./CoursePlayer";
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

it("starts a v2 CCM page with its simulation's initial state, before any interaction", async () => {
    render(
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
                    />
                </MemoryRouter>
            </QueryClientProvider>
        </MantineProvider>
    );
    const state = (await screen.findByRole("status")).textContent;
    expect(JSON.parse(state!)).toEqual({
        "ccm-heart-v1": { position: 0, speed: 0.65 },
    });
});
