import type { EditorLocale, BuiltInEditorLocale } from '../store/index.js';

export type { EditorLocale, BuiltInEditorLocale };

/**
 * Recursive partial used for translation overrides. Functions (parameterised strings such
 * as `componentSettings`) are leaves: override them whole or not at all.
 */
export type DeepPartial<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends object
    ? { [K in keyof T]?: DeepPartial<T[K]> }
    : T;

/** Per-locale translation overrides, deep-merged over the built-in dictionaries. */
export type TranslationOverrides = Partial<Record<EditorLocale, DeepPartial<TranslationSchema>>>;

export interface TranslationSchema {
  // Editor Mode & Top Level Tabs
  simpleMode: string;
  advanceMode: string;
  simpleModeTooltip: string;
  advanceModeTooltip: string;
  simpleAppearanceTitle: string;
  simpleTextColor: string;
  simpleBgColor: string;
  simpleFontSize: string;
  simpleTextAlign: string;
  simplePadding: string;
  simpleMargin: string;
  simpleWidth: string;
  simpleSwitchToAdvance: string;
  styleTab: string;
  settingsTab: string;
  aiTab: string;
  textSettings: string;
  componentSettings: (componentLabel: string) => string;
  /** Under a custom prop field whose host control is not registered (STORA-668). */
  customFieldUnknownControl: string;
  /** Under a custom prop field whose host control crashed (STORA-668). */
  customFieldControlError: string;
  resetStyle: string;
  resetStyleTooltip: string;
  collapseAll: string;
  expandAll: string;

  // Element State
  stateLabel: string;
  normal: string;
  hover: string;
  pressed: string;
  focused: string;
  editingStateBadge: (friendlyName: string, stateCode: string) => string;

  // Dimension & Layout
  dimensionSector: string;
  dimensionSectorDesc: string;
  flexSector: string;
  flexSectorDesc: string;
  typographySector: string;
  typographySectorDesc: string;
  decorationsSector: string;
  decorationsSectorDesc: string;
  motionSector: string;
  motionSectorDesc: string;
  sizingModes: string;
  widthMode: string;
  heightMode: string;
  hug: string;
  hugSub: string;
  hugTooltip: string;
  fill: string;
  fillSub: string;
  fillTooltip: string;
  fixed: string;
  fixedSub: string;
  fixedTooltip: string;
  display: string;
  displayTooltip: string;
  displayBlock: string;
  displayFlex: string;
  displayInlineFlex: string;
  displayInlineBlock: string;
  displayInline: string;
  displayGrid: string;
  displayInlineGrid: string;
  displayNone: string;
  overflow: string;
  overflowTooltip: string;
  overflowVisible: string;
  overflowHidden: string;
  overflowScroll: string;
  overflowAuto: string;
  spacingGap: string;
  rowGap: string;
  columnGap: string;

  // Spacing (Box Model)
  spacingSector: string;
  spacingSectorDesc: string;
  outerSpaceGroup: string;
  innerSpaceGroup: string;
  margin: string;
  border: string;
  padding: string;
  content: string;
  top: string;
  right: string;
  bottom: string;
  left: string;
  marginTop: string;
  marginRight: string;
  marginBottom: string;
  marginLeft: string;
  borderTopWidth: string;
  borderRightWidth: string;
  borderBottomWidth: string;
  borderLeftWidth: string;
  paddingTop: string;
  paddingRight: string;
  paddingBottom: string;
  paddingLeft: string;

  // Typography & Styling
  fontFamily: string;
  defaultFont: string;
  opacity: string;
  cornerRadius: string;
  frostedBlur: string;

  // Animation & Motion
  hoverEffect: string;
  motionCurve: string;
  duration: string;
  delay: string;

  // Heading levels
  titleSize: string;
  h1: string;
  h2: string;
  h3: string;
  h4: string;
  h5: string;
  h6: string;

  // Media / image source controls (Inspector + Traits panels)
  media: MediaTranslations;

  // AI chat panel (and the toolbar's AI running indicator)
  aiChat: AiChatTranslations;

  // Per-node click tracking ("Event Pixel" section in the inspector)
  pixelEvent: PixelEventTranslations;

  // HTML Import Modal
  importHtmlModalTitle: string;
  importHtmlModalDescription: string;
  importHtmlUploadTab: string;
  importHtmlPasteTab: string;
  importHtmlPastePlaceholder: string;
  importHtmlDragDropHint: string;
  importHtmlFileFormatsHint: string;
  importHtmlFidelityScore: string;
  importHtmlDiagnostics: string;
  importHtmlWarnings: string;
  importHtmlFallbacks: string;
  importHtmlNodeCount: string;
  importHtmlDroppedCount: string;
  importHtmlConfirmButton: string;
  importHtmlCancelButton: string;
  importHtmlFailed: string;
  importHtmlAnalyzeButton: string;
  importHtmlAnalyzing: string;
  importHtmlChangeFile: string;
  importHtmlNoDiagnostics: string;
  importHtmlDocumentPreview: string;
  importHtmlTitleLabel: string;
  importHtmlDescriptionLabel: string;
  importHtmlSnapshotMode: string;
  importHtmlSnapshotModeHint: string;
  importHtmlSnapshotFallback: string;
  effectsSector: string;
  effectsSectorDesc: string;
  effectsPlayInPreview: string;
  effectsAddPlaceholder: string;
  effectsAdd: string;
  effectsRemove: string;
  effectsEnabled: string;
  effectsUnknownPlugin: string;
  effectsLimitReached: string;
  effectsNoPlugins: string;
  effectsKeyframeAt: string;
  effectsKeyframeEase: string;
  effectsKeyframeAdd: string;
  effectsKeyframeRemove: string;
}

export interface PixelEventTranslations {
  title: string;
  remove: string;
  removeTitle: string;
  eventType: string;
  standard: string;
  custom: string;
  eventName: string;
  selectStandardEvent: string;
  customEventPlaceholder: string;
  targetPlatform: string;
  allPlatforms: string;
  save: string;
  /** Summary shown once configured; `platform` is the localized platform name. */
  summary: (eventName: string, platform: string) => string;
}

/** Strings for the image/media source controls (upload, gallery, manual URL). */
export interface MediaTranslations {
  /** Short label of the button that replaces the current image. */
  replace: string;
  replaceImageTitle: string;
  replaceImageAria: string;
  removeImage: string;
  useManualUrl: string;
  hideUrl: string;
  upload: string;
  uploadImage: string;
  uploadFromDevice: string;
  uploading: string;
  uploadingImage: string;
  uploadFailed: string;
  browseGallery: string;
  gallery: string;
  previewAlt: string;
  localImage: string;
  embeddedImage: string;
  blobFile: string;
  imageAsset: string;
  urlOrUploadPlaceholder: string;
  /** Warning shown for `file://` / drive paths; `actionLabel` is the upload/replace button label. */
  localPathWarning: (actionLabel: string) => string;
}

export interface AiChatTranslations {
  title: string;
  dockPanel: string;
  floatPanel: string;
  closePanel: string;
  attachImage: string;
  removeImage: string;
  imageUploading: string;
  imageUploadFailed: string;
  imageLimit: (max: number) => string;
  thinking: string;
  retry: string;
  somethingWentWrong: string;
  emptyState: string;
  enhancing: string;
  generatingPage: string;
  planning: string;
  providerNotReachable: string;
  enhanceFailed: string;
  enhanceInvalid: (message: string) => string;
  enhanceApplyFailed: string;
  generateFailed: string;
  generateNoSections: string;
  generateSummary: (inserted: number) => string;
  generateSummaryWithRejected: (inserted: number, rejected: number) => string;
  planInvalid: string;
  planFailed: string;
  planFallbackNotice: string;
  agentApplyFailed: string;
  agentApplied: (count: number) => string;
  agentLabel: string;
  agentStep: (step: number, maxSteps: number) => string;
  /** Live heartbeat line while the agent waits on the model or a long tool call. */
  agentProgress: (progress: {
    phase: 'model' | 'tool';
    toolName?: string;
    seconds: number;
    outputChars?: number;
  }) => string;
  agentRunningAutoApply: string;
  agentRunningReview: string;
  agentFailed: string;
  /** Retry label when an interrupted agent run can continue from its applied changes. */
  agentResume: string;
  /** Appended to the agent error when some work from the failed run was kept. */
  agentResumeHint: (applied: number, pending: number) => string;
  agentChangesReady: (count: number) => string;
  discard: string;
  apply: string;
  enhancePreview: (type: string, id: string) => string;
  enhanceNoChange: string;
  nestedContentChanged: string;
  planPreviewTitle: string;
  planSectionCount: (count: number) => string;
  planCancel: string;
  planApprove: string;
  contextChipLabel: string;
  removeContext: string;
  autoApply: string;
  modeAgentLabel: string;
  modeAgentDescription: string;
  modeAskLabel: string;
  modeAskDescription: string;
  modePlanLabel: string;
  modePlanDescription: string;
  chooseMode: string;
  placeholderAgentNode: (type: string, id: string) => string;
  placeholderAgent: string;
  placeholderPlan: string;
  placeholderChat: string;
  send: (modeLabel: string) => string;
  stop: string;
  generateButton: string;
  generateTooltip: string;
  enhanceButton: string;
  enhanceTooltip: string;
  enhanceNeedsSelection: string;
  aiRunning: string;
  busyNotice: string;
}
