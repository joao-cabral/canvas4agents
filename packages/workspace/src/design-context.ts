import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { BRIEF_FILES, type DesignContext, summarizeBrief } from 'canvas4agents/agent'

/** Largest brief read, in bytes; the rest is ignored. */
const READ_LIMIT = 512 * 1024

/** DESIGN.md and PRODUCT.md at `directory`, summarized; either may be missing. */
export async function findDesignContext(
  directory: string,
  read: (file: string) => Promise<string | undefined> = readText,
): Promise<DesignContext> {
  const [design, product] = await Promise.all(
    BRIEF_FILES.map(async (name) => {
      const file = path.join(directory, name)
      const text = await read(file)
      return text === undefined ? undefined : summarizeBrief(file, text)
    }),
  )
  return { ...(design ? { design } : {}), ...(product ? { product } : {}) }
}

async function readText(file: string): Promise<string | undefined> {
  try {
    const text = await readFile(file, 'utf8')
    return text.length > READ_LIMIT ? text.slice(0, READ_LIMIT) : text
  } catch {
    return undefined
  }
}
