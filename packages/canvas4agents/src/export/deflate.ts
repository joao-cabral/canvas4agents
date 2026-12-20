// zlib streams (RFC 1950) with the platform's CompressionStream: browsers and Node 18+ have it,
// so the PNG, PDF and ZIP writers need no dependency. PNG's IDAT and PDF's FlateDecode both take
// this format as it comes out.

type Format = 'deflate' | 'deflate-raw' | 'gzip'

/** Reads a stream of byte chunks into one array. */
async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const reader = stream.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    chunks.push(value)
    length += value.length
  }
  return concatBytes(chunks, length)
}

export function concatBytes(chunks: readonly Uint8Array[], length?: number): Uint8Array {
  const out = new Uint8Array(length ?? chunks.reduce((sum, chunk) => sum + chunk.length, 0))
  let at = 0
  for (const chunk of chunks) {
    out.set(chunk, at)
    at += chunk.length
  }
  return out
}

function streams(): {
  compress: (format: Format) => TransformStream
  decompress: (format: Format) => TransformStream
} {
  const scope = globalThis as unknown as {
    CompressionStream?: new (format: Format) => TransformStream
    DecompressionStream?: new (format: Format) => TransformStream
  }
  if (!scope.CompressionStream || !scope.DecompressionStream) {
    throw new Error('This runtime has no CompressionStream (Node 18+ and current browsers do).')
  }
  const { CompressionStream, DecompressionStream } = scope
  return {
    compress: (format) => new CompressionStream(format),
    decompress: (format) => new DecompressionStream(format),
  }
}

function source(data: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(data)
      controller.close()
    },
  })
}

/** zlib-wrapped deflate of `data`. */
export function deflate(data: Uint8Array): Promise<Uint8Array> {
  return collect(source(data).pipeThrough(streams().compress('deflate')))
}

/** Inverse of {@link deflate}. */
export function inflate(data: Uint8Array): Promise<Uint8Array> {
  return collect(source(data).pipeThrough(streams().decompress('deflate')))
}

/**
 * A deflate stream fed piece by piece (rows of a tall image), so the raw pixels never sit in
 * memory at once: `write` each chunk, then `end` gives the compressed bytes.
 */
export function deflateStream(): {
  write: (chunk: Uint8Array) => Promise<void>
  end: () => Promise<Uint8Array>
} {
  const transform = streams().compress('deflate')
  const writer = (transform.writable as WritableStream<Uint8Array>).getWriter()
  const output = collect(transform.readable as ReadableStream<Uint8Array>)
  return {
    write: (chunk) => writer.write(chunk),
    end: async () => {
      await writer.close()
      return output
    },
  }
}
