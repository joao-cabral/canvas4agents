/**
 * The Insert panel and a wireframe library for `canvas4agents/react`: 45 small components people
 * draft pages with (structure, text, form, content, page blocks, shapes), the project's own
 * components as insertables, and a panel with search and sections. A separate entry, so apps that
 * do not use it do not load it.
 */
export {
  ComponentsIcon,
  InsertButton,
  InsertPanel,
  type InsertPanelProps,
  type InsertPanelState,
  useInsertPanel,
} from './insert-panel.js'
export {
  KIND_ATTRIBUTE,
  LIBRARY,
  LIBRARY_GROUPS,
  type LibraryGroup,
  type LibraryItem,
  searchLibrary,
  TOOLBAR_KINDS,
} from './library.js'
export {
  LIBRARY_INSERTABLES,
  PROJECT_GROUP,
  type ProjectInsertableOptions,
  projectInsertables,
  searchInsertables,
} from './library-insertables.js'
