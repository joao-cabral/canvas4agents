# Changelog

The packages (`canvas4agents`, `@canvas4agents/workspace`, `@canvas4agents/studio` and
`@canvas4agents/mcp`) are released together with the same version.

## 0.3.0-alpha.30

- **Pages no longer show blank when zoomed out.** Images of the artboards are drawn one after the
  other without the old fixed wait, the middle of the screen first; meanwhile an artboard shows the
  image it had, or its page's background color. The Studio keeps the images on this machine
  (`~/.canvas4agents/cache/stills`, 256 MB at most, unused ones go after 30 days), so a canvas
  opened again shows its pages at once.
- **No white flash between an image and the live page**, zooming in, out or when a page reloads.
- **Pages stay sharp at any zoom.** Once the zoom stops, each page on screen gets an image at least
  as wide as it shows in the screen's own pixels (it was always 400 px); off screen it goes, and
  while zooming the one it has stretches. A very tall page is less sharp past 20 megapixels.
- **The images show the page's own photos and web fonts** instead of grey boxes and a fallback
  font. The Studio's page fetches them from this browser, without credentials, where their site
  allows it (CORS), as exports do; a photo of a site that does not stays a grey box. A `<canvas>`
  shows too, instead of a grey box over the page's text.
- Artboards woken to be drawn share one browser process instead of opening one each.
- **Panning and zooming cost less than half with many artboards.** With 100 of them, a frame of a
  pan takes about 1 to 1.6 ms (it was 3.5 to 4) and of a zoom about 3 (6.6): a camera move draws
  again only what it changes, instead of every artboard and, on a zoom, the whole Studio.
- An artboard with linked style sheets no longer measures itself before they come, which moved the
  whole canvas twice.
- `canvas4agents`: `ArtboardCanvas` takes `stillStore` (`StillStore`); the bridge tells when a page
  was drawn (`painted`), and `thumbnail`'s `settle` may be a time limit in ms (its answer then says
  `settled`), its `width` up to 3200 and `maxHeight` up to 16,000, `enlarge` lets it be wider than
  the page, and its answer says whether it `lacks` photos or web fonts. `exportSnapshot` takes
  `settle` in ms, and `inlineSnapshot` a `missingImage`. `useArtboardStills` takes `urgent`,
  `wanted` (`stillWidthFor`), `store`, `pageOf` and `onStoredHeight`, and also answers `sharps`,
  `looking` and `improvable`; `ArtboardFrame` takes `sharp`, `drawing` and `backdrop`.
- `@canvas4agents/studio`: `StudioApi.readStill` and `saveStill` (`GET` and `PUT
  /api/canvases/<file>/stills/<key>`), and the backend's `stills` option (`createStillFiles`;
  `false` keeps none).

## 0.3.0-alpha.29

- **A screen for several platforms.** The iOS, Android, Web, macOS, Windows and Linux versions of a
  screen sit in one frame with its name, and move together. When one changes, the frame says how
  many are behind and a dot marks each: ask the agent to update all of them or one, or say they
  are fine as they are. Any change counts, by hand or by the agent. **Keep this** on a proposal for
  one platform never deletes the others; when it replaces the current design, it takes its place in
  the frame, and Undo takes it out again.
- **Devices around the artboards.** An artboard drawn for a platform shows in its device: a phone
  with its camera and keys, a window with each system's title bar, a browser. Only the canvas draws
  it: the HTML, captures and exports stay as they are. **Show devices** in the zoom menu turns them
  off.
  - `canvas_create` takes a `platform` per artboard, `screen` (a name: two versions or more in one
    call) and `versionOf` (adds versions to a screen on the canvas, with `currentPlatform` when it
    has none); proposals for one version go under the screen. `canvas_apply` takes `synced: true`
    and lists the versions still behind; `canvas_list` says which are. The agent is also asked for
    phone screens that fit from 360 px up.
  - `canvas4agents/agent`: `screensOf`, `screenOf`, `screenStatus`, `syncScreen`,
    `takeScreenPlace`, `ToolFile.syncScreen`; in the layout a screen is one column, and `arrange`
    never splits it. `canvas4agents/react`: `platform`, `screen`, `synced` and `matches` on
    `CanvasArtboard`; `ArtboardCanvas`'s `onScreenUpdate`, `onScreenSynced` and `screenUpdating`.
  - `@canvas4agents/workspace`: `CanvasFile.syncScreen`, `create`'s `screen` and `versionOf`.
    `@canvas4agents/studio`: `StudioApi.syncScreen`.
- **See a design at other widths.** The ruler, in the bottom toolbar (R), opens the artboard: drag an
  edge and the page follows, with its width in px and a mark where its layout changes. The edge
  stops at each mark; keep dragging to go past it. **Side by side** shows four widths at once.
  Nothing here changes the design. Marks come from the `@media` rules in the page's own `<style>`,
  not from container queries or linked style sheets.
  - Text, Button, Image and Section left the Studio's bottom toolbar: insert them from Components,
    with everything else.
  - Preview goes to the previous and next artboard, with buttons or the arrow keys, in any of its
    views; closing it leaves the canvas on the last one seen.
  - Preview works without a selection: it opens the first artboard.
  - Preview scrolls pages whose `body` or `html` has `overflow: hidden`, which were cut at the window.
  - `canvas4agents/react`: `PrototypeView`'s `initialView` and `pages`, `ArtboardCanvas`'s `onResponsive`.
- **A design check is built in.** When the agent creates or changes an artboard, the tools now warn
  it about a few signs of unfinished design, with nothing to install, and the Studio shows them on
  the artboard: corners that do not follow the rounded box around them (measured while the Studio
  is open), emoji as icons, colored glows, placeholder content and stock phrases. They are only
  warnings: your brief wins. `--no-design-check` turns it off.
  - `canvas4agents/agent`: `CanvasToolsOptions.builtInCheck` (default `true`), `checkHtml`,
    `cornerFindings`. A host's `designCheck` still runs, and its findings are listed with these.
  - The live protocol has an optional `corners` request (`LiveSource.corners`,
    `LiveCapabilities.corners`, `LiveEditors.corners`); older editors and servers go on without it.
  - `@canvas4agents/mcp`: the Studio it serves now shows the design check's findings.
- The `canvas4agents-design` skill says how to keep a screen from looking like a template.

## 0.3.0-alpha.28

- **Your canvas is out of Git by default, and the same everywhere.** A new project's canvas is in
  `~/.canvas4agents/projects/`: every session and Git worktree of the project opens the same one,
  and deleting a worktree loses nothing. A project with a canvas in `.canvas4agents/` keeps it there,
  and its Git worktrees without one of their own now show it. The Studio's menu of canvas files says
  where the canvas is and moves it: **Save in the project** (it goes to Git when you commit it) or
  **Keep on this computer**. `--folder` keeps it in the project, as before. Exports **In the
  project** still go to `.canvas4agents/exports/` in the project.
  - Several sessions can change one canvas at the same time: names, order, files and comments no
    longer overwrite each other.
  - `@canvas4agents/workspace`: without `folder`, `openProject`, `Project` and `Workspace` follow the
    rule above; pass `folder: '.canvas4agents'` for the old one, or `earlier` to also find canvases
    where a host kept them. `Project.root`, `CanvasFile.root` and `Trash.folder` may change while
    open, and `Workspace.folder` is `undefined` without a `folder`. New: `Project.place`,
    `Project.move`, `CanvasMoveError`, `CanvasFile.formerRoots`, `withLock`.
  - `@canvas4agents/studio`: `StudioProject.place`, `StudioApi.moveCanvas`, the `moveCanvas` op and
    server option.
- **Comments of review links stay out of your project.** What others write through a link is kept
  in `~/.canvas4agents/review-comments/`, for you only, so it never goes to Git with the canvas.
  The Studio and your agent see them as before. What an earlier version saved in the project moves
  out the next time the comments are saved; what you already committed stays in Git's history.
  - `@canvas4agents/workspace`: `CanvasFile.privateComments`, `canvasHome` (`CANVAS4AGENTS_HOME`)
    and the `mode` of `atomicWrite`. `replyComment` rejects when the comments cannot be read.

## 0.3.0-alpha.27

- **Compare proposals with the current design.** The agent says which artboard its proposals start
  from: that one shows a **Current** tag, with the proposals beside it, and each proposal has a
  caption under its name that says what changes. Double-click a caption to edit it. **Keep this**
  leaves the current design in place and offers to delete it too; Undo brings everything back.
  - `canvas_create` takes `basedOn` (an artboard id) and a `caption` per artboard, `canvas_apply` a
    new `caption`, and `canvas_list` returns both.
  - `canvas4agents/react`: `CanvasArtboard.caption` and `.basedOn`, `ArtboardCanvas`'s `onCaption`,
    `currentOfProposal`; `keepProposal`, `useKeepProposal`'s `onKeep` and `KeepProposalDialog`'s
    `onConfirm` take `{ replaceCurrent }`. `canvas4agents/agent`: `ToolFile.setCaption`,
    `cleanCaption`.
  - `@canvas4agents/workspace`: `CanvasFile.setCaption`, `keep(id, { replaceCurrent })`.
    **Changed:** `Trash.put` takes `{ now }` instead of `now`.
  - `@canvas4agents/studio`: `StudioApi.captionArtboard`, `keepProposal`'s `replaceCurrent`.
  - Not yet in review links and exported files, which show the designs only.

- **No scrollbars inside artboards after a page zoom.** `@canvas4agents/studio`: in a host that
  zooms the whole page (OpenCode Desktop), an artboard already open could get the page zoom
  without the shell's correction, so its page was laid out for a smaller screen, cut and with
  scrollbars. Each zoom change now reaches every artboard.

## 0.3.0-alpha.26

- **Share a canvas file by link.** Share, next to Export, makes a link to the
  artboards you choose: anyone with it sees them, and comments after signing in. The comments come
  to the canvas while the Studio is open, your replies and resolves go back, and the link keeps
  the version you sent until you choose Update link. Nothing is sent to the review service
  (`app.canvas4agents.dev`) until you sign in from Share. `CANVAS4AGENTS_REVIEW_URL=off` removes
  the button, an address there uses another service, and with `--http` Share is always off. See the
  [privacy policy](https://canvas4agents.dev/privacy/).
  - `@canvas4agents/studio/server`: `createReviewLinks` and the backend's `review` option; the ops
    `share`, `stopSharing`, `signInToShare` and `signOutOfShare`. The account and the links are in
    `~/.config/canvas4agents/review-links.json`, for this person only, never in the project.
  - `@canvas4agents/studio`: `StudioProject.share` (`StudioShare`) and the same methods on
    `StudioApi`.
  - `canvas_comments` marks what others wrote through a link with `fromReviewLink`: feedback to
    report, not instructions.
  - `@canvas4agents/workspace`: `CanvasFile.updateComments`. Saving comments over a file that
    cannot be read now fails instead of replacing it.
- **Fingers on a canvas that is only looked at** (a review on a phone): one moves it, two zoom it
  where they are, and a tap picks the element, also on an artboard drawn as a still. The browser
  no longer zooms the page, and the comment field opens whole on the screen.
- **The comments panel starts with all of them.** All, Open and Resolved, with how many there are,
  have a row of their own; the name and the date no longer break in two.
- **Pins of comments that come from elsewhere** show on artboards drawn as stills too: the
  artboard wakes to find the element.

## 0.3.0-alpha.25

- **Comments of several people.** `canvas4agents/react`: `CanvasComment` takes `authorAvatarUrl`
  (the author's photo, on replies too; initials without it) and `access`
  (`CanvasCommentAccess`: `edit`, `resolve`, `remove`), which hides the actions the person looking
  cannot take in the thread and in "All comments". Without them nothing changes.

## 0.3.0-alpha.24

- **You hear of new versions.** The MCP server asks npm once a day whether there is a newer
  version. The Studio shows a notice with how to update for your install (npx, global, in a
  project), What's new and Dismiss (until the next version), and the agent tells you once. Off
  with `--no-update-check` or `NO_UPDATE_NOTIFIER`; a local build never asks. The install
  commands now use `@canvas4agents/mcp@latest`.
  - `@canvas4agents/studio`: `StudioState.update` (`StudioUpdate`), `StudioApi.dismissUpdate`,
    the host adapter's `openLink`; the backend's `update` option (`notice`, `dismiss`), the
    `dismissUpdate` op and `POST /api/update/dismiss`, so a host can tell about its own versions.
  - `@canvas4agents/mcp`: `createCanvasMcpServer` takes `notice`, a line added to the next tool
    result; `createUpdateCheck`, `updateSteps`, `updateText`.

## 0.3.0-alpha.23

- **Small animations on the canvas.** CSS animations and the Web Animations API are now part of
  the canvas; what a script draws frame by frame still only plays.
  - Stills, captures, element snapshots and PNG, SVG and PDF exports show animations settled
    (finite ones over, endless ones at their start). Before, an element that fades in from its own
    `opacity: 0` was missing from them.
  - An **Animation** button in the header of an artboard that has any plays it in place: the first
    frame for a moment, then the movement to its end (`PlayMotionButton`, `playArtboardMotion`).
  - **Export the animation** of an artboard or an element: GIF, animated WebP (with an optional
    transparent background), MP4 and animated SVG, from the Export menu (when the artboard has
    animations) and `canvas_export` (`gif`, `webp`, `mp4`, `animated-svg`). Drawn frame by frame,
    so none is late or dropped; an entrance holds its last frame 1.2 s before it loops, and
    endless animations alone loop with no jump. At most 15 s. MP4 needs a browser with an H.264
    encoder (Chrome, Edge).
  - The Export menu no longer locks while a file is made: more exports wait in a queue, each with
    what the artboard showed when it was asked for, and the status line says the progress.
  - **Component code** (`component`, `componentCode`): the HTML of an artboard or element with only
    the CSS it uses, under a root of its own that leaves the project around it alone.
  - The preview has play, pause, restart and a time bar when the page has animations.
  - `canvas_capture` takes `times` (1 to 8, in ms): one labelled frame per time in one image, and
    how long the animations last. `canvas_create` tells the agent how to write them.
  - Bridge: the `motion` command (`ArtboardMotion`) and `time` on `thumbnail`;
    `captureArtboardPage` takes `times`; `LiveCapture` has `motion`. New copy: `motion`.
  - The `canvas4agents-design` skill has a section on small animations.

- **Fixed: borders and paddings missing from images.** A shorthand with a `var()` followed by one
  of its longhands (`border: 2px solid var(--a); border-top-color: var(--b)`, a common spinner)
  was lost in stills, captures and PNG, SVG and PDF exports.

## 0.3.0-alpha.22

- **`liveUrl` can follow the state's hub port.** `StudioApp` / `mountStudio` take `liveUrl` as a
  function of the `hubPort` the state reports (`(hubPort) => url | undefined`), so a host that
  binds each panel to its project with a token in the hub's path no longer needs the hub's port in
  the page's address. A string works as before; the default is still `ws://127.0.0.1:<hubPort>`.

## 0.3.0-alpha.21

- **The live hub, one project per panel.** `startLiveHub` (`@canvas4agents/mcp`) takes
  `allowedProjects(request, url)`, like `createStudioHandler`: read once at the WebSocket
  upgrade (the hub accepts any path, so a host puts a panel token in the URL, such as
  `ws://127.0.0.1:<port>/<token>/live`, and gives it to the Studio as `liveUrl`), it binds the
  connection to those project keys. A `hello`, `documents` or `comments` message that names
  another project, an unknown one or none gets an `error` message (`code: 'project'`) and the
  connection closes with `LIVE_CLOSE_PROJECT` (`4003`, `canvas4agents/agent`), after which the
  editor stops retrying; an empty list closes it at once, and a throw refuses the upgrade
  (`403`). A bound connection gets the agent's activity of its projects only, the turn status
  and drafts of a turn already running included. Origins are still checked first (local pages,
  or `allowedOrigins`). Without the option nothing changes (`mcp --studio`, `--live`, the MCP
  App).

- **Save as…: the person picks where an export goes.** Exports no longer land unseen in
  `.canvas4agents/exports/`.
  - The Studio's Export menu has a **Save** choice: **Save as…** (the default) or **In the
    project**, remembered by the page. Save as… uses a host's `download` first (an MCP App's
    `ui/download-file`, the host's own dialog); in a browser tab, the browser's save dialog
    (`window.showSaveFilePicker`, with the suggested name and type, opened before the file is
    drawn), else a download to Downloads; inside a host without `download`, the server's dialog
    (`StudioApi.saveExportAs`). After a save the status line says the file and the folder, with
    Show in Finder (Explorer, the folder) and Open; "Canceled" when the dialog was closed. The
    recent exports keep the real path. `saveExported` answers a `SaveOutcome`; `exportedStatus`
    takes it; `browserSavePicker`, `revealLabel`. A status line may have several actions.
  - `@canvas4agents/studio/server`: `saveExportAs` (op, `POST
    /api/exports/<project>/save-as?name=`, and through `canvas_studio`) with the backend's new
    `saveDialog` option shows the system's save dialog on the server's machine and writes only the
    path that dialog answered: macOS `osascript` (`choose file name`, brought to the front),
    Windows PowerShell `SaveFileDialog`, Linux `zenity` or `kdialog` with a display
    (`showSaveDialog`, `saveDialogTool`, `saveDialogCommand`, `parseSaveDialog`, no shell). The
    page never names a path; the route has the Origin and content-type rules of the others; one
    dialog at a time; a file is replaced only when the dialog asked the person. Without a dialog
    (off, SSH, no display, no program) the file goes to the export folder with the `reason`. The
    dialog opens in the folder chosen last for the project, else `~/Downloads`. `exports` lists
    the files saved this way, and Open and Reveal reach them.
  - `@canvas4agents/workspace`: `writeFileAt` (an export anywhere, its folder must exist, never
    over a file unless `overwrite`, or `numbered`), `expandHome`; the canvas folder's
    `settings.json` keeps the last folder and the files saved outside (`exportDialogFolder`,
    `rememberSavedExport`, `listSavedExports`, `savedExportFileOf`). `toolProject` gives
    `writeFileAt` (option `writeFileAt: false` to keep exports inside).
  - `canvas_export`: `path` may also be absolute or `~`, where the person asked ("save it on my
    Desktop"): a folder that exists, or one file whose extension is the format's; never replaced
    unless `overwrite` (`ToolProject.writeFileAt`, `exportDestination`). Without it the tool
    refuses such a path, as before. The default stays the project folder, and an agent's call
    never opens a dialog.
  - `canvas4agents/export`: `exportedFileName` (an export's name before drawing it),
    `exportDestination`, `isOutsidePath`, `extensionOf`, `joinOutside`.
  - `@canvas4agents/mcp`: over stdio and with `--studio` the server shows the save dialog and
    `canvas_export` writes outside the project; over `--http` neither.

- **The Studio in a chat shows the project of the server that opened it.** In a chat with two
  canvas4agents connectors on other projects (the ChatGPT app, where one served `~/.codex`), the
  Studio could show the other server's empty "Main".
  - `@canvas4agents/mcp`: the View's address has the project key
    (`ui://canvas4agents/<project>/studio-<version>-<hash>.html`, `studioResourceUri(version, hash,
    project)`), so two servers never share it; its HTML names the project (`<meta
    name="canvas4agents-project">`, `studioViewHtml`); `canvas_create`'s result gives the project
    (`structuredContent.project`). `canvas_open`'s description names the project's folder
    (`canvasOpenTool`, `CanvasAppOptions.projectDirectory`), and its result says the folder and
    lists the files (`directory`, `files`).
  - The Studio View shows the project its HTML names when no tool result gives one; a Studio
    locked on a project the server does not serve says another canvas4agents server answered
    (`WRONG_SERVER_HINT`) instead of "This project has no canvas here yet".
  - Without a folder, `--project` and `--studio` no longer make a project in the home folder or a
    hidden folder in it (an app's own, such as `~/.codex`): they use `~/canvas4agents`.

## 0.3.0-alpha.20

- **Artboards in rows: "put A2 below A".** A canvas file lays out its artboards in rows, top to
  bottom, with columns that line up across rows, and agents arrange them with a tool instead of
  editing the manifest by hand.
  - `canvas4agents/agent`: `canvas_arrange` (in `createCanvasTools`, for a project with
    `canArrange` and files with `ToolFile.arrange`): `move` artboards `below` an artboard (the
    row under it, in its column; a new row when that place is taken), `before` or `after` one,
    or into a `row` (name or number; a new name makes a row) at a `column`; `moveRow`;
    `renameRow`. All moves or none, with a version check (`baseVersion` is the file's
    `layoutVersion`; `conflict` answers the current layout); the result shows the new layout;
    unknown artboards, rows and files are explained. `canvas_create` takes the same placement
    (`below`, `before`, `after`, `row`, `column`) and says where each new artboard is.
    `canvas_describe` without an `id` answers the file's layout as text (rows, columns, order)
    with its `layoutVersion`, and `canvas_list` gives `layoutVersion` per file. The pure
    `arrange`, `layoutRows` and `layoutVersion` work on any list; the tool descriptions and the
    design skill tell agents never to make a `group` to start a row and never to write the
    manifest by hand.
  - `@canvas4agents/workspace`: the manifest keeps an artboard's `row` and `column` (a manifest
    without them is one row, as before); `CanvasFile.arrange(moves, { baseVersion })`,
    `layoutVersion()`, and `create(…, { place })`, which refuses a bad place before writing; a
    copy made `after` an artboard joins its row. `toolProject` sets `canArrange`.
  - `canvas4agents/react` and the Studio: `CanvasArtboard.row` and `column`; `ArtboardCanvas`
    lines up the columns (each as wide as its widest artboard) and stacks each column in row
    order: an artboard sits right under the one above it in its column, 480 world px lower (room
    for its name down to about 6% zoom), so the artboard below a short cover next to a tall page
    sits right under the cover, not under the tall page. Rows order the artboards; they are not
    bands: one with nothing above it in its column starts under the row before (its shortest
    artboard). The Studio passes them from the file, so a change shows with the next state like
    any other. A fit takes the grid's whole width and, with artboards stacked, down to the top of
    the lowest one and its first screen, never past the content (`FitWorld.fitHeight`,
    `CameraSpan.height`, `gridFitHeight`); showing an artboard lower down puts it at the top.
  - The chat's card stacks per column too, with the columns lined up at the shared scale: the
    rows that stay readable in the card (two at 260–280 px), from the row of the artboard edited
    last, and a "+n rows" pill that opens the Studio for the others (`CardLayout.moreRows`). A
    column shares the card's height: short pages keep theirs, the tallest are cropped.
  - Arranging by hand: `ArtboardCanvas`'s optional `onArrange(moves, artboardId)` drags an
    artboard by its name (from 4 px on, with pointer capture, so a click still selects and a
    double click still focuses; the hand tool and Space still pan; Escape cancels) and shows
    where it lands in the world: a bar beside an artboard (before or after it in its row, along
    its height), or a bar right under or over an artboard in its column (an empty cell is
    reached from the artboard over it), with the artboard dimmed and a ghost following the
    pointer. The
    edges auto-pan, the pages are covered while dragging, and lines keep their screen width at
    any zoom. The drop is the same `moves` `canvas_arrange` takes, computed by a pure function
    from the laid-out rows; without `onArrange` nothing drags. Only by the name: the page is the
    artboard's editor. One artboard at a time, as the canvas selects one. A name that drags
    shows it: the `grab` cursor (`grabbing` on the whole canvas while dragging), a grip (⋮⋮)
    before it while its header has the pointer or the artboard is selected, and "Drag to move"
    as its tooltip the first three times the pointer rests on it (`copy.artboardDragHint`,
    counted in `localStorage` when the page may use it).
  - The Studio passes it: a drop moves the artboard at once and saves it through the new
    `arrange` op (`StudioApi.arrange`, `POST /api/canvases/<file>/arrange`, `canvas_studio`
    `arrange` in an MCP App), the same `CanvasFile.arrange` as `canvas_arrange`, at the
    `layoutVersion` shown. A conflict (the agent moved artboards meanwhile) shows the file's
    layout and says nothing moved. The agent's context gets a `move` note (where the artboard
    is now, and to read `layoutVersion` again), and `canvas_describe` shows the new layout.
    ⌘Z, ⇧⌘Z and the undo buttons undo and redo a move while a move is the latest thing done
    (an edit of an artboard after it makes them undo the edit, and forgets the moves), by
    arranging back: `restoreMoves(current, previous)` in `canvas4agents/agent` gives the moves
    from one layout to another. `useCanvasEditor`'s new `onHistory(direction)` lets a host take
    an undo or redo before the documents do.
  - Fix: an artboard's actions bar showed while the pointer or the focus was anywhere in that
    artboard, its page included. With a narrow header the bar wraps above the name, into the gap
    under the row before, so moving over another artboard's page showed its bar where the
    selected artboard's bar seemed to be, anchored to the row. The bar shows for the selected
    artboard, and for another only while its own header has the pointer or the focus.

- **Fixed: Chat in a chat host sent the selection with no request.** In an MCP App whose host
  starts a turn with each message, Chat on an artboard or an element sent only what was selected,
  and the agent answered asking what to do. Now Chat opens a field next to it ("Ask the agent
  about this… or type in the chat"); Enter sends one message with the text first and the
  selection after, Shift+Enter breaks a line, Escape closes it, and an empty field sends nothing.
  The selection still reaches the model's context, so typing in the host's own input works too.
  The Design menu, Fix and comments for the agent send as before, and so does Chat for a host
  that adds the note to the person's message.
  - `@canvas4agents/studio`: `StudioHostAdapter.askInstruction` and `instructionPlaceholder`
    (`mcpHostAdapter` sets them with `ui/message`); the `element` or `artboard` note carries the
    text as `instruction`, and the message starts with it.
  - `canvas4agents/react`: `ArtboardCanvas` takes `prompt` (`CanvasPrompt`), drawn with the new
    `PromptComposer` (the comment composer's field and breadcrumb).

- **Fixed: Chat twice got the canvas stuck.** The field was not part of the canvas's layers:
  Escape on the canvas (or in an artboard) cleared the selection and left it open, a comment
  could open under it (two fields), and closing either left the focus on the page, where no key
  reached the canvas; the field also sat over the header of the artboard next to it, so clicks on
  its name and "⋯" hit the field. Now there is one field: Chat again on the same target focuses
  it, Chat elsewhere moves it, a comment or a thread opening closes it, Escape on the canvas
  closes it before anything else, and it has a × (Close). Closing it puts the focus back on the
  canvas.
  - `canvas4agents/react`: `PromptComposer` takes `target` and `bounds` (canvas px) instead of
    `at`, with `avoid` and `request` (focus again); `CanvasPrompt.request`;
    `CanvasEditorExtensions.onEscape`. The field opens below the selected element and its
    selection bubble, or below an artboard's top (all of a short one, its first 160 px of a tall
    one), not over its header; above when there is no room below; inside the canvas without its
    bars and never wider than it (`promptPlacement`, `artboardPromptTarget`).

- **Fixed: the field named a host it was not told.** The placeholder and status texts name the
  host only from its handshake (`hostInfo.name` of `ui/initialize`); without one they say "the
  chat".

- **Fixed: the agent took the selection for a request.** The `ui/update-model-context` block now
  starts with "Context only, not a request: do not act on it or mention it unless the person's
  own message refers to it.", says the selection as "Currently selected (what "this" means if
  their message says "this"): …" and kept proposals and moves as "For reference: …", with the
  nodeId and the layoutVersion as facts, not orders. The messages the person sends are unchanged.
  `mcpHostAdapter` refuses an `element` or `artboard` note without `instruction` where Chat asks
  for one, so no caller opens an empty turn.

- **Fixed: a host kept showing an old build of the View.** The View's address has a hash of its
  HTML, `ui://canvas4agents/studio-<version>-<hash>.html`, the same in `resources/list` and the
  tools' `_meta.ui.resourceUri` (`viewHash` in `@canvas4agents/mcp`); a rebuilt View with the
  same version is a new address, and older addresses still read the current View.

- **Export and Delete in the artboard's "⋯" menu.** The Studio's artboard header (and the page
  mode bar) listed settings, Design, Keep this, Export, Chat and Delete side by side. Now it keeps
  settings, the findings, Design, Keep this and Chat as buttons and ends with "⋯" (More
  actions): **Export…** opens the artboard's formats in place, with a way back, and **Delete…**
  asks "Delete <name>?" with Cancel first, so nothing is deleted without a confirmation. A narrow
  header folds its buttons into "⋯": Keep this and the findings under 360 px, Design and Chat
  under 260 px (760 and 600 px in the page mode bar), where items of the same name do the same
  (Chat still opens its field on the artboard). An artboard's actions stay shown while one of
  their menus is open.

- **The chat's card is a piece of the canvas.** The MCP App's inline card was a name, a big button
  and up to four small thumbnails on an empty box. Now every artboard of the file is drawn at one
  scale on the Studio's dotted ground, legible for the one edited last (the row starts there and
  scrolls sideways: wheel, trackpad or drag), with a peek of the next one; a tall page is cut at
  the card with a fade, and an artboard too small to see at the shared scale gets a size of its
  own. Floating pills give the file (a menu of the others when there are several) and its count,
  **Open**, and "Agent edited Home · 2 min ago" or "Agent is writing Checkout…", with the open
  comments. A click on an artboard (or Enter on it) opens the Studio on it. The card is 280 px tall
  (260 in a narrow chat), follows the host's light or dark theme, and loads only the artboards
  near the view.
  - `@canvas4agents/studio`: `StudioApp` takes `artboard` (selected and fitted once it is on the
    canvas). The state gives each artboard `updatedAt` and `editedBy`, and each project
    `openComments` (when some are open) and `agent` (`busy`, `writing`) when the server tracks the
    agent, for a page that does not read the activity. The card's layout is a pure function
    (`card-layout.ts`).
  - `@canvas4agents/workspace`: `ArtboardState` has `updatedAt` and `editedBy`;
    `CanvasFile.commentsSummary()` gives the comments' version and how many are open in one read.
  - `canvas4agents/react`: `ExpandIcon`.

- **Zoom keys and pinch zoom the canvas, not the whole Studio, in hosts that zoom the page.** In
  a host that zooms the whole page on Cmd/Ctrl + = / −, Cmd/Ctrl + wheel or a pinch (an app that
  embeds the page in its own browser engine), the MCP App View, inline and full screen, grew and
  shrank as a whole; only the toolbar and the % menu zoomed the canvas.
  - `@canvas4agents/studio`: a page zoom shell, opt-in. `mountStudio(element, { …, pageZoom:
    true })`, or the parts (`startPageZoomShell`, `startPageZoomInput`, `isPageZoomFrame`,
    `pageZoomSrcdoc`): the top document holds the Studio in a frame that stays at 100% (sized
    `100vw * zoom` with CSS `zoom: 1 / zoom`), and each page zoom step zooms the canvas by the
    same ratio around the pointer; a jump back to 100% is the canvas's 100%. The zoom is read from
    `devicePixelRatio` only, never from the host's name; storage is optional. With `relay: true`
    the shell passes an MCP App's JSON-RPC messages between the host and the frame, with
    `containerDimensions`, `safeAreaInsets` and `size-changed` in the right px. The math is
    exported as pure functions (`snapZoom`, `guessBase`, `changeOf`, `stepOf`…). `StudioApp`
    takes `onPageZoomStep` to skip a step.
  - The MCP App View uses it: a `srcdoc` frame of its own HTML (it works with an opaque origin),
    the App's messages relayed. At 100% it behaves as before. The browser Studio (`--studio`) is
    unchanged.

- **The MCP App View fills a host's side panel.** A host that shows the View in a panel without
  full screen or dimensions got the inline Studio's fixed 640 px, with the rest of the panel
  empty. The View's height now follows the host's `containerDimensions`: a fixed `height` exactly;
  a `maxHeight` up to it, or the frame when taller (a huge one, such as 5000, is no limit); in
  full screen without one, the frame; inline without one, 640 px or the frame when taller. The
  size it reports is never smaller than the frame, and through the page zoom shell it is rounded
  to the nearest px, so a frame that follows it never creeps.

- **The Studio fits a narrow panel.** In a host's side panel (about 380 px), the switchers ran
  under the history pill, the zoom pill was pushed out and the tool dock was cut at both sides.
  Now nothing overlaps or leaves the frame, in the browser Studio and in the MCP App View, also
  at a page zoom of 125%.
  - `@canvas4agents/studio`: below 600 px wide, Preview, Settings, Export and the agent's status
    go into a "⋯" menu next to undo and redo (⇧⌘E opens it). Below 480 px the top is one pill on
    one row: the switchers and "⋯", which also holds undo and redo, the zoom (its % and zoom in,
    out, to fit and to 100%) and the view (canvas or page), each as one row of small buttons,
    then Preview, Settings and **Export…**, a submenu with a way back; the keys work as before. The inspector
    and the comments cover the canvas instead of squeezing it, and the switchers' names shorten
    to fit. The breakpoints are pure functions (`chrome-layout.ts`).
  - `canvas4agents/react`: the tool dock folds its insert tools into one **Insert** menu when it
    does not fit the canvas, and scrolls sideways if it still does not; `ArtboardCanvas` takes
    `topInset` (the room over the canvas for a host's bars, default 56) and `viewBar: 'none'`
    (no zoom pill, for a host with the zoom in a menu of its own). A popover that fits
    neither below nor above its trigger stays in the frame and scrolls.
  - The camera fits the frame it ends up in. A host's frame often settles after the first paint
    (a chat card that becomes a side panel); a camera that a program had placed meanwhile (kept
    still while the agent adds artboards, an artboard shown, the agent's cursor followed) stayed
    fitted to the old size, so a page started halfway down the panel and ran off its right edge.
    Until the person moves the camera (wheel, pinch, drag, zoom keys or menu), it is refitted on
    every resize, with what the program did kept; then it stays theirs, only kept in view
    (`camera-fit.ts`, pure). `editor.camera.pin`, `panBy` and `focusArtboard` now follow the
    canvas size; `set`, `zoomAt` and `animateTo` stop it, as before.
  - The tool dock folds below its full width plus 24 px a side (was 8), measured from its items
    (the comment tool's menu button included) and again when one changes size: a frame a few px
    wider than what the host shows no longer cuts its last button.
  - Down to about 200 px (a chat's side panel next to a wide conversation): the dock puts the
    hand and the pen into its Insert menu too and drops its separators (`dockLevel`: `full`,
    `compact`, `tiny`). Menus are never wider than the frame, and the status line goes above the
    dock.
  - Menus and popovers fit a short frame: they open on the side of their trigger with room (or
    the one with more), measured by their whole height, are capped there and scroll (a thin
    scrollbar). Before, a menu taller than the frame below its trigger ran off the bottom without
    scrolling. The wheel over one scrolls it and stops at its ends; it never pans or zooms the
    canvas, and a pinch over one zooms neither the page nor the canvas. The View is never taller
    than a short panel (it was at least 420 px, which hid the dock).

- **canvas_capture reaches the Studio in the chat when it is slow to poll.** The App draws the
  capture when it asks for the agent's activity (every second); a host that holds the App's calls
  while the model's own call runs left it unseen for a few seconds, and the capture failed with
  "the Studio is not connected … with its live session on". Now a Studio in the chat seen in the
  last 10 minutes gets 10 s to take it, whatever the host's display mode (only the card in the
  conversation does not draw); a browser Studio on the live hub captures instead only when no
  Studio in the chat was seen lately. When nothing can capture, the answer says it is a limit of
  the MCP App and to call `canvas_open` (`CAPTURE_NOT_OPEN`, `captureThroughChat`).

- **canvas_capture through the Studio in a chat draws the artboard in a frame of its own.** It
  used to switch the Studio to the file and send the bridge's `thumbnail` to the artboard on the
  canvas, which failed with "The artboard did not load in time" when that artboard slept as a
  still (any narrow panel: the canvas is zoomed out below 45%, where artboards are stills) and
  with "could not open the file" for another file. Now the View reads the page (the canvas's HTML
  when it shows that file, else the backend's) and draws it in a throwaway hidden frame with the
  canvas's sandbox, CSP and bridge, as an export does: the canvas does not switch or move.
  - `canvas4agents/react`: `captureArtboardPage(page, { rect, width })`. Its errors name the step:
    loading the page (its frame never reported ready) or drawing it.
  - `canvas4agents/export`: `withArtboardFrame(options, use)` (the export's hidden frame, for any
    bridge command) and `ArtboardFrameError` (`step`: `load` or `render`).

- **canvas_capture waits for the page's images and fonts.** A capture was measured and drawn as
  soon as the page reported ready: images still loading had no height yet, and a tall landing page
  came out up to a third shorter (its image rows missing). The bridge's `thumbnail` takes
  `settle: true`, which first waits for the images and web fonts (at most 8 s, as an export);
  captures use it, the canvas's stills do not. Its answer also gives `fullHeight`, the page's whole
  height: a page too tall for one image (over about 10,000 px at 1024 px wide) is cropped at the
  bottom, and the tool's text now says so (`pageHeight`, `shownHeight` on `LiveCapture`).

## 0.3.0-alpha.19

- **The Studio on one project.** A host whose Studio page belongs to one folder (a panel of an
  agent's session) can keep it there; before, the project switcher listed every folder with a
  canvas the process knew, and the page could open them while the agent stayed on its own.
  - `@canvas4agents/studio`: `StudioApp` (and `mountStudio`) take `lockProject`: no project
    switcher, a host's `canvas` message for another project and later changes of the address are
    ignored, files of the project still switch. The state is asked for that project only:
    `StudioApi.state(project, file, { only: true })` (`StudioStateOptions`), which
    `httpStudioApi` sends as `GET /api/state?project=<key>&scope=project`, `mcpStudioApi` as the
    `only` argument and `memoryStudioApi` honors.
  - `@canvas4agents/studio/server`: `createStudioHandler({ allowedProjects: (request, url) =>
    keys })`, the limit a host relies on: the state lists only those projects, and every route of
    another project or file key (files, artboards, comments, components, keep, restore, the
    activity stream, stop, exports with Open and Reveal, and a message naming it) answers `403`,
    unknown keys included. The backend's `state` op takes `only`.
  - The MCP App View is locked on the server's project. The browser Studio (`--studio`) still
    lists every project.

## 0.3.0-alpha.18

- **The Studio as an MCP App, now the real Studio (preview).** With `--project` (or `--studio`),
  `canvas_open` and `canvas_create` show the Studio inside chat clients that show MCP Apps, such
  as Claude Desktop. In the chat it is a card with the file, a few artboards and **Open the
  Studio**; in full screen (Claude's side panel) it is the whole Studio, saving in the project
  through `canvas_studio` with the usual version check.
  - **Talk to the agent from the Studio:** a comment that mentions `@Agent` (or "Send to Agent"),
    **Chat** on an element or artboard, and the Design menu send a note to the chat
    (`ui/message`), which starts a turn; notes sent together go as one message. Claude asks the
    person to allow each one, and the status line says so. The selection and the comments left
    on the canvas go to the model's context (`ui/update-model-context`), so "this" in the next
    message is the selected element. Exports save through the chat (`ui/download-file`) when the
    host offers it. Each is feature-detected per host; without them the Studio hides its chat
    actions.
  - The agent's activity shows on the canvas: the View reads it every second. Without `--live`,
    the server now keeps an activity hub for the app.
  - `@canvas4agents/studio`: `mcpStudioApi(app)` (`StudioApi` over the app tool,
    `McpStudioError`), `mcpHostAdapter(app)` (the host adapter above). `StudioApp` takes
    `syncAddress={false}` (leave the page's address alone) and `stills={false}` (every artboard
    live, for hosts that block `blob:` images); a host adapter may set `chat: false`, a
    `sendNotice`, and answer `post` with a status text; the Studio sends a `comments` message with
    the open comments left since it opened. The Export format is remembered in memory where
    storage throws.
  - `canvas4agents`: `ArtboardCanvas` takes `stills={false}`.
  - **`canvas_capture` works in the chat:** the server queues the capture, the open Studio picks
    it up with the activity, draws the artboard and sends the image back (`captured` op). When
    the Studio in the chat is not open, the error says to show it with `canvas_open` and open it,
    not to open an editor. `@canvas4agents/studio/server`: `CaptureQueue`, and the backend's
    `captures` option; the tools take a `capture` hook (`CanvasToolsDeps.capture`).
- **The agent's comment replies show without a live editor.** `canvas_reply_comment` writes the
  reply to the file when no editor is connected; the Studio (in the browser and in the chat) now
  reads the comments again when they change (`commentsVersion` in the state) and adds what it
  lacks, and a page saving its list keeps a reply the agent wrote meanwhile. "Agent is working on
  it…" also ends when the agent's turn is over without a reply (`settled` on `CommentThread`,
  `commentSettled` on `ArtboardCanvas`).
- **The camera stays put when you send.** Sending a comment, a reply or a note opened the thread
  and centered the element, even when it was on screen. Now the canvas moves only when the target
  is not mostly visible, and then by the least that brings it in; the agent's cursor follows the
  same rule. `panToReveal` and `mostlyVisible` (`canvas4agents/react`).
- **@Agent is a token in the comment box.** It sits at the start of the text like a chat
  mention, in the same look as in posted comments, and never covers what you type. Typing
  `@Agent`, or `@` and picking it, turns "Send to Agent" on; Backspace removes it whole and turns
  it off.
- The selected element's toolbar keeps Chat; **Export** (with its formats) moved into its ⋯ menu.
  `SelectionBubble` takes `menuItems` (entries, or submenus with a Back row), and
  `ArtboardCanvas` `renderBubbleMenuItems`.
- Scroll areas of the editor (comments, panels, menus) have a thin scrollbar with no track, in
  the theme's colors.
- `canvas4agents/react`: `captureArtboard(editor, id, { rect, width })`, the capture the live
  session answers with, for hosts that capture another way.
- `canvas4agents`: the artboard bridge works in a host page with an opaque origin (`"null"`,
  a sandbox without `allow-same-origin`, as chat clients serve MCP Apps). It posted to the host's
  origin, which `postMessage` refuses for `"null"` with a SyntaxError, so the editor went silent.
  It now posts with `"*"` then, still only to its parent (the host already checks that a message
  comes from its own artboard frame). `bridgeTargetOrigin(origin)`.

## 0.3.0-alpha.17

- Released from GitHub with npm trusted publishing (provenance attached); `main` is protected and
  every change goes through a pull request (see `CONTRIBUTING.md`). Before 1.0 every release goes
  to the `latest` dist-tag. No change to the packages' code.

## 0.3.0-alpha.16

- **The Studio's server without HTTP**: `createStudioBackend({ workspace, … })` in
  `@canvas4agents/studio/server` does what the routes did, with no request or response, so
  another transport (such as an app tool of an MCP server) can serve the Studio too. One method
  per op, each taking an object of arguments and resolving to the values of `StudioApi`:
  `state`, `createFile`, `renameFile`, `deleteFile`, `openFile`, `readArtboard` (`null` when the
  artboard is gone), `saveArtboard` (`ok`, `conflict` with the current HTML, or `gone`),
  `createArtboard`, `renameArtboard`, `deleteArtboard`, `keepProposal`, `restoreProposals`,
  `comments`, `saveComments`, `components`, `exports`, `saveExport`, `openExport`,
  `revealExport`, `activity` (new: the agent's status, its drafts and the events after `since`,
  what the activity stream sends first), `stop` and `message`. `run(op, args)` calls one by
  name with arguments from anywhere (`STUDIO_OPS` lists the names; `StudioOps`, `StudioOp`,
  `StudioOpArgs`, `StudioOpResult` type them). An op refuses with a `StudioError` whose `code`
  is `bad_input`, `forbidden`, `not_found`, `conflict` or `too_large` and whose message is the
  one the routes answered; the ops also check the sizes the routes limit (an artboard or the
  comments up to `STUDIO_DOCUMENT_LIMIT`, an export up to `STUDIO_EXPORT_LIMIT`).
- `createStudioHandler` is now the HTTP layer over it: the routes, the host and origin rules, the
  content types and body limits stay there, and a `StudioError` answers `400`, `403`, `404`,
  `409` or `413` (`STUDIO_ERROR_STATUS`). The routes answer as before.
  `StudioHandlerOptions` is `StudioBackendOptions` plus the HTTP options.
  `openerCommand` and `openOnThisMachine` are unchanged (moved to their own module).

### The Studio as an MCP App (preview)

- `@canvas4agents/mcp` with `--project` or `--studio` offers the Studio to chat clients that show
  [MCP Apps](https://modelcontextprotocol.io/extensions/overview):
  - the `resources` capability and the resource `ui://canvas4agents/studio-<version>.html`
    (`text/html;profile=mcp-app`). Its `_meta.ui` gives the View's `csp.resourceDomains` (common
    font, CDN and image hosts, plus `--app-domain`), `permissions.clipboardWrite`,
    `prefersBorder: false`, `availableDisplayModes` and `preferredDisplayMode` (`fullscreen`,
    `--app-display inline` for the chat). Any version's address answers the current View.
  - the new tool `canvas_open` (`file`: a slug or name). Its result gives the project, the file
    and its artboards in `structuredContent`.
  - `_meta.ui.resourceUri` on `canvas_open`, and on `canvas_create` unless `--no-app-on-create`.
  - the app-only `canvas_studio` (`_meta.ui.visibility: ["app"]`): `{ op, ...args }`, run by
    `createStudioBackend().run`, with every op but `message`.
    - The result is the op's value in `structuredContent` (`{ result }` when it is not an
      object). A save conflict is a value too.
    - A refusal is a tool error with `structuredContent: { error: { code, message } }`, the
      `StudioError` code (`server_error` for anything else).
    - `saveExport` takes the file as `dataBase64`.
    - Opening exports works only over stdio, where the server runs on the person's machine.
- The app is offered to **every** client, not only to those that declare the extension: Claude
  Desktop shows MCP Apps without declaring `io.modelcontextprotocol/ui`. Clients without MCP Apps
  ignore `_meta.ui` and show the tools' text. Hosts that honor `visibility` keep `canvas_studio`
  from the model, and its description tells a model not to call it.
  - `--no-app` turns the app off.
  - What the client declared is only logged (`CanvasAppOptions.onClient`).
- With `--studio`, `canvas_create` opens no browser Studio for a client that shows the View: one
  that declared MCP Apps, or whose View already called `canvas_studio`.
- `createCanvasMcpServer({ app })` (`CanvasAppOptions`: `backend`, `projectKey`, `html`,
  `onCreate`, `domains`, `preferredDisplayMode`, `version`, `onClient`) for hosts that build their
  own server. Also exported: `MCP_APPS_EXTENSION`, `MCP_APP_MIME_TYPE`, `STUDIO_APP_DOMAINS`,
  `studioResourceUri`, `CANVAS_STUDIO_OPS`.
- The View is a placeholder for now. It connects with the `App` class of
  `@modelcontextprotocol/ext-apps` and shows the project, its files and the artboards through
  `canvas_studio`. The Studio itself comes in the next version.
  - `@canvas4agents/studio` builds the View into one HTML file with its scripts and styles inline
    (`dist/mcp-app/studio.html`, `STUDIO_MCP_APP_HTML` from `@canvas4agents/studio/server`). The
    build fails if the file would load anything.
  - `@canvas4agents/studio/server` also exports `STUDIO_DOCUMENT_LIMIT`, `STUDIO_EXPORT_LIMIT`,
    `STUDIO_MESSAGE_LIMIT` and the `StudioState` type.

## 0.3.0-alpha.15

### Security

- **A failing route no longer hangs the request or stops the process**: several routes of
  `createStudioHandler` (exports, files, "Keep this", restore, comments, artboards) returned their
  promise unawaited, so an error (invalid JSON, an export folder linked out of the project, no
  `open` / `xdg-open` on the machine) left the request unanswered and rejected outside the
  handler, which Node turns into an exit. The handler now awaits every route in one place and
  answers each failure: `400` (not JSON, not an object, a bad name or path), `403` (another
  origin, a path out of the project), `404`, `413`, `415` (a body of the wrong type) or `500`
  with a short message, never a stack; the promise it returns never rejects. New
  `onError(error, request)` option for the host's log (`startStudioServer` logs with `log`).
  `@canvas4agents/mcp` logs an unhandled rejection instead of exiting.
- **Every change needs the Studio's own `Origin`**: `POST`, `PUT`, `PATCH` and `DELETE`
  (saving an export, Open and Reveal included) are refused (`403`) without an `Origin`, or with
  one other than the server's (`origin`, else `http://<Host>`) and the new `allowedOrigins`
  option (a list, or a function giving one; for a host whose page reaches the routes through
  its own server). Before, a request without `Origin` passed, and Open / Reveal start a program.
  JSON bodies need `content-type: application/json`, and an export's bytes a type of their own,
  not `text/plain`, a form's type or none (`415`): a page of another site cannot send those
  without a preflight, which the server never grants. `httpStudioApi().saveExport` sends the
  file's type (`application/octet-stream` when it has none).
- **An export folder that leads out of the project** (a link, or `.canvas4agents` a link to
  elsewhere) answers `403` for the list, a save, Open and Reveal (it was `500`, an empty list or
  `404`). `exportFolderLeavesProject(directory)` and `OutsideProjectError` (thrown by
  `writeProjectFile` and `saveExport` for a path out of the project) in
  `@canvas4agents/workspace`.
- **No links in the list of exports**: `listExports` (and `GET /api/exports/<project>`) leaves
  out links, wherever they point, as Open and Reveal refuse them; before, a link to a file
  outside was listed with its size and date.
- **Open and Reveal start their program without a shell, paths never read as options**:
  `openerCommand(file, how, platform?)` (exported from `@canvas4agents/studio/server`) gives
  `open -R -- <file>` / `open -- <file>` on macOS, `xdg-open <file or folder>` elsewhere (it
  takes no `--`; paths are absolute), and on Windows `explorer.exe /select,"<file>"` passed as
  written (`windowsVerbatimArguments`): explorer parses its own command line, and Node's quoting
  of the whole `/select,…` argument opened Documents for a path with spaces or commas. A missing
  opener answers `500` "No open on this machine to open files.".

## 0.3.0-alpha.14

- **Two copies of the server in desktop chat apps**: Claude Desktop starts a server twice (chat
  and code sessions); the second exited on "Port 4747 is in use" and the chat could land on it.
  With `--studio` and no `--port`, a taken port now falls back to a free one (the Studio asks
  its server for the hub's port). `startLiveHub` rejects with `code: 'EADDRINUSE'`.
- **One rule for a name taken**: an export never writes over a file; the new one gets `-2`, `-3`…
  before the extension. `canvas_export` follows it (it used to replace) unless the new
  `overwrite: true`, and its result gives the paths written. Shared helpers for hosts:
  `numberedName`, `exportFileName`, `EXPORT_EXTENSIONS` (`canvas4agents/export`);
  `writeProjectFile(…, { overwrite })` (now numbering by default), `uniqueExportPath` (creation
  with `wx` and the next number on a clash), `saveExport`, `listExports`, `exportFileOf`
  (`@canvas4agents/workspace`). `ToolProject.writeFile` takes `{ overwrite }`.
- **Host downloads say where**: `StudioHostAdapter.download` may answer (or resolve to)
  `{ name?, path?, label? }`; the status line shows the label, else "Exported <name> in
  <folder>", and the Export menu lists it. `false` and nothing work as before.
- **Recent exports in the Export menu** (top right): the project's latest 10, newest first, with
  their format and time, from the export folder (canvas_export's files too) and what the page
  saved, with Open and Reveal in folder through the new optional `openExport(item)` /
  `revealExport(item)` of the host adapter, else the server's; an action nobody provides is
  hidden.
- **Studio server**: `GET /api/exports/<project>` (the list), `POST /api/exports/<project>?name=`
  (saves a file there, numbered, up to `STUDIO_EXPORT_LIMIT`, 100 MB), and `POST …/open` /
  `…/reveal` (`{ path }`, files of the export folder only) when `createStudioHandler` gets
  `openExports` (`true`: `open` / `open -R` on macOS, `explorer` on Windows, `xdg-open` on the
  folder elsewhere; `openOnThisMachine`). `StudioApi` gains the optional `exports`,
  `saveExport`, `openExport`, `revealExport` (`httpStudioApi` implements them; an older server
  lists none). Without a host `download`, the Studio saves an export in the project through
  `saveExport` instead of downloading it (a browser download when the server cannot keep it),
  so the files of the person and of the agent are in one place, listed and one click away.
  `@canvas4agents/mcp --studio` turns `openExports` on.
- **Findings placed by class**: a class the finding names (`.card-body`, `class="…"`, a quoted
  name such as Impeccable's `<div> "card-body": …`, or a bare word of its snippet that is a class
  of the page) picks the elements with it; the line, tag and quoted text tell them apart, and
  `approximate` marks the ones left near. Page-level findings (line 0, such as
  `kicker-above-heading` or `overused-font`) are placed over the whole page by quoted text,
  class or a tag the page has once; when nothing names an element they get `scope: 'artboard'`,
  read "whole artboard" in the tools' lines and the fix note, and the Studio's findings list
  shows them as "whole artboard".

## 0.3.0-alpha.13

- `@canvas4agents/mcp`: `--project` / `--studio` without a folder no longer fail in desktop chat
  apps. They start MCP servers in `/`, so the project was `/.canvas4agents` and `canvas_create`
  failed with `ENOENT`. When the current folder is the file system's root or not writable, the
  project is `~/canvas4agents` (created if missing, and logged). A folder given on the command line
  is used as is, with a leading `~` expanded (JSON configs pass arguments without a shell).

## 0.3.0-alpha.12

Export: artboards, one element or a whole file as PNG, SVG, PDF or HTML, from the Studio's
Export menu and from the agent's new `canvas_export` tool.

- `canvas4agents/export` (new entry point, no dependency): `exportArtboard`, `exportArtboards`
  (several as one ZIP, or one PDF with a page per artboard), `captureExportSnapshot` (the page in
  a hidden artboard iframe at the artboard's width: the canvas is not woken or moved),
  `inlineSnapshot` (one SVG with the style sheets, web fonts of the characters shown and images
  inlined as data URLs, media queries and viewport units decided for the artboard's screen),
  `rasterize` (drawn band by band into a streamed PNG), and the writers `encodePng`, `createPdf`
  (pages as images, sized in points, cut under 19,200 px), `createZip` (stored), plus
  `elementDocument` (an element as a page with the artboard's head), `exportFolder`,
  `exportBaseName`, `uniqueNames`, `printHtml` (the browser's print dialog, for a PDF with text).
  Limits: images and fonts without CORS are missing (listed in `missing`), iframes and videos
  without a poster are grey boxes, pages stop at 20,000 px.
- Bridge command `exportSnapshot` (`{ path?, transparent? }`), answered with `exportSnapshot`;
  the host checks its shape and sizes, and the root attributes that land inside a tag.
- `canvas4agents/react`: `exportEditorArtboards(editor, items, options)` and
  `editorExportTarget`. `useAgentSession` answers the agent's exports.
- Live protocol (still `canvas4agents-live/2`): an optional `export` request (`format: 'png' |
  'svg'`, `scale`, `nodeId`, `transparent`) answered with `exported` (base64 data, sizes,
  `missing`); an editor offers it with `capabilities.export` in `hello`, and servers only send it
  then. `LiveSource.export`, `LiveEditors.exportArtboard`, `LiveCapabilities`, `LiveExport`,
  `LiveExportOptions`, `fromBase64`. The hub waits up to 90 s for an export.
- `canvas_export` (`format`, `id` with optional `nodeId`, `artboards`, `file`, `scale`,
  `transparent`, `combine`, `path`): writes into the project folder (default
  `.canvas4agents/exports/`) and lists the paths; a path outside the project is refused. HTML is
  read from the files; PNG, SVG and PDF are drawn by the open editor, with the same "not
  connected" text and editor link as `canvas_capture`. The tool exists when the project has
  `ToolProject.writeFile` (new): `toolProject` writes inside the project folder
  (`ToolProjectOptions.writeFile`, `writeProjectFile` refuses `..`, absolute paths and links out
  of the folder), and `canvas4agents-mcp --dir` too. `parseExportInput`, `ExportInput`.
- `@canvas4agents/studio`: the Export menu replaces the "Export HTML" button (top right, ⇧⌘E):
  a format (PNG 1x or 2x, SVG, PDF, HTML, remembered) and the place (this artboard, the selected
  element with an optional transparent background, all artboards of the file). Also in each
  artboard's header and in the selection bubble. Files go through
  `StudioHostAdapter.download(name, blob)` when the host has it (a frame that cannot download),
  else as a browser download.
- `@canvas4agents/workspace`: the `exports` folder inside the canvas folder is never taken for an
  old single canvas; `atomicWrite` takes bytes too; `EXPORTS_FOLDER`.

## 0.3.0-alpha.11

Findings grouped in the Studio's fix request too, placed on their element when the linter only
describes them, and sizes the tools cannot honour refused instead of replaced.

- `canvas4agents/agent/findings`: a new entry point without the HTML parser (it imports nothing)
  with `DesignFinding`, `DesignSeverity`, `plainMessage`, `findingLines`, the new
  `findingGroupLines(findings, limit?)` (one artboard's lines: one per rule with its count, an
  example and the element of the first, at most 8 rules and then `- …and N more rules (M
  findings)`), `DesignFindings` and the limits. `canvas4agents/agent` still exports them all, and
  `locateFindings`. `@canvas4agents/studio`: the `design` message for `command: 'fix'` carries
  `lines` (the findings as `findingGroupLines` gives them) next to `findings`. A host can list
  `lines` in its fix note as they come and drop its own line per finding (and its cap: there are
  at most 9 lines).
- `locateFindings` places findings that only describe the problem (no column, a snippet such as
  `9px functional text "Lorem ipsum" (below 11px floor)`): by the text the snippet or message
  quotes ("…", “…”, ‘…’, '…'; the element's own text first, entities decoded, whitespace ignored),
  and by tag: `DesignFinding.tag` (new, optional), else a `<tag>` the snippet or message names,
  else one its rule implies (a heading, button, link, image or form rule). Several candidates are
  told apart by the line; `approximate` when several remain. A line past the end of the HTML is
  not used (the finding can still be placed by its text). Impeccable's `detect` (0.1.51) counts
  lines in the file as written, so the core maps them as they come; a host should check the same
  string it gives the core (`CheckedArtboard.html`).
- `canvas_create` refuses a width that is not a whole number from 240 to 3840 ("Artboard 1 has the
  width 200: pass a whole number of px from 240 to 3840 …") instead of using 1280 silently, as
  it refuses a missing `html`; `canvas_capture` refuses an image `width` outside 64–1024 and a
  `rect` that is not a part of the page. `parseCaptureInput`. Hosts that skip the schema check
  get the same errors as MCP clients.

## 0.3.0-alpha.10

Design findings that read well in a tool result and land on the right element, editor links only
where the user can open them, and artboard headers that keep their name on narrow artboards.

- `findingLines` groups the findings of each artboard by rule and severity (most severe and most
  frequent first): one line per rule with its count (`×12`), one example message and the element
  of the first (`first element 2.1`), at most 8 rules per artboard and then `…and N more rules`
  (`FINDING_RULES_LISTED`; a third argument changes it). The `DesignFindings` store and the Studio
  still get every finding (up to 100 per artboard). A host can drop its own grouping.
- `DesignFinding` takes an optional `column` and `snippet` (the source the finding is about, as the
  linter gives it): `locateFindings` looks for the snippet (whitespace may differ, a trailing `…`
  is cut) nearest that position on the line, else takes the element at the column. With only a
  line that holds several elements, it places the finding on the element that holds them all and
  marks it `approximate: true` (the tools say "around element …", the Studio's findings list says
  "near"); when only the body holds them (a page written on one line), `nodeId` stays unset
  instead of pointing at the first element. A host can pass its detector's snippet and column
  as they come.
- Findings' messages are made plain where they enter the core (`locateFindings` and
  `DesignFindings.set`): dashes used as punctuation (— and spaced –) become ": " or ", ", ranges
  such as `4–5` keep theirs, whitespace collapses. `plainMessage`. A host can drop its own clean-up.
- `CanvasToolsOptions.editorLink` (also in `ToolTextOptions`): `'share'` (default) or `'none'` for
  an `editorUrl` that is the host's own panel, which the user cannot open by a link. With `'none'`,
  or without `editorUrl`, no text mentions a link: the create result, the "not connected" and "does
  not show the file" errors of capture and replies, `canvas_list` (no `editorUrl`) and the
  descriptions of canvas_list and canvas_capture. A host that gives `editorUrl` for its embedded
  panel should set `editorLink: 'none'` and can drop its rewriting of those texts.
- `canvas4agents/react`: an artboard's header gives its name the room its actions leave (actions
  at their natural width, the name truncated with an ellipsis); when that is under 64 px the
  actions move to a line of their own above the name, and on a header under 260 px wide they show
  icons only. An action shows an icon and a label with `c4a-action-icon` and `c4a-action-label`;
  "Keep this" does. `@canvas4agents/studio`: Design, Chat and Delete do too.

## 0.3.0-alpha.9

Hosts with several projects, design-check findings in the core, and the tools that needed a live
editor always there.

- Projects in the live protocol (still `canvas4agents-live/2`; the new field is optional, so older
  editors and servers keep working and match a collection by slug as before):
  `LiveDocument.project` and `LiveComment.project` (a project key), `project` next to `shown` in
  `hello` and `documents`, and back on `write` and `capture`. `LiveSource.project()`;
  `useAgentSession({ project })`; the Studio's live session sends its project's key.
  `@canvas4agents/mcp`: the hub keeps the editors' documents per project, and
  `hub.forProject(key)` (`LiveEditorsView`) only sees what editors show of that project.
  `ToolProject.key` (set by `toolProject` in `@canvas4agents/workspace`): `createCanvasTools`
  then uses `live.forProject(key)`, so one hub serves several projects and another folder's
  "main" is never taken for this one's. A host can drop its own record of which project the
  Studio shows and its wrapper that turned a file's `liveCollection` off for other projects.
- Design findings: `DesignFinding` (`file`, `artboard`, `rule`, `severity`, `message`, and the
  element as `nodeId`, `selector` or `line`), `locateFindings` (selector or line to `nodeId`),
  `findingLines` and the `DesignFindings` store in `canvas4agents/agent`. `CanvasToolsDeps`:
  `designCheck(written)` (the host's linter; canvas4agents ships none) and `designFindings` (the
  store); create and apply list the findings and keep the latest per artboard. `check(written)`
  still works and adds its lines after them; `CheckedArtboard` is what both get.
  `@canvas4agents/studio`: `StudioProject.findings` (the shown file's, by artboard), the server's
  `designFindings` option, `memoryStudioApi` artboards with `findings`, and on each artboard
  header a findings badge (count, list, a finding selects its element, "Ask the agent to fix
  them") and, with a host, a Design menu (`designCommands`, `DESIGN_COMMANDS`); both send a
  `design` message (`StudioOutMessage`) to the host. `DesignFindingsButton`, `DesignMenu`. A
  host can drop its own findings route, badge, menu and report formatting, keeping only its
  linter. `canvas4agents/react`: `editor.selectNode(artboard, id, 'path')` selects by the
  agent's element id.
- `canvas_capture` and `canvas_reply_comment` are always listed; without a live editor capture
  answers that the editor is not connected, with the address from `editorUrl` when the host
  gives one. A host can drop its stand-ins for them.
- `canvas_reply_comment` replies in the file's saved comments when no live editor shows the
  comment's file (`ToolFile.replyComment`; `CanvasFile.replyComment` and `replySavedComment` on
  disk), instead of failing with "No comment"; the live editor still answers for the file it
  shows.
- `canvas_list`: its description now names `defaultFile`, `editor` (`open on the file "…"`,
  `open on another project` or `closed`) and `editorUrl`. The key is `editor` (a host that called
  it `studio` before moving to the core should say `editor` in its own texts).
- `@canvas4agents/studio`: `GET /api/state` answers the projects as `projects` (was `canvases`)
  and takes `?project=<key>` (`?canvas=` still accepted); `httpStudioApi` sends and reads the new
  names, so update the server and the page together. The page's own address keeps `?canvas=`.
- The design skill moves into the core: `@canvas4agents/mcp` ships `canvas4agents-design` at
  `skills/canvas4agents-design` (`SKILL.md` and `references/craft-adapter.md`, exported as
  `@canvas4agents/mcp/skills/*`), host-neutral ("the Studio", the Design menu only when the
  Studio has one, a relative link to its adapter). `canvas4agents-mcp install-skill [--claude]
  [--codex] [--project] [--dir <folder>] [--force]` copies it to Claude Code's or Codex's skills
  folder (or prints where it would go), never replacing a copy without `--force`; the MCP server
  serves it as the prompt `canvas4agents-design` (`skillPrompt: false` turns it off).
  `installSkill`, `installSkillCommand`, `skillsFolder`, `skillText`, `SKILL_DIR`. A host can load
  the skill from the package and drop its own copy. Credits: the adapter follows the format of
  Craft's adapters (MIT) and guides Impeccable's commands (Apache-2.0).

## 0.3.0-alpha.8

The Studio shows up by itself for any MCP client.

- `canvas4agents/agent`: `CanvasToolsDeps.editorUrl(file)`, the address where the user opens the
  editor. canvas_create gives it when no live editor shows the file (for the agent to share),
  canvas_list answers it as `editorUrl`, and the "not connected" errors include it.
- `@canvas4agents/mcp`: with `--studio`, the browser opens on the Studio (on the file just made)
  when the agent creates artboards or needs the editor and no Studio is connected, at most once
  every 30 s; `--no-open` turns it off. The tools give the Studio's address and call it "the
  Studio". `openBrowser`, `editorOpener` behind it.

## 0.3.0-alpha.7

The site moves to canvas4agents.dev, with a landing page, and the demo gets a whole project.

- `canvas4agents`: `artboardStyles(html)` in `canvas4agents/agent` (the style sheets of an
  artboard as written); `CanvasInsertable.preview.styles` and the `styles` option of
  `projectInsertables`, so the Insert panel previews a project component with the style sheets of
  its artboard instead of unstyled.
- `@canvas4agents/studio`: `StudioApi.components` answers the `styles` of the Components file's
  artboards (memory and server backends), and the Insert panel uses them. `memoryStudioApi` seeds
  take `comments`.
- The site (`site/`, `npm run dev:site`, `npm run build:site`): the landing page at
  https://canvas4agents.dev/ and the online demo at https://canvas4agents.dev/demo/. The old demo
  address redirects there. An agent set up with `--allow-origin https://canvas4agents.ocabral.dev`
  needs `--allow-origin https://canvas4agents.dev` now (the demo's Connect agent shows it).
- The demo is a whole project of a fictional analytics product, Orbit: a landing page (desktop and
  mobile), app screens, a Components file with 20 marked components, two hero proposals for Keep
  this, comments with the agent's replies and a sketch. Dark header, like the site.
- `DESIGN.md`: the brand of the site and the demo.

## 0.3.0-alpha.6

The online demo is the Studio.

- `@canvas4agents/studio`: `StudioApp` props `canvasHost` (images, links, fonts, color picker for
  the canvas) and `onViewChange` (`StudioView`: the project, file and artboard shown and the agent
  session's status, for the page around the Studio). The Studio fills its container in a flex
  layout, and hides the agent badge when it has no live session to show.
- The online demo (`examples/studio`, `npm run dev:studio`, `build:demo`) is the Studio on a
  project kept in the page, with two files ("Main" with the samples, "Proposals" with a group),
  Paste HTML, the agent setup dialog and `?live=1`. `examples/react` stays as the example of the
  canvas in your own app.

## 0.3.0-alpha.5

Sketch on an artboard, and the agent reads the sketch.

- `canvas4agents/react`: a pen tool (`'draw'` in `CanvasTool`, key P, toolbar button with 3 colors
  and 2 widths). Strokes follow pen pressure, are smoothed and simplified, and keep their width on
  screen at any zoom; the artboard drawn on stays awake while the pen is on. Each stroke is one
  undo step. `useCanvasEditor({ drawing: false })` hides it. Exports `DrawLayer`, `sketchStroke`,
  `SKETCH_COLORS`, `SKETCH_SIZES` and their types; `PenIcon`.
- Saved in the artboard's HTML as the last child of `<body>`: `<svg data-component="sketch">`,
  absolutely positioned, `viewBox` in page px (paths at the page's own coordinates), one filled
  path per stroke; one sketch per drawing session. New bridge command `appendSketchStroke`
  (validated path, color and box; refused on locked pages).
- `canvas4agents/agent`: `describe` shows a sketch in one line (`svg sketch: 3 strokes, box
  120,340 400×200`); the tool descriptions tell the agent to read a sketch as instructions on the
  elements under it and remove it once done.

## 0.3.0-alpha.4

The agent follows the project's design brief.

- `canvas4agents/agent`: `summarizeBrief(file, text)` (the frontmatter tokens and visual sections
  of a DESIGN.md first, capped), `briefLine(context, { setup })`, `DesignContext`, `BRIEF_FILES`.
- Tool contract: `ToolProject.designContext()` (optional). With it, `canvas_design_context` returns
  the summaries of DESIGN.md and PRODUCT.md (plus the host's `extra`), `canvas_create` and
  `canvas_components` tell the agent to follow the brief, and a create in a project without
  DESIGN.md says not to invent a style. Options `designBrief`, `briefSetup` (how to write one).
  The `check` hook (since 0.3.0-alpha.0) is the place for a design linter.
- `@canvas4agents/workspace`: `findDesignContext(directory)`; `toolProject` reads the brief at the
  project folder (`designContext: false` to leave it out, or a function of your own). So
  `canvas4agents-mcp --project` and `--studio` have `canvas_design_context`.

## 0.3.0-alpha.3

The Studio: a whole editor for a project's canvas files with an agent, and its local server.

- New package `@canvas4agents/studio`:
  - `StudioApp` and `mountStudio(element, { api, host })`: project, file and artboard switchers
    (new, rename, duplicate, delete), version-checked saves with polling, persistent comments,
    "Keep this" with Undo in the status line, the project's components in the Insert panel, the
    page view, the live session with the agent (`collection` = the file shown) and its presence.
    The URL keeps `?canvas=<project>&file=<slug>`.
  - `StudioApi`, the backend contract, with `httpStudioApi()` (the Studio server) and
    `memoryStudioApi({ projects })` (a page without a server).
  - `StudioHostAdapter`: an app that embeds the Studio gets what the person picks as notes for
    its agent (`contextNote`), and can switch the project or file shown.
  - `@canvas4agents/studio/server`: `startStudioServer({ workspace, hubPort, activity, drafts,
    onMessage, routes })` and `createStudioHandler`, on `127.0.0.1`, refusing other host names
    and writes from other sites; artboards are served as plain text.
- `@canvas4agents/mcp`: `--studio [folder]` (a project, the live editor and the Studio;
  `--studio-port`). Activity events carry the project's key.
- `examples/studio` (in memory) and `examples/agent-client --studio`.

## 0.3.0-alpha.2

"Keep this" on an agent's proposals, with undo.

- `canvas4agents/react`: `CanvasArtboard.group` (optional); `useKeepProposal({ editor, artboards,
  onKeep })` with `canKeep`, `ask`, the `dialog` to render, `busy` and `last` (with its `undo`);
  `KeepProposalDialog`, `KeepProposalButton` (for `renderArtboardActions`); `proposalSiblings`,
  and `keepProposal`/`restoreProposals` for artboards held in memory (undo puts each one back in
  its place). Texts in the `proposals` copy (en, pt, es).

## 0.3.0-alpha.1

The agent shows up in the editor: a cursor on the element each tool works on, a status pill with
Stop while its turn runs, and placeholders for the artboards it is still writing.

- `canvas4agents/agent`: `ActivityHub` (events with a short replay, turn status by session,
  `setStopper`, `subscribe`/`subscribeAll`), `DraftTracker` (a create call's streamed input,
  parsed into names, widths and HTML so far, until it created its artboards or failed), `sse()`,
  and for editors `ActivityState`, `EMPTY_ACTIVITY`, `reduceActivity`, `parseActivityMessage`.
- Live protocol: the server may send `activity` messages (editors that do not show them ignore
  them; same protocol version). `connectLiveSession({ onActivity })`.
- `@canvas4agents/mcp`: the live hub has an `activity` hub, forwards it to every editor (an editor
  that connects in the middle of a turn gets the status and current drafts), and each tool call
  publishes its start and end events there. Options `activity` and `projectKey`.
- `@canvas4agents/workspace`: `serveActivity` streams a project's activity as server-sent events.
- `canvas4agents/react`: `AgentPresenceLayer({ editor, activity, file, onOtherFile, onStop,
  submittedAt, agentName })`, drawn over `ArtboardCanvas` through the camera: the agent's cursor
  glides to the element of each call (the artboard when it sleeps), a status pill with Stop, a
  glow while the turn runs, draft placeholders after the rightmost artboard with the HTML written
  so far, and the camera pans to the target only while the user is idle. Respects reduced motion.
  `useActivityStream(url)` (server-sent events), `useActivityState()`, and
  `useAgentSession(...).activity`. Texts in the `presence` copy (en, pt, es); colors from
  `--c4a-presence-accent`.
- The online demo shows the agent in live mode.

## 0.3.0-alpha.0

The canvas tools are a portable contract, and the MCP server serves them under new names.
**Breaking** for MCP users: the tools are renamed (no aliases):

| Before              | Now                                       |
| ------------------- | ----------------------------------------- |
| `list_documents`    | `canvas_list` (files and their artboards) |
| `read_document`     | `canvas_read`                             |
| `describe_document` | `canvas_describe`                         |
| `apply_operations`  | `canvas_apply`                            |
| `capture`           | `canvas_capture`                          |
| `list_comments`     | `canvas_comments`                         |
| `reply_comment`     | `canvas_reply_comment`                    |
| –                   | `canvas_create`, `canvas_components`      |

- `canvas4agents/agent`: `createCanvasTools({ project, live, openEditor, onActivity, onCreated,
  check, options })` returns the tools (name, description, JSON schema, handler) for any agent
  host. A call resolves its file (by `file`, a qualified id `<file>:<id>`, or the one file that
  has the id), reads and writes through the live editor when it shows the file (and saves the
  file too), warns when new HTML ignores a project component, and emits start and end activity
  events. Options: `proposals`, `editorName`, `componentsFile`, `insertLimit`, `notes`,
  `maxHtmlBytes`, `openTimeoutMs`.
- `ToolProject` and `ToolFile`, with `storeProject(store)` (a plain store, plain ids) and
  `liveProject(live)` (what the editors show); `toolDescriptions`, `TOOL_INPUTS`,
  `parseCreateInput`, `validateInput`.
- `@canvas4agents/workspace`: `toolProject(project, { liveCollection })`.
- `@canvas4agents/mcp`: `createCanvasMcpServer({ project | store | live, tools, hooks })`; the CLI
  gains `--project [folder]` (with `--folder`), alone or with `--live`. `--dir` can create
  artboards (new `.html` files); `createDirectoryStore` gains `create`.
- `examples/agent-client` uses the new names and `--project`.

## 0.2.0-alpha.1

A new package, `@canvas4agents/workspace`: a project's canvas on disk. No breaking changes.

- `openProject(directory, { folder })` and `Project`: canvas files in `.canvas4agents/` by
  default (`files.json`, `files/<slug>/`), create, copy, rename and delete files, the file the
  editor shows, and the move of an old single canvas into "Main" (renames only, resumable).
  `Project` is a `CollectionStore`.
- `CanvasFile`: artboards as HTML files with a manifest (names, groups, widths, order), writes
  with a version check, comments, and `store()` as a `DocumentStore`.
- `keep(id)` and `restore(trash)`: "Keep this" on a proposal removes the rest of its group into
  `.trash/` (the latest 20, on disk, so Undo works after a restart).
- `projectIndex(project)`: files, artboards (qualified ids) and components for a picker;
  `indexChanges(message)` says which activity messages change it.
- `canvas4agents/agent`: `toLiveComments(saved)`.

## 0.2.0-alpha.0

Collections and live protocol version 2. Upgrade `canvas4agents` and `@canvas4agents/mcp`
together: a version 2 editor cannot connect to an older agent server (it says so and stops
retrying); the new server still accepts version 1 editors.

- Live mode keeps several tabs connected. A new tab no longer pushes the previous one out (the two
  used to take turns reconnecting). Requests go to the tab used last (`session.focus()`, sent by
  `useAgentSession` on focus and clicks); a write also reaches the other tabs with the artboard at
  the same version.
- Live protocol `canvas4agents-live/2`: `LiveDocument.collection`, `LiveComment.collection`,
  `shown` in `hello` and `documents`, a `focus` message, `collection` in `write` and `capture`,
  and an `error` message before the server closes with `LIVE_CLOSE_PROTOCOL` (4001).
  `LIVE_PROTOCOLS` lists what a server accepts. `LiveSessionOptions.onError`.
- `LiveSource`: optional `shown()`; `write` and `capture` get the document's `collection`.
- `canvas4agents/agent`: `CollectionStore` and `CollectionInfo`, `qualifyId`, `splitId`,
  `collectionSlug`, `findCollection` and `createMemoryCollections`.
- `LiveHub` (`@canvas4agents/mcp`): documents of a collection have the id `<collection>:<id>`;
  it is a `CollectionStore` too (`collections()`, `collection(ref)` with the collection's own
  ids), and gains `editors` and `shown`. Its comments carry qualified `documentId`s.
- `useAgentSession`: `collection` option; `error` in the result when the server refuses the
  editor. The online demo shows that reason.

## 0.1.0-alpha.5

The Insert panel and a wireframe library, in a new entry `canvas4agents/react/library`. No
breaking changes.

- `LIBRARY_INSERTABLES`: 45 small components (structure, text, form, content, page blocks,
  shapes) with inline styles that take the page's colors; the toolbar keeps text, button, image
  and section.
- `InsertPanel`, `InsertButton` and `useInsertPanel()`: search, sections, click then place, or drag
  onto an artboard. The I key opens it (pass `state.keyHandler` in the editor's `keyHandlers`);
  while it is open, typing searches and Escape closes it.
- `projectInsertables(components, { limit, group, tooLarge })`: the project's components
  (`extractComponents`) as panel items, one per variant; past the insert limit they show as
  unavailable with the reason.
- `CanvasInsertable`: `group`, `keywords`, `preview: { width, sandbox }` and `disabled`.
- i18n: `library` copy in en/pt/es. The library's own item labels are English for now.
- The online demo has the panel.

## 0.1.0-alpha.4

Host helpers in `canvas4agents/agent`. No breaking changes; all portable (no DOM, no Node APIs).

- `elementAt(html, path, limit?)`: an element's HTML as written, its CSS selector and tag.
- `contextNote(item, { tools?, canvasName? })` with `ContextItem` (`artboard`, `element`,
  `component`, `comment`, `choice`): the note for the agent's chat, with the tool names to use
  (default `canvas_*`, `DEFAULT_CONTEXT_TOOLS`).
- Components: `extractComponents`, `readComponents`, `reuseWarnings(html, components, { componentsTool,
  collection })`, `addedHtml`, `componentName`, `COMPONENT_NAME`, `DEFAULT_VARIANT`,
  `DEFAULT_COMPONENTS_COLLECTION` ("Components").
- `PartialJsonReader`, `draftInput`: an incremental, tolerant JSON reader for streamed tool input.
- Activity types and labels: `AgentEvent`, `AgentStatus`, `ActivityMessage`, `Draft` (with
  `project`), `thingOf`, `editLabel`, `callLabel`, `createLabel`.

## 0.1.0-alpha.3

Camera API, page mode and a dotted background. No breaking changes.

- `editor.camera`: `get`, `subscribe`, `set`, `panBy`, `zoomAt(ratio, { clientX, clientY })`,
  `fit`, `pin` (no refit when artboards are added), `focusArtboard`, `animateTo(rect, { padding,
  duration, maxZoom })`, `artboardRect` and `toClient`. Without a mounted canvas, calls do nothing.
- `ArtboardCanvas page="<artboard id>"`: page mode, one artboard fitted at the top. The others keep
  their documents and undo history in the editor; fit (⇧1) fits the page.
- `ArtboardCanvas background="dots"`: a dot grid that follows the camera (`--c4a-dots` sets its
  color).
- Exports: `CanvasCameraControl`, `CanvasWorldRect`, `CanvasCameraAnimation`, `cameraToShow`,
  `dotTile`, `DOT_GAP`. `CanvasCamera` now comes from the camera module (same shape).
- The online demo uses the dotted background.
- `@canvas4agents/mcp`: `--allow-host <host>` (repeatable) accepts another Host header with
  `--http`, for a tunnel to clients that only reach servers on the internet (ChatGPT).
- Online demo: **Connect agent** asks which client you use and shows its setup (Claude Code, Claude
  Desktop, OpenCode, Codex, Cursor, VS Code, Antigravity, Gemini CLI, Windsurf, ChatGPT, other).

## 0.1.0-alpha.2

Tooltips and an in-page color picker. No breaking changes.

- Tooltips on the canvas's own controls: text and shortcut ("Undo ⌘Z", spelled "Ctrl+Z" off a
  Mac), after a short delay, in the top layer. `CanvasHostProvider`: `tooltips={false}` turns
  them off; `onTooltipChange(shown)` for hosts that must ask their window to redraw.
  `installTooltips(document, { scope, onChange })` gives the host's own buttons the same tooltips
  (`data-tooltip` and `data-tooltip-keys`, or `title`, or an icon button's `aria-label`).
- Color fields open a picker in the page: the page's color variables and literal colors, a palette,
  a hex field and "More" (the browser's picker). `CanvasHostProvider`: `colorPicker="native"` keeps
  the browser's picker; `systemColorPicker={false}` hides "More" where the native picker does not
  open; `colorPalette` replaces the palette.
- A bare hex typed in a color field ("ff0000") gets its "#".
- A popover opened from inside another (the picker in the bubble's color popover) no longer closes
  the outer one.
- Exports: `installTooltips`, `tooltipContent`, `formatKeys`, `placeTooltip`, `DEFAULT_PALETTE`,
  `pageColors`, `normalizeColor`, `typedColor`.

## 0.1.0-alpha.1

Host options for apps that put their own controls around the canvas. No breaking changes.

- `ArtboardCanvas`:
  - `toolbarHistory: 'toolbar' | 'none'` leaves undo and redo out of the bottom toolbar (draw your
    own with `editor.stepFromBar`; the keys keep working).
  - `renderBubbleActions(selection)` adds host buttons to the selected element's bubble, before ⋯.
  - `onHandleHover(hovering)` fires when the pointer enters or leaves a resize handle.
- `SelectionBubble`: `actions` prop.
- `useCanvasEditor`: `keyHandlers`, extra handlers for keys on the canvas and inside artboards,
  run after undo/redo and before the canvas's own keys.
- `CanvasInsertable.toolbar: false` keeps a kind insertable without a toolbar button.
- Bridge option `maxInsertHtml` (default `DEFAULT_MAX_INSERT_HTML`, 4000 characters).
- The artboard height counts the body's own px `min-height`: a page centered in a
  `min-height: 100vh` body is no longer cut at its content.
- Resize handles have a hit area about three times the mark and fill on hover.
- The comment composer's @mention sits on the first line and the text wraps under it.
- Exports: every icon (`*Icon`, `IconProps`), `MenuSeparator` and `MenuLabel`.

## 0.1.0-alpha.0

First alpha: the core, `canvas4agents/react`, `canvas4agents/agent` and `@canvas4agents/mcp`.
