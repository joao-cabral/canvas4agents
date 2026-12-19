// @vitest-environment node
/// <reference types="node" />
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { findDesignContext } from './design-context.js'
import { Project } from './project.js'
import { toolProject } from './tool-project.js'

// The brief lives at the project root, next to the code, not in the canvas folder: the tools must
// find it there, and say nothing of a PRODUCT.md that does not exist.

let dir: string | undefined
afterEach(async () => {
  if (dir) await rm(dir, { recursive: true, force: true })
})

describe('findDesignContext', () => {
  it('reads DESIGN.md and PRODUCT.md at the project folder, either may be missing', async () => {
    dir = await mkdtemp(path.join(tmpdir(), 'c4a-brief-'))
    await writeFile(path.join(dir, 'DESIGN.md'), '# Shop\n\n## Colors\nTeal.\n')
    const context = await findDesignContext(dir)
    expect(context.design?.path).toBe(path.join(dir, 'DESIGN.md'))
    expect(context.design?.sections).toEqual(['Colors'])
    expect(context.product).toBeUndefined()

    const project = toolProject(new Project(dir))
    expect((await project.designContext?.())?.design?.summary).toContain('Teal.')
    expect(toolProject(new Project(dir), { designContext: false }).designContext).toBeUndefined()
  })
})
