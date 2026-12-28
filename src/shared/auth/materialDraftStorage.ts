import { clearPersistent } from "../../features/experience/persistentStorage";
import { backendEnvironment } from "../network/materialChat";

export type MaterialDraftScope = { account: string; courseId: string };

export const MATERIAL_DRAFT_PREFIX = "sciedu-material-editor:v2:";

export function materialDraftKey(scope: MaterialDraftScope) {
    return (
        MATERIAL_DRAFT_PREFIX +
        JSON.stringify([backendEnvironment(), scope.account, scope.courseId])
    );
}

export function clearMaterialDrafts() {
    try {
        clearPersistent(MATERIAL_DRAFT_PREFIX);
    } catch {
        /* No storage available. */
    }
}
