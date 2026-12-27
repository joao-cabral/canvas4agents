// What the Studio app asks of its backend: the projects and their canvas files, artboards with
// versions, comments, "Keep this", components and the agent's activity. The Studio server
// (`@canvas4agents/studio/server`) answers it over HTTP (`httpStudioApi`); a page without a server
// (the online demo) keeps it in memory (`memoryStudioApi`). Browser-safe: no Node imports.
import type { ActivityState, ArrangeMove, DesignFinding, Platform } from 'canvas4agents/agent'
import type { StoredStill } from 'canvas4agents/react'

/** An artboard as the Studio lists it: no HTML (read with {@link StudioApi.readArtboard}). */
export type StudioArtboard = {
  id: string
  name: string
  /** Variations made together share a group ("Keep this"). */
  group?: string
  /** Desktop width in px. */
  width?: number
  /** Its row in the file's layout (rows top to bottom); none: the unnamed row. */
  row?: string
  /** The column (1-based) it is anchored to in its row. */
  column?: number
  /** A sentence or two shown under its name: what this proposal changes. */
  caption?: string
  /** Id of the artboard it is a proposal for (the current design). */
  basedOn?: string
  /** The platform it is drawn for. */
  platform?: Platform
  /** The screen's name, shared by its versions for other platforms. */
  screen?: string
  /** The version it had when they last agreed. */
  synced?: string
  /** The changed versions it is up to date with, by id. */
  matches?: Readonly<Record<string, string>>
  version: string
  createdAt: number
  /** When its file last changed (ms). */
  updatedAt?: number
  /** Who wrote the version shown: the agent, or a person (also when the server cannot tell). */
  editedBy?: 'agent' | 'human'
}

/** A canvas file of a project. `key` is unique across projects; `slug` within its project. */
export type StudioFile = {
  key: string
  slug: string
  name: string
}

/** A project (a folder), with its files and the artboards of the file shown. */
export type StudioProject = {
  key: string
  name: string
  /** Where it lives, for people (a folder path); may be empty. */
  directory: string
  /** Where the canvas is saved; absent when the server does not say. */
  place?: StudioPlace
  /** The file shown: the one asked for, else the one shown last, else the default. */
  file: StudioFile
  files: (StudioFile & { count: number })[]
  artboards: StudioArtboard[]
  /**
   * The latest design-check findings of the shown file's artboards, by artboard id (artboards
   * without findings left out). The Studio shows them on each artboard's header.
   */
  findings?: Record<string, DesignFinding[]>
  /**
   * Changes whenever the shown file's saved comments change (the agent replied, another page
   * saved): the Studio reads them again then. Absent: it reads them once.
   */
  commentsVersion?: string
  /** The shown file's review link; absent when the server does not share. */
  share?: StudioShare
  /** How many of the shown file's comments are open (not resolved); absent when none. */
  openComments?: number
  /**
   * The agent on this project, when the server tracks it: `busy` while its turn runs, `writing`
   * the artboard it is writing now (its name). For a page that does not read `activity` (the
   * inline card of an MCP App).
   */
  agent?: { busy: boolean; writing?: string }
}

/** Where a project's canvas is saved. */
export type StudioPlace = {
  /** In the project's folder, or in this person's on this computer (out of Git). */
  kind: 'project' | 'computer'
  /** The canvas folder. */
  folder: string
  /** Where {@link StudioApi.moveCanvas} would put it; absent when it cannot move. */
  other?: string
  /**
   * In a linked Git worktree: which of them see the canvas once it is in the project, `all` (it
   * goes to the main one) or `this` only.
   */
  worktrees?: 'all' | 'this'
}

/** A newer version of canvas4agents than the one running. */
export type StudioUpdate = {
  /** The version running. */
  current: string
  latest: string
  /** What to do to get it, in a sentence. */
  how: string
  /** What `how` says to run or paste, if anything. */
  command?: string
  /** What changed (an https page). */
  url: string
}

/** A sign-in that waits for the person: they approve `code` at `url`, in the browser. */
export type StudioSignIn = { code: string; url: string }

/** A file's review link and the account that shares it. */
export type StudioShare = {
  /** The name of the account signed in. */
  account?: string
  signIn?: StudioSignIn
  link?: {
    url: string
    /** When the designs were last sent, in ms since 1970. */
    updatedAt: number
    /** The ids of the artboards it shows. */
    artboards: string[]
    /** Those that changed here, or are gone, since they were sent. */
    changed: string[]
  }
  /** Why the last sign-in or sync failed. */
  error?: string
}

export type StudioState = {
  /** Port of the live hub on this machine, for `useAgentSession`; `null` without one. */
  hubPort: number | null
  hubError: string | null
  /** Projects with artboards, and the one asked for even while it is empty. */
  projects: StudioProject[]
  /** A new version to tell the person about; absent when there is none or they dismissed it. */
  update?: StudioUpdate
}

/** How {@link StudioApi.state} answers. */
export type StudioStateOptions = {
  /**
   * Only the project asked for (else the first one): the page gets no other project's name or
   * folder. A request of the page, not a limit: a host that must keep the page on its projects
   * passes `allowedProjects` to the server (`createStudioHandler`).
   */
  only?: boolean
}

export type StudioSaveResult =
  | { status: 'ok'; version: string }
  | { status: 'conflict'; version: string; html: string }
  | { status: 'gone' }

export type StudioKeepResult = {
  kept: { id: string; name: string; group: string }
  /** The other proposals, deleted. */
  removed: { id: string; name: string }[]
  /** The current design, deleted too (`replaceCurrent`). */
  replaced?: { id: string; name: string }
  /** Pass to {@link StudioApi.restoreProposals} to undo. */
  trash: string
}

/**
 * What {@link StudioApi.arrange} answers: the file's artboards after the moves (`ok`), or as they
 * are when the layout changed since `baseVersion` (`conflict`: nothing moved). `version` is the
 * layout's (`layoutVersion`).
 */
export type StudioArrangeResult = {
  status: 'ok' | 'conflict'
  version: string
  artboards: StudioArtboard[]
}

/** A component marked on the project's components file, as `projectInsertables` takes it. */
export type StudioComponent = {
  name: string
  variants: { variant: string; artboard: string; html: string }[]
}

/**
 * The Studio's backend. `project` is a project key and `file` a file key (unique across projects)
 * unless the name says slug. Methods reject with an `Error` whose message the Studio shows.
 */
export interface StudioApi {
  /**
   * The projects; `project` (a key) and `file` (a slug) pick the one shown and its file. Over HTTP:
   * `GET /api/state?project=<key>&file=<slug>` answers `{ hubPort, hubError, projects }`.
   * `options.only`: only that project (else the first one), as a Studio locked on one project
   * (`StudioAppProps.lockProject`) asks; over HTTP `&scope=project`.
   */
  state(
    project?: string | null,
    file?: string | null,
    options?: StudioStateOptions,
  ): Promise<StudioState>

  createFile(project: string, input: { name?: string; from?: string }): Promise<StudioFile>
  renameFile(project: string, fileSlug: string, name: string): Promise<StudioFile>
  deleteFile(project: string, fileSlug: string): Promise<void>
  /** The file the Studio shows (the agent's default file). */
  openFile(project: string, fileSlug: string): Promise<void>

  /** HTML and version, or `undefined` when the artboard is gone. */
  readArtboard(file: string, id: string): Promise<{ html: string; version: string } | undefined>
  /**
   * Saves when the artboard is still at `baseVersion` or at a version in `seen` (HTML this page
   * already had), so a change made elsewhere is never overwritten unseen.
   */
  saveArtboard(
    file: string,
    id: string,
    html: string,
    baseVersion: string,
    seen: readonly string[],
  ): Promise<StudioSaveResult>
  /** A copy of `from` (placed right after it), the given HTML, or a blank page. */
  createArtboard(
    file: string,
    input: { name?: string; html?: string; from?: string },
  ): Promise<StudioArtboard>
  renameArtboard(file: string, id: string, name: string): Promise<StudioArtboard>
  /**
   * Changes an artboard's caption (`''` removes it). Optional: without it captions only show.
   * Over HTTP: `PATCH /api/canvases/<file>/artboards/<id>` (`{ caption }`).
   */
  captionArtboard?(file: string, id: string, caption: string): Promise<StudioArtboard>
  /**
   * The versions of a screen agree as they are now (`id`: any of them). Optional: without it the
   * Studio only shows which are behind. Over HTTP: `PATCH
   * /api/canvases/<file>/artboards/<id>` (`{ synced: true }`).
   */
  syncScreen?(file: string, id: string): Promise<StudioArtboard>
  deleteArtboard(file: string, id: string): Promise<void>

  /**
   * Keeps one proposal; the rest of its group goes to the trash, and with `replaceCurrent` the
   * current design it was made for (`basedOn`) too.
   */
  keepProposal(
    file: string,
    id: string,
    options?: { replaceCurrent?: boolean },
  ): Promise<StudioKeepResult>
  /** Undo of a keep: the ids put back. */
  restoreProposals(file: string, trash: string): Promise<{ restored: string[] }>

  /**
   * Moves artboards of a file in its layout (rows and columns), as the agent's `canvas_arrange`
   * does: all the moves or none, only while the layout is at `baseVersion` (`layoutVersion` of
   * its artboards). A move the layout cannot make rejects. Optional: without it the Studio's
   * artboards are not dragged. Over HTTP: `POST /api/canvases/<file>/arrange`.
   */
  arrange?(
    file: string,
    moves: readonly ArrangeMove[],
    baseVersion: string,
  ): Promise<StudioArrangeResult>

  /**
   * Stops telling about a new version (`StudioState.update`). Optional: without it the notice is
   * only hidden in this page. Over HTTP: `POST /api/update/dismiss` (`{ version }`).
   */
  dismissUpdate?(version: string): Promise<void>

  comments(file: string): Promise<unknown[]>
  saveComments(file: string, comments: readonly unknown[]): Promise<void>

  /**
   * Images of artboards kept beyond the page, by the key of what they show (`StillStore` of
   * `canvas4agents/react`), so a canvas opened again shows its pages at once. Optional: without
   * them each opening draws them again. Over HTTP: `GET` and `PUT /api/canvases/<file>/stills/<key>`.
   */
  readStill?(file: string, key: string): Promise<StoredStill | undefined>
  saveStill?(file: string, key: string, still: StoredStill): Promise<void>

  /**
   * Review links (`StudioProject.share` says whether the server has them). `share` makes the
   * file's link, or updates it, with these artboards; `stopSharing` deletes it on the service and
   * keeps its comments in the canvas. Over HTTP: `PUT` and `DELETE /api/canvases/<file>/share`,
   * `POST /api/review/sign-in` and `/sign-out`.
   */
  share?(file: string, artboards: readonly string[]): Promise<StudioShare>
  stopSharing?(file: string): Promise<void>
  signInToShare?(): Promise<StudioSignIn>
  signOutOfShare?(): Promise<void>

  /**
   * Moves the project's canvas (artboards, trash and comments) into its folder, or to this
   * person's on this computer; it answers where it is then. Rejects, moving nothing, when there is
   * a canvas there already. Optional: without it the Studio only says where it is. Over HTTP:
   * `POST /api/canvases/<project>/place` (`{ to }`).
   */
  moveCanvas?(project: string, to: StudioPlace['kind']): Promise<StudioPlace>

  /**
   * The components on the project's components file, and the largest HTML an insert may carry.
   * `styles`: the style sheets of the file's artboards by artboard id (`artboardStyles`), for the
   * Insert panel's previews.
   */
  components(project: string): Promise<{
    file: StudioFile | null
    limit: number
    components: StudioComponent[]
    styles?: Record<string, string>
  }>

  /**
   * The agent's activity on a project, as it changes; returns the unsubscribe. Optional: without
   * it the Studio shows no presence (or the live session's, when connected).
   */
  activity?(project: string, listener: (state: ActivityState) => void): () => void
  /** Stops the agent's running turn on a project; how many stopped. */
  stop?(project: string): Promise<number>
  /**
   * Images the agent asks this page for (`canvas_capture`, when the server cannot reach the page
   * live): `draw` makes each one, or rejects with why it cannot. Only while `activity` is
   * subscribed (the requests come with it). Returns the unsubscribe.
   */
  onCaptureRequest?(
    project: string,
    draw: (request: StudioCaptureRequest) => Promise<StudioCapture>,
  ): () => void

  /**
   * The files in the project's export folder (`.canvas4agents/exports/`), newest first: the
   * Export menu lists them. `open`: whether {@link openExport} and {@link revealExport} work.
   * Over HTTP: `GET /api/exports/<project>`.
   */
  exports?(project: string): Promise<{ exports: StudioExport[]; open: boolean }>
  /**
   * Saves an exported file in the project's export folder, never over a file (`-2`, `-3`…).
   * Without a host `download`, the Studio saves there instead of downloading. Over HTTP: `POST
   * /api/exports/<project>?name=<file name>`, the file as the body.
   */
  saveExport?(project: string, name: string, blob: Blob): Promise<StudioExport>
  /**
   * "Save as…": the server shows the system's save dialog on its machine and writes the file
   * where the person chose (`saved`, `path` absolute), or nothing when they closed it
   * (`canceled`). A server that cannot show one saves it in the export folder instead
   * (`project`, with the `reason`). The page never names a path. Over HTTP: `POST
   * /api/exports/<project>/save-as?name=<file name>`, the file as the body.
   */
  saveExportAs?(project: string, name: string, blob: Blob): Promise<StudioSaveAsResult>
  /** Opens an export (its `path`) in the default app of this machine. */
  openExport?(project: string, path: string): Promise<void>
  /** Shows an export in its folder (Finder, Explorer, the file manager). */
  revealExport?(project: string, path: string): Promise<void>
}

/** An exported file: in the project's export folder, or saved by a host. */
export type StudioExport = {
  /** File name, such as `home@2x.png`. */
  name: string
  /**
   * Relative to the project folder when it is in it; absolute for a file the person saved
   * elsewhere ("Save as…").
   */
  path?: string
  /** `png`, `svg`, `pdf`, `html` or `zip`. */
  format: string
  /** When it was made, in ms since 1970. */
  time: number
  size?: number
  /** What the host says about it ("Saved in Downloads"), shown instead of "Exported <name>". */
  label?: string
}

/** What {@link StudioApi.saveExportAs} answers. */
export type StudioSaveAsResult = {
  /**
   * `saved` where the person chose, `canceled` (they closed the dialog: nothing written), or
   * `project`: in the export folder, as the server shows no dialog (`reason`).
   */
  status: 'saved' | 'canceled' | 'project'
  /** The file written (`saved`, `project`). */
  export?: StudioExport
  reason?: string
  /** Whether the server opens and reveals it (`openExport`, `revealExport`). */
  open?: boolean
}

/** An export as the host adapter's `openExport` and `revealExport` get it. */
export type StudioExportItem = StudioExport & { project: string }

/**
 * What a host's `download` may answer: `false` (the browser downloads the file), nothing (saved;
 * the Studio says "Exported <name>"), or where it went.
 */
export type StudioDownloadResult =
  | false
  | undefined
  | { name?: string; path?: string; label?: string }

/**
 * Messages between the Studio and the app that embeds it (an agent's desktop window, an IDE
 * panel). Out: what the person does that the agent should hear of. In: what the host asks.
 */
export type StudioOutMessage =
  | { type: 'hello'; project?: string; file?: string }
  | { type: 'files'; project: string; file: string }
  | { type: 'typing'; on: boolean }
  | { type: 'activity' }
  /**
   * An item with its note; an `element` or `artboard` sent from a host's `askInstruction` field
   * also has `instruction`, what the person typed.
   */
  | {
      type: 'selection' | 'element' | 'artboard' | 'comment' | 'choice' | 'move'
      [key: string]: unknown
    }
  /**
   * The comments the person left in this Studio since it opened that are still open and not
   * sent to the agent (newest last, at most 10), as `comment` notes: a host may keep them in the
   * agent's context. Sent when the list changes.
   */
  | { type: 'comments'; project: string; file: string; comments: Record<string, unknown>[] }
  /**
   * The person asks the agent for a design pass on an artboard (`command`, such as "polish"), or
   * to fix its design-check findings (`command: 'fix'`, with them).
   */
  | {
      type: 'design'
      command: string
      project: string
      file: string
      /** Qualified as the tools take it (`<file>:<id>`). */
      artboard: string
      name: string
      findings?: DesignFinding[]
      /**
       * With `findings`, them as a note lists them (`findingGroupLines`): one line per rule with
       * its count, an example and the element of the first, at most 8 rules and then
       * `- …and N more rules (M findings)`.
       */
      lines?: string[]
    }

export type StudioInMessage =
  | { type: 'canvas'; project: string; file?: string }
  | { type: 'submitted' }
  | { type: 'zoom'; [key: string]: unknown }
  | { type: 'view'; [key: string]: unknown }
  | { type: 'panel'; [key: string]: unknown }

/** How the Studio talks to the app around it; none in a plain browser tab. */
export interface StudioHostAdapter {
  /**
   * Sends a message to the host; `false` when nobody got it. A text: the host got it, and the
   * status line says this text instead of the Studio's ("Agent sees this in your next message").
   */
  post(message: StudioOutMessage): StudioPostResult | Promise<StudioPostResult>
  /**
   * `false`: the host cannot pass notes to the chat; the Studio hides its Chat and "Send to the
   * agent" actions (and the Design menu). Default `true`.
   */
  chat?: boolean
  /**
   * What the status line says while a note for the chat waits for the host, such as a host that
   * asks the person to allow each message.
   */
  sendNotice?: string
  /**
   * `true`: a note this host gets starts a turn in its chat at once (it cannot add the note to
   * the person's own message). Chat on an artboard or an element then opens a field in the
   * Studio for the instruction, and the note goes with it as `instruction`; the bare note is
   * never sent. Default `false`: Chat sends the note as is (a host that adds it to the person's
   * message, as an attachment or a mention).
   */
  askInstruction?: boolean
  /** The placeholder of that field. Default "Ask the agent about this…". */
  instructionPlaceholder?: string
  /** Messages from the host; returns the unsubscribe. */
  onMessage?(listener: (message: StudioInMessage) => void): () => void
  /**
   * Saves an exported file (Export menu). A host whose frame cannot download (a sandbox without
   * `allow-downloads`, a desktop shell) saves it its own way, and may answer (or resolve to)
   * where: `{ name?, path?, label? }` — the status line says the label, else "Exported <name>"
   * and the path, and the Export menu lists it. `false`: the browser downloads the file. Without
   * it, the Studio saves in the project (`StudioApi.saveExport`) or downloads.
   */
  download?(
    name: string,
    blob: Blob,
  ): StudioDownloadResult | Promise<StudioDownloadResult> | unknown
  /**
   * Opens a web page, for a host whose frame cannot open links itself; `false` when it did not.
   * Without it, links open in a new tab.
   */
  openLink?(url: string): boolean | Promise<boolean>
  /** Opens an export of the Export menu's list. Without it, the server's `openExport` if any. */
  openExport?(item: StudioExportItem): unknown
  /** Shows an export in its folder. Without it, the server's `revealExport` if any. */
  revealExport?(item: StudioExportItem): unknown
}

/** What {@link StudioHostAdapter.post} answers. */
export type StudioPostResult = boolean | string

/** Largest exported file the server saves in a project (`StudioApi.saveExport`), in bytes. */
export const STUDIO_EXPORT_LIMIT = 100 * 1024 * 1024

/** Largest artboard or comments body the server takes, in bytes. */
export const STUDIO_DOCUMENT_LIMIT = 4 * 1024 * 1024
/** Largest other request body, in bytes. */
export const STUDIO_MESSAGE_LIMIT = 256 * 1024

/** A new blank artboard's minimum height in px: one desktop screen, so it reads as a page. */
export const BLANK_ARTBOARD_HEIGHT = 800

/** The HTML of a new blank artboard. */
export const BLANK_ARTBOARD = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body { box-sizing: border-box; min-height: ${BLANK_ARTBOARD_HEIGHT}px; margin: 0; padding: 48px; font-family: system-ui, sans-serif; }</style>
</head>
<body>
<h1>Untitled</h1>
</body>
</html>
`

/** An image the agent waits for: the artboard `id` of the file `file` (a slug). */
export type StudioCaptureRequest = {
  requestId: number
  file: string
  id: string
  /** Crop, in page px from the top-left. */
  rect?: { x: number; y: number; width: number; height: number }
  /** Width of the image. Default 1024. */
  width?: number
  /** Animation times in ms: one frame each, side by side in one image. */
  times?: number[]
}

/** A capture's image, in base64. */
export type StudioCapture = {
  data: string
  mimeType: string
  width: number
  height: number
  /** The page's height when the image shows only its top `shownHeight` px (too tall). */
  pageHeight?: number
  shownHeight?: number
  /** A capture with `times`: the frames in the image, and the animations the page has. */
  motion?: { times: number[]; count: number; duration: number; infinite: boolean }
}
