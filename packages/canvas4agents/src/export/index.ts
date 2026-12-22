// `canvas4agents/export`: artboards as PNG, SVG, PDF, HTML, GIF, WebP and MP4 files, and the
// writers behind them (PNG, PDF, GIF, WebP, MP4, ZIP), with no dependency. The writers, the CSS rewriting and the element document
// run anywhere (Node, browsers, Workers); `exportArtboard(s)`, `captureExportSnapshot`,
// `rasterize` and `printHtml` need a browser.
export {
  type AnimatedFormat,
  type AnimationImage,
  type AnimationOptions,
  animationSpan,
  exportAnimatedSvg,
  exportAnimation,
} from './animation.js'
export { componentCode } from './component.js'
export {
  dropUnusedFontFaces,
  type ExportViewport,
  mediaMatches,
  pinViewportUnits,
  resolveMedia,
} from './css.js'
export { deflate, inflate } from './deflate.js'
export {
  type ExportedFile,
  type ExportOptions,
  type ExportTarget,
  exportArtboard,
  exportArtboards,
  exportedFileName,
} from './export.js'
export {
  ANIMATED_FORMATS,
  type AnimatedExportFormat,
  DEFAULT_EXPORT_FOLDER,
  EXPORT_EXTENSIONS,
  EXPORT_FORMATS,
  EXPORT_MIME,
  type ExportDestination,
  type ExportFormat,
  exportBaseName,
  exportDestination,
  exportEnding,
  exportFileName,
  exportFolder,
  extensionOf,
  isAnimatedFormat,
  isOutsidePath,
  joinOutside,
  numberedName,
  uniqueNames,
} from './files.js'
export {
  ArtboardFrameError,
  captureExportSnapshot,
  type ExportFrameOptions,
  withArtboardFrame,
} from './frame.js'
export { GifWriter, gifPalette } from './gif.js'
export { elementDocument } from './html.js'
export { createMp4, type Mp4Video } from './mp4.js'
export {
  createPdf,
  PDF_MAX_PAGE_PX,
  type PdfImage,
  type PdfOptions,
  PT_PER_PX,
  pageHeights,
} from './pdf.js'
export { decodePng, encodePng, type PixelBands, type PngInfo, readPng } from './png.js'
export { type PrintOptions, printHtml } from './print.js'
export { MAX_RASTER_WIDTH, type RasterImage, type RasterOptions, rasterize } from './raster.js'
export {
  type ExportFetch,
  type ExportRect,
  type ExportSnapshot,
  fetchResource,
  type InlinedExport,
  type InlineOptions,
  inlineSnapshot,
} from './svg.js'
export { createAnimatedWebp, type WebpFrame } from './webp.js'
export { crc32, createZip, type ZipEntry } from './zip.js'
