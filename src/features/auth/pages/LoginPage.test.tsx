// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
    clearLoginReturnTo,
    loginReturnTo,
    rememberLoginReturnTo,
} from "../../../shared/auth/loginReturnTo";
import LoginPage from "./LoginPage";

const auth = vi.hoisted(() => ({
    login: vi.fn(),
    isAuthenticated: false,
    isLoading: false,
}));
vi.mock("../../../shared/auth", () => ({ useAuth: () => auth }));
vi.mock("@posthog/react", () => ({
    usePostHog: () => ({ capture: vi.fn() }),
}));

const page = () => (
    <MemoryRouter initialEntries={["/login"]}>
        <LoginPage />
    </MemoryRouter>
);

afterEach(() => {
    cleanup();
    clearLoginReturnTo();
    auth.isAuthenticated = false;
});

describe("LoginPage brand", () => {
    it.each(["/chat", "/chat/abc", "/chat?branch=1"])(
        "shows SciLLM when returning to %s",
        (path) => {
            rememberLoginReturnTo(path);
            render(page());
            expect(screen.getByText("SciLLM")).toBeTruthy();
            expect(screen.getByText("繼續使用 SciLLM 的學習")).toBeTruthy();
            expect(screen.queryByText(/SciEdu/)).toBeNull();
        }
    );

    it.each([null, "/", "/courses", "/course/ccm", "/admin", "/chatter"])(
        "shows SciEdu when returning to %s",
        (path) => {
            if (path) rememberLoginReturnTo(path);
            render(page());
            expect(screen.getByText("SciEdu")).toBeTruthy();
            expect(screen.getByText("繼續使用 SciEdu 的學習")).toBeTruthy();
            expect(screen.queryByText(/SciLLM/)).toBeNull();
        }
    );

    it("keeps the brand after a successful login clears the return path", () => {
        rememberLoginReturnTo("/chat/abc");
        const view = render(page());
        auth.isAuthenticated = true;
        view.rerender(page());
        expect(loginReturnTo()).toBe("/");
        view.rerender(page());
        expect(screen.getByText("SciLLM")).toBeTruthy();
    });
});
