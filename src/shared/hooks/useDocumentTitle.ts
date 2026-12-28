import { useEffect } from "react";

const APP_MODE: "edu" | "llm" | "dev" = import.meta.env.VITE_APP_MODE;

const APP_NAME = APP_MODE === "llm" ? "SciLLM" : "SciEdu";

/**
 * Sets `document.title` to `"<title> - SciEdu"` while the component is mounted.
 * Unmounting brings back the title from before, so a view on top of a page
 * (like the material preview) does not lose the page's own.
 * Passing an empty or undefined title falls back to just the app name.
 */
export function useDocumentTitle(title?: string) {
    useEffect(() => {
        const previous = document.title;
        document.title = title ? `${title} - ${APP_NAME}` : APP_NAME;
        return () => {
            document.title = previous.endsWith(` - ${APP_NAME}`)
                ? previous
                : APP_NAME;
        };
    }, [title]);
}
