# @canvas4agents/workspace

A project's canvas files on disk (Node), for [canvas4agents](https://github.com/joao-cabral/canvas4agents):
artboards, comments, an undoable "Keep this" and an index for pickers.

**[canvas4agents.dev](https://canvas4agents.dev)** · [GitHub](https://github.com/joao-cabral/canvas4agents) ·
[Changelog](https://github.com/joao-cabral/canvas4agents/blob/main/CHANGELOG.md)

**Status: alpha.** APIs may change before 1.0.

This is the storage under [`@canvas4agents/mcp`](https://www.npmjs.com/package/@canvas4agents/mcp)
and [`@canvas4agents/studio`](https://www.npmjs.com/package/@canvas4agents/studio). Use it to read
or write a project's canvas from your own code. A project is a `CollectionStore` and each canvas
file a `DocumentStore`, so the agent contract of `canvas4agents/agent` works on them directly.

```sh
npm install @canvas4agents/workspace canvas4agents
```

```ts
import { apply, read } from 'canvas4agents/agent'
import { openProject } from '@canvas4agents/workspace'

const project = await openProject(process.cwd())
const file = await project.createFile('Landing')
await file.create([{ name: 'Home', html: '<h1>Hi</h1>' }])

const store = await project.collection('landing')
const doc = await read(store!, 'home')
if (doc.ok)
  await apply(store!, 'home', [{ op: 'setText', selector: 'h1', content: 'Hello' }], {
    baseVersion: doc.version,
  })
```

## Layout

`project.root` is the canvas folder. It is the first of these:

1. `folder`, relative to the project, when given: `openProject(dir, { folder })`.
2. The project's `.canvas4agents/`, when it holds a canvas (exports and settings alone are none),
   or one of the `earlier` folders: `new Workspace({ earlier: ['.my-host/designs'] })`, for a host
   that kept its canvases elsewhere.
3. The same folders of the main Git worktree, from a linked one.
4. `~/.canvas4agents/projects/<name>-<hash>/`, out of the project and of Git (`CANVAS4AGENTS_HOME`
   changes `~/.canvas4agents`): one per clone and folder in it, whatever worktree opens it.
   `project.json` there has the project's path.

It is worked out again on every sync and change, so `root` may change while a project is open; keys
do not. `project.place` says where the canvas is and where `project.move('project' | 'computer')`
would put it. A move copies and checks everything before the old folder goes, resumes after a crash,
and rejects with a `CanvasMoveError` when there is a canvas there already.

Every change holds a lock (`withLock`, a file in `~/.canvas4agents/locks/`), so several processes can
work on one canvas.

Inside the canvas folder:

```
files.json            names and order of the files, the one the editor shows
files/<slug>/         one canvas file: <id>.html, canvas.json (names, groups, widths, rows, captions), comments.json
.trash/               what "Keep this" removed, for Undo (the latest 20)
```

Comments of review links are kept outside the project, readable by this person only, in
`~/.canvas4agents/review-comments/` (`CANVAS4AGENTS_HOME` changes the folder); `comments()` gives
both, and `updateComments` saves each in its place.

A canvas folder that holds one canvas directly (artboards next to `files.json`'s place) is moved
into the file "Main" on the first read, by renames only; a run cut short resumes.

## API

- `openProject(directory, { folder, earlier })`, `Project` (`files()`, `file(ref)`, `createFile`,
  `renameFile`, `deleteFile`, `setOpen`, `place`, `move`, `defaultSlug`, `recent`, and `collections()`,
  `collection(ref)`, `create()` as a `CollectionStore`), `Workspace` (one project per folder).
- `CanvasFile`: `list`, `read`, `create(inputs, group, now, { after })`, `write` (compare-and-set),
  `rename`, `setCaption`, `syncScreen`, `remove`, `keep(id, { replaceCurrent })` and `restore(trash)`, `comments`, `saveComments`, `liveComments`,
  `store()` (a `DocumentStore`).
- `Trash`, `projectIndex(project, { shown, busy, components, limits })`, `indexChanges(message)`.
- `toolProject(project, { liveCollection })`: the project for `createCanvasTools`.
- `serveActivity(hub, project, request, response, { drafts })`: what the agent does, as server-sent
  events for `useActivityStream` (the status and drafts at once, the events a reconnecting page
  missed, then every new message).

See the [changelog](https://github.com/joao-cabral/canvas4agents/blob/main/CHANGELOG.md).

## License

MIT
