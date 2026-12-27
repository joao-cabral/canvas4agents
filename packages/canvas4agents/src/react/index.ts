/**
 * React components for canvas4agents: a canvas of sandboxed artboards with pan, zoom and sleeping
 * stills, selection with a bubble, an inspector, layers, comments and a preview mode. Import the
 * default theme once: `import 'canvas4agents/react/styles.css'`.
 */
export { captureArtboard, captureArtboardPage } from './agent/capture-artboard.js'
export {
  type AgentSession,
  type AgentSessionOptions,
  useAgentSession,
} from './agent/use-agent-session.js'
export {
  ArtboardCanvas,
  type ArtboardCanvasProps,
  type CanvasPrompt,
} from './canvas/artboard-canvas.js'
export {
  type CanvasCamera,
  type CanvasCameraAnimation,
  type CanvasCameraControl,
  type CanvasWorldRect,
  cameraToShow,
  DOT_GAP,
  dotTile,
} from './canvas/camera.js'
export {
  liveArtboards,
  nextZoomedOut,
  type ResidencyInput,
  type ResidencyItem,
  ZOOMED_OUT_ENTER,
  ZOOMED_OUT_LEAVE,
} from './canvas/residency.js'
export {
  MOSTLY_VISIBLE,
  mostlyVisible,
  panToReveal,
  type RevealArea,
  type ScreenRect,
} from './canvas/reveal.js'
export type { StillStore, StoredStill } from './canvas/still-store.js'
export {
  type ArtboardStillEntry,
  type ArtboardStillsOptions,
  clearStillCache,
  type StillSource,
  sameStillSource,
  stillWidthFor,
  useArtboardStills,
} from './canvas/use-artboard-stills.js'
export {
  assistantReplied,
  awaitingAssistant,
  CommentComposer,
  CommentPin,
  CommentsPanel,
  CommentThread,
  CommentToolSlot,
  type ComposerTyped,
  initialsOf,
  type LocalComments,
  MAX_COMMENT_LENGTH,
  PromptComposer,
  useLocalComments,
} from './comments/comments.js'
export {
  artboardPromptTarget,
  type PromptBox,
  type PromptPlace,
  promptPlacement,
} from './comments/prompt-placement.js'
export { DrawLayer, PenOptions } from './draw/draw-tool.js'
export {
  type CanvasPen,
  SKETCH_COLORS,
  SKETCH_SIZES,
  type SketchColor,
  type SketchSize,
  sketchStroke,
} from './draw/ink.js'
export {
  type CanvasDocumentEntry,
  type CanvasDocuments,
  useCanvasDocuments,
} from './editor/documents.js'
export { editorExportTarget, exportEditorArtboards } from './editor/export-artboards.js'
export {
  bridgeToolCommand,
  type CanvasBridgeTool,
  type CanvasCommentDraft,
  type CanvasEditor,
  type CanvasEditorExtensions,
  type CanvasEditorOptions,
  type CanvasKeyInput,
  type CanvasSelection,
  type CanvasSketchStroke,
  type CanvasTool,
  useCanvasEditor,
} from './editor/use-canvas-editor.js'
export {
  type ArtboardCommentPin,
  type ArtboardDrop,
  ArtboardFrame,
  type ArtboardFrameBridge,
  type ArtboardFrameProps,
  type ArtboardHandle,
  type ArtboardOutline,
  type ArtboardStill,
} from './frame/artboard-frame.js'
export { useDismissOnCanvasFocus } from './frame/dismiss-on-canvas-focus.js'
export {
  artboardHeight,
  artboardWidth,
  DEFAULT_WIDTH,
  MAX_HEIGHT,
  MOBILE_WIDTH,
  viewHeight,
} from './frame/viewport.js'
export {
  type CanvasAssistant,
  type CanvasFont,
  type CanvasHost,
  CanvasHostProvider,
  DEFAULT_FONTS,
  useCanvasHost,
} from './host.js'
export {
  type CanvasCopy,
  type CanvasDictionary,
  type CanvasLocale,
  createCanvasCopy,
} from './i18n/index.js'
export * from './icons.js'
export {
  type CanvasInsertable,
  DEFAULT_INSERTABLES,
  insertableLabel,
} from './insert/insertables.js'
export {
  DEFAULT_PALETTE,
  normalizeColor,
  type PageColors,
  pageColors,
  typedColor,
} from './inspector/colors.js'
export { Inspector, type InspectorProps, type InspectorTab } from './inspector/inspector.js'
export { PropertiesTab, type PropertiesTabProps } from './inspector/properties-tab.js'
export { elementLabel, layerName } from './layers/layer-names.js'
export { LayersPanel, type LayersPanelProps } from './layers/layers-panel.js'
export { hasMotion, PlayMotionButton, playArtboardMotion } from './motion/play-motion.js'
export { SidePanel, SplitPane } from './panel/side-panel.js'
export {
  MenuItem,
  MenuLabel,
  MenuSeparator,
  Popover,
  type PopoverProps,
  usePopover,
} from './popover.js'
export {
  AgentPresenceLayer,
  type AgentPresenceLayerProps,
} from './presence/agent-presence-layer.js'
export {
  ACTIVITY_EVENT_TYPES,
  useActivityState,
  useActivityStream,
} from './presence/use-activity-stream.js'
export {
  currentOfProposal,
  type KeepOptions,
  KeepProposalButton,
  KeepProposalDialog,
  type KeepProposalOptions,
  type KeepProposalState,
  type KeepRequest,
  type KeptProposal,
  keepProposal,
  proposalSiblings,
  restoreProposals,
  useKeepProposal,
} from './proposals/keep-proposal.js'
export {
  type PreviewSizes,
  PrototypeView,
  type PrototypeViewProps,
} from './prototype/prototype-view.js'
export {
  type BubbleKind,
  type BubbleMenuItem,
  bubbleKind,
  SelectionBubble,
  type SelectionBubbleProps,
} from './selection/selection-bubble.js'
export {
  formatKeys,
  placeTooltip,
  type TooltipContent,
  type TooltipSource,
  tooltipContent,
} from './tooltip/tooltip-text.js'
export { installTooltips, type TooltipOptions } from './tooltip/tooltips.js'
export type {
  ArtboardCommands,
  ArtboardStyleOptions,
  CanvasArtboard,
  CanvasComment,
  CanvasCommentAccess,
  CanvasCommentReply,
  CanvasCommentsAdapter,
  CanvasNewComment,
  CanvasViewport,
} from './types.js'
export { type ArtboardSender, useArtboardChannel } from './use-artboard-channel.js'
