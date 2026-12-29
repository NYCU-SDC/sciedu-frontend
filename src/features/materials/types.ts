/**
 * Material editor v2 contract types.
 *
 * Mirrors `sciedu-api` `service/materials.tsp` and `service/courses.tsp`
 * (origin/main 2ccaadb). Keep field names and unions in sync with the spec;
 * do not add client-only fields here.
 *
 * TODO(sciedu-api#30): image nodes gain `llmDescription` and the leading
 * reading-group becomes optional. Update these types once that lands.
 */

/** Course document revision. Starts at 1 and advances once per save. */
export type Revision = number;

/** SciLLM preset identifier, persisted verbatim. */
export type PresetId = string;

export type CourseStatus = "DRAFT" | "PUBLISHED" | "ARCHIVED";

// ---------------------------------------------------------------------------
// Course presentation and preset
// ---------------------------------------------------------------------------

export type CourseProfile = "general" | "sciarg" | "ccm";

export type ChatOverride = {
    greeting: string;
    /** At most three; an empty array disables suggestions. */
    suggestions: string[];
};

export type ChatAppearance = ChatOverride & {
    /** 25 to 40. */
    ratioPercent: number;
    name: string;
};

export type CoursePresentation = {
    version: 2;
    profile: CourseProfile;
    navigation: "stepper";
    /** null preserves the legacy name, greeting and width ratio. */
    chatAppearance: ChatAppearance | null;
};

/** GET /api/chat/presets */
export type ChatPreset = { id: PresetId; description: string };

export type PresetAvailability = "AVAILABLE" | "REMOVED" | "UNKNOWN";

export type PresetState =
    | {
          selection: "UNSELECTED" | "LEGACY_UNCONFIRMED";
          presetId: null;
          availability: null;
      }
    | {
          selection: "SELECTED";
          presetId: PresetId;
          availability: PresetAvailability;
      };

export type Warning = {
    /** e.g. PRESET_REMOVED, PRESET_AVAILABILITY_UNKNOWN, CORRECT_ANSWER_NOT_COPIED. */
    code: string;
    message: string;
};

export type EditBlockedReason = "FORMALLY_USED" | "LEGACY_USAGE_UNCONFIRMED";

export type CourseEditability = {
    editable: boolean;
    /** null when editable. */
    editBlockedReason: EditBlockedReason | null;
};

// ---------------------------------------------------------------------------
// Page nodes
// ---------------------------------------------------------------------------

export type Stage =
    | "initial"
    | "argumentation"
    | "simulation"
    | "final"
    | "ccm-initial"
    | "ccm-observation"
    | "ccm-discussion"
    | "ccm-final";

export type SimulationId = "dark-room-v1" | "ccm-heart-v1" | "ccm-marrow-v1";

export type TextNode = {
    kind: "text";
    id: string;
    blockId: string;
    format: "markdown";
};

export type ImageNode = {
    kind: "image";
    id: string;
    blockId: string;
    alt: string;
    caption: string;
};

export type QuestionInput =
    | { kind: "text" }
    | { kind: "choice" }
    /** 2 to 10 unique options; submissions still use textAnswer. */
    | { kind: "text-choice"; options: string[] };

export type QuestionNode = {
    kind: "question";
    id: string;
    blockId: string;
    label: string;
    input: QuestionInput;
};

export type SimulationNode = {
    kind: "simulation";
    id: string;
    simulationId: SimulationId;
};

export type AnswerReference = {
    /** A preceding page in the same course. */
    pageId: string;
    /** The target page's QUESTION block. */
    questionBlockId: string;
    label: string;
};

export type AnswerReferenceNode = {
    kind: "answer-reference";
    id: string;
    title: string;
} & (
    | { display: "single"; references: [AnswerReference] }
    /** 1 to 12 references. */
    | { display: "table"; references: AnswerReference[] }
);

export type ReadingChildNode = TextNode | ImageNode | SimulationNode;

export type ReadingGroupNode = {
    kind: "reading-group";
    id: string;
    /** At least one text node; no nested groups. */
    children: ReadingChildNode[];
};

/** Top-level page node: one reading-group, then at most one answer-reference, then questions. */
export type PageNode = ReadingGroupNode | AnswerReferenceNode | QuestionNode;

export type PageLayout = {
    reading: "split" | "stacked";
    /** row allows at most three questions. */
    questions: "row" | "column";
};

export type PagePresentation = {
    version: 2;
    stage: Stage | null;
    mentalSet: 1 | 2 | null;
    notice: "ccm-linear-test" | null;
    preview?: boolean;
    previewLabel?: string;
    chatEnabled: boolean;
    /** null inherits the course defaults. */
    chatOverride: ChatOverride | null;
    /** TEXT resource IDs used only as chat context. */
    contextTextIds: string[];
    layout: PageLayout;
    nodes: PageNode[];
};

// ---------------------------------------------------------------------------
// Save request (DocumentInput)
// ---------------------------------------------------------------------------

export type BlockType = "TEXT" | "MEDIA" | "QUESTION";

export type BlockInput =
    | {
          id: string;
          resourceId: string;
          type: "TEXT" | "MEDIA";
          required: false;
      }
    | { id: string; resourceId: string; type: "QUESTION"; required: boolean };

export type PageInput = {
    id: string;
    title: string;
    /** Array order is the only displayOrder source. */
    blocks: BlockInput[];
    presentation: PagePresentation;
};

export type DocumentInput = {
    schemaVersion: 2;
    code: string;
    title: string;
    description?: string;
    presentation: CoursePresentation;
    /** Omit to keep the selection; null clears it to UNSELECTED. */
    presetId?: PresetId | null;
    /** Array order is the only page-order source. */
    pages: PageInput[];
};

export type SaveDocumentRequest = {
    expectedRevision: Revision;
    document: DocumentInput;
};

export type CopyCourseRequest = {
    expectedSourceRevision: Revision;
    code: string;
    title: string;
};

// ---------------------------------------------------------------------------
// Editor response (EditorDocument)
// ---------------------------------------------------------------------------

export type PageBlock = {
    id: string;
    pageId: string;
    type: BlockType;
    resourceId: string;
    displayOrder: number;
    required: boolean;
    createdAt: string;
    updatedAt: string;
};

export type EditorPage = {
    id: string;
    title: string;
    displayOrder: number;
    blocks: PageBlock[];
    presentation: PagePresentation;
    createdAt: string;
    updatedAt: string;
};

export type TextContent = {
    id: string;
    type: "TEXT";
    content: string;
};

export type QuestionType = "CHOICE" | "TEXT";

export type QuestionOption = {
    id: string;
    label: string;
    content: string;
};

export type QuestionResource = {
    id: string;
    type: QuestionType;
    content: string;
    options?: QuestionOption[];
};

export type MediaResource = {
    id: string;
    type: "MEDIA";
    url: string;
    mimeType: string;
    sizeBytes: number;
    width?: number;
    height?: number;
    sha256?: string;
};

export type Resources = {
    texts: TextContent[];
    questions: QuestionResource[];
    media: MediaResource[];
};

export type EditorDocument = CourseEditability & {
    schemaVersion: 2;
    id: string;
    revision: Revision;
    code: string;
    title: string;
    description?: string;
    status: CourseStatus;
    presentation: CoursePresentation;
    preset: PresetState;
    pages: EditorPage[];
    resources: Resources;
    warnings?: Warning[];
    createdAt: string;
    updatedAt: string;
};

// ---------------------------------------------------------------------------
// Course list
// ---------------------------------------------------------------------------

/** A course as listed by the API. v2 fields are absent on legacy courses. */
export type Course = {
    id: string;
    code: string;
    title: string;
    description?: string;
    revision?: Revision;
    presentation?: CoursePresentation;
    preset?: PresetState;
    status: CourseStatus;
    createdAt: string;
    updatedAt: string;
};

export type CourseListItem = Course & CourseEditability;
