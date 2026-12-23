// The online demo's project: Orbit, a fictional analytics product, with its marketing site, its
// app, its design system and a pair of hero proposals.
import { APP_PINS, LANDING_PINS, pinComments } from './comments.js'
import { APP_ARTBOARDS } from './files/app.js'
import { COMPONENT_ARTBOARDS } from './files/components-file.js'
import { EXPLORATION_ARTBOARDS } from './files/explorations.js'
import { LANDING_ARTBOARDS } from './files/landing.js'
import { RESPONSIVE_ARTBOARDS } from './files/responsive.js'

/** The files of the project, in the order of the Studio's file switcher (the first opens first). */
export const ORBIT_FILES = [
  { name: 'Landing', artboards: LANDING_ARTBOARDS, pins: LANDING_PINS },
  { name: 'App', artboards: APP_ARTBOARDS, pins: APP_PINS },
  // The Studio reads the project's components from the file named exactly "Components".
  { name: 'Components', artboards: COMPONENT_ARTBOARDS, pins: [] },
  { name: 'Explorations', artboards: EXPLORATION_ARTBOARDS, pins: [] },
  { name: 'Responsive', artboards: RESPONSIVE_ARTBOARDS, pins: [] },
]

/** The project as `memoryStudioApi` takes it. */
export const ORBIT_PROJECT = {
  name: 'Orbit',
  files: ORBIT_FILES.map(({ name, artboards, pins }) => ({
    name,
    artboards,
    comments: pinComments(pins, artboards),
  })),
}
