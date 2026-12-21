// `canvas4agents/export`: artboards as PNG, SVG, PDF and HTML files, and the writers behind them
// (PNG, PDF, ZIP), with no dependency. The writers, the CSS rewriting and the element document
// run anywhere (Node, browsers, Workers); `exportArtboard(s)`, `captureExportSnapshot`,
// `rasterize` and `printHtml` need a browser.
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
  DEFAULT_EXPORT_FOLDER,
  EXPORT_EXTENSIONS,
  EXPORT_FORMATS,
  EXPORT_MIME,
  type ExportDestination,
  type ExportFormat,
  exportBaseName,
  exportDestination,
  exportFileName,
  exportFolder,
  extensionOf,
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
export { elementDocument } from './html.js'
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
export { crc32, createZip, type ZipEntry } from './zip.js'
