/**
 * THE ARTBOARD BRIDGE: the script that runs INSIDE each artboard iframe.
 *
 * The artboard opens in an `srcdoc` iframe with `sandbox="allow-scripts"` and WITHOUT
 * `allow-same-origin`: its origin is opaque and the host cannot reach its DOM. Hover, selection,
 * text editing and the editor's commands therefore run INSIDE the artboard, in this script, which
 * goes into the `<head>` right after the CSP `<meta>` and talks to the host only through
 * `postMessage`. Protocol and types: `protocol.ts`. The host treats everything that comes from
 * here as untrusted, because the artboard's HTML may also run scripts and post anything.
 *
 * What the bridge puts in the document and must NEVER come back in the saved HTML: its own
 * `<script data-<prefix>-bridge>`, the CSP `<meta>`, the base head/CSS from the config
 * (`data-<prefix>-base`), `data-<prefix>-node` (the ephemeral id of each element, rebuilt on every
 * load), and the `contenteditable` + `data-<prefix>-editing` of the text being edited.
 * `serialize()` clones the document and strips all of them; the `vh` units pinned on load (below)
 * only change the CSSOM, which the `<style>` text does not reflect. The same goes for the image
 * `loading`/`decoding` the bridge adds (below), recorded in `data-<prefix>-lazy`.
 *
 * ## Images and icons on the canvas
 *
 * Every `<img>` without an author `loading`/`decoding` gets `loading="lazy"` and
 * `decoding="async"`, and `data-<prefix>-lazy` lists what the bridge added, so `serialize()` (and
 * the snapshots) remove exactly that. Marking happens while the parser builds the `<body>` (a
 * MutationObserver started here in the `<head>`), before the image requests its file, and again
 * after every command (insert, replace, duplicate). `lazy` measures the distance to the visible
 * area of the HOST window, even with the iframe on an opaque origin (the browser intersects
 * through the top page): in scroll mode and on a tall artboard only images near the screen load.
 * An image without `width`/`height` changes height when it loads; the ResizeObserver and the
 * capturing `load` listener measure again. CSS `background-image` is left alone: the browser
 * already only fetches backgrounds of rendered elements, and deferring by position would mean
 * rewriting the author's CSS.
 *
 * An icon sheet (`iconSheet` in the config) only loads when the page has icons: a big icon font
 * sheet can cost ~10 MB of memory per document. An icon that arrives later (insert, a class change)
 * loads the sheet where the base would have put it (`ensureIconSheet`).
 *
 * ## Base head and CSS
 *
 * `baseHead`/`baseCss` from the config go right after the bridge, before any author `<style>`,
 * which keeps winning. Use them to render the draft with the same CSS your published page will
 * have (a reset, a runtime stylesheet, fonts).
 *
 * ## Artboard height
 *
 * Without a fixed height the artboard measures its own content (bottom of the `<body>`'s last
 * child) and the host resizes the iframe. A section with `min-height: 100vh` would grow with the
 * iframe on every measure, forever: on load the bridge replaces `vh` with px computed from the
 * artboard's screen height (`viewportHeight`), only in the rules of the page's style sheets.
 * `vh` in an inline `style=""` stays relative.
 *
 * ## Prototype mode
 *
 * Navigation only: an `#anchor` link scrolls to its target (in an `srcdoc` an `href="#x"` resolves
 * against the host URL and the iframe would navigate to it), other links go nowhere, and Escape
 * goes back to the host.
 *
 * ## Mobile styles
 *
 * `style=""` applies to every screen; what the editor changes while the artboard is in mobile
 * goes to `@media (max-width: 767px)` in a `<style id="<prefix>-mobile-styles">` at the end of the
 * `<head>`, one rule per element tied to a class of its own (`<prefix>r-xxxxxx`, which stays in
 * the HTML). The declarations carry `!important` because they must beat the desktop `style=""`.
 * That `<style>` is page content (it comes back in the saved HTML); the bridge always rewrites its
 * text from the model read from the CSSOM, with the original `vh` restored.
 *
 * ## Dragging elements
 *
 * Holding an element and moving more than 5 px starts a drag (the selected element if the press
 * falls inside it; otherwise the target itself). The bridge computes where it would land
 * (before/after a sibling, or inside an empty block or the free space of one) and only sends the
 * indicator (`drag`); drawing is the host's job, outside the document. On release it does NOT
 * move anything: it sends `drop` and the host answers with the `move` command, so the stored HTML
 * keeps coming only from answers to host commands.
 *
 * Dragging always stays in the flow (`dropAt`); nothing becomes `position: absolute`. Free
 * position only with Alt/⌥ held when the drag starts (or from a handle with `free`): a `relative`
 * offset with guides (`freeDragTo`), and on release `freeDrop` → the host's `applyStyle`. A handle
 * outside the iframe drags through the `dragStart`/`dragMove`/`dragEnd` commands, because the
 * pointer is outside the iframe.
 *
 * ## Clicks
 *
 * A click picks the clickable (`a`, `button`, `[data-<prefix>-cta]`, `label`, `img`) before its
 * inner text, and an inline run picks the whole text (`pickTarget`); a double click opens the text.
 *
 * ## Comment mode
 *
 * With the `comment` tool, hover highlights what a click would pick (the same `pickTarget`), the
 * cursor becomes a speech bubble (a `<style data-<prefix>-bridge>`, which `serialize()` strips),
 * and a click answers with the `comment` event instead of selecting. No dragging or text editing
 * in this mode.
 *
 * ## Insert mode
 *
 * With the `insert` tool the pointer shows where a new element would go, with the SAME
 * computation and indicator as an in-flow drag (`dropAt`); sections use `sectionPointAt` (between
 * sections, in their container). A click (or dropping a dragged icon) sends `insertAt` and the
 * host answers with the `insert` command at that point: stored HTML still only comes from answers
 * to host commands.
 *
 * ## Locking
 *
 * `data-<prefix>-locked` stays in the draft HTML. Selecting the element is still possible (that
 * is how it gets unlocked), but a click does not enter its children, and the bridge refuses to
 * drag, edit text, change style, move, duplicate, replace or remove the element or anything inside
 * it. Only the lock attribute itself may change.
 *
 * ## Atomic block previews and overlays
 *
 * Some blocks do not run on the canvas (third-party widgets, embeds, players: the CSP has no
 * `frame-src` and widget scripts usually only run on the published page). The `previews` command
 * sends, per `kind`, a label and the state of each block (`ArtboardPreviewSpec`); the bridge marks
 * each atomic root with `data-<prefix>-preview` and a `data-<prefix>-bridge` sheet draws a box the
 * size of the block (`::after` on the root; for an `<iframe>` root, a static `srcdoc` that the CSP
 * does not block and that runs no script). The iframe gets no pointer events, and a click over it
 * picks the block (`pointTarget`).
 *
 * A drawn preview (`html`/`emptyHtml`/`variants`) goes into a shadow root inside the block: the
 * host renders the markup (for example a sample form per configured value) and the bridge mounts
 * it. Embedding the real third-party iframe would inherit the sandbox without
 * `allow-same-origin` (opaque origin, no cookies or storage) and loosening that would hand the
 * page's scripts the host's origin.
 *
 * `overlay` (`kinds`): a block the published page hides until it opens (a popup). Picking
 * something inside it (canvas, layers, the `overlay` command) opens it on the canvas with
 * `data-<prefix>-preview-open`; picking outside, Escape or `overlay` with `open: false` close it.
 *
 * Every `data-<prefix>-preview*` attribute (and the `srcdoc` the bridge set) is stripped by
 * `serialize()` and left out of element descriptors: none of it reaches the saved HTML.
 *
 * ## Structural block outlines
 *
 * Empty sections, columns and (flex/grid) containers have no height or background: on the canvas
 * you could not see them, click them or drop anything inside. With the `guides` command the
 * bridge marks each one with `data-<prefix>-guide` (and the empty ones with
 * `data-<prefix>-guide-empty`, the label) and a sheet of its own, left out of thumbnails, draws a
 * thin dashed outline. To keep a full page clean, the outline always shows on empty blocks (with a
 * label in the middle, and a minimum height on sections and marked columns) and on marked columns
 * (the divider shows whether there are 2 or 3); an empty block that already shows (a divider, a
 * dot, a spacer) is skipped, and the label is not drawn where the author uses `::after`. Sections
 * and containers with content only show on hover, and all of them show during insert and drag,
 * when the target matters. Canvas mode only: prototype mode and the published page have none of
 * it, and `serialize()` strips the marks.
 *
 * ## Previews of a value
 *
 * `applyStyle`/`setRootVariable` with `preview` change the DOM and answer without HTML: dragging
 * a value (scrub, color, opacity) does not become an undo step per frame. The host sends the same
 * change without `preview` on release, and that becomes ONE step.
 */
export const BRIDGE_SOURCE = String.raw`(function () {
  'use strict';
  var CONFIG = __CONFIG__;
  // An opaque host (origin "null") cannot be a postMessage target: post to the parent with "*".
  var TARGET = CONFIG.origin && CONFIG.origin !== 'null' ? CONFIG.origin : '*';
  var P = 'data-' + CONFIG.prefix;
  var NODE = P + '-node';
  var EDITING = P + '-editing';
  var LOCKED = P + '-locked';
  var BRIDGE = P + '-bridge';
  var BASE = P + '-base';
  var CTA = '[' + P + '-cta]';
  var cursorStyle = null;
  /** Insert mode: 'section' (between sections) or 'element' (any flow container). */
  var insertKind = 'element';
  var insertPoint = null;
  var parentWindow = window.parent;
  var canvasMode = CONFIG.mode === 'canvas';
  var nextNode = 1;
  var selected = null;
  var hovered = null;
  var editing = null;
  var tool = 'select';
  var lastHeight = -1;
  var measureQueued = false;
  var pinnedValues = typeof WeakMap === 'function' ? new WeakMap() : null;
  var dragging = null;
  var suppressClick = false;
  /**
   * Keys typed right after the click that will open a text (insert, double click) or the host's
   * comment composer, before the host answers: 'edit' keeps them and types them into the text when
   * the edit opens; 'comment' forwards each key ('typed') for the host to put in its composer.
   */
  var earlyTyping = null;
  var EARLY_TYPING_MS = 2000;

  /** A CSS selector the browser accepts, or null. */
  function validSelector(selector) {
    if (typeof selector !== 'string' || !selector.trim()) return null;
    try { document.createDocumentFragment().querySelector(selector); return selector; }
    catch (error) { return null; }
  }

  function matchesSelector(element, selector) {
    return Boolean(selector && element && element.matches && element.matches(selector));
  }

  /** Attributes the bridge adds to images (see "Images and icons on the canvas"). */
  var LAZY = P + '-lazy';
  var LAZY_VALUES = { loading: 'lazy', decoding: 'async' };
  /** A name from the document (an author attribute) must not match an inherited key ("constructor"). */
  function isLazyName(name) {
    return Object.prototype.hasOwnProperty.call(LAZY_VALUES, name);
  }

  function lighten(image) {
    if (image.hasAttribute(LAZY)) return;
    var added = [];
    for (var name in LAZY_VALUES) {
      if (!image.hasAttribute(name)) { image.setAttribute(name, LAZY_VALUES[name]); added.push(name); }
    }
    if (added.length) image.setAttribute(LAZY, added.join(' '));
  }

  function lightenImages(root) {
    if (!root || !root.querySelectorAll) return;
    if (root.tagName === 'IMG') lighten(root);
    var images = root.querySelectorAll('img');
    for (var i = 0; i < images.length; i++) lighten(images[i]);
  }

  /** The host (or the author) set the attribute: it stops being the bridge's and is saved. */
  function releaseLazy(element, name) {
    var added = element.getAttribute(LAZY);
    if (!added || !isLazyName(name)) return;
    var rest = added.split(' ').filter((item) => item !== name);
    if (rest.length) element.setAttribute(LAZY, rest.join(' '));
    else element.removeAttribute(LAZY);
  }

  /** Removes from a copy what the bridge added to images (the root and its descendants). */
  function stripLazy(root) {
    var marked = root.querySelectorAll('[' + LAZY + ']');
    for (var i = -1; i < marked.length; i++) {
      var element = i < 0 ? root : marked[i];
      var added = element.getAttribute(LAZY);
      if (added === null) continue;
      added.split(' ').forEach((name) => { if (isLazyName(name)) element.removeAttribute(name); });
      element.removeAttribute(LAZY);
    }
  }

  // Marks images as the parser creates them, before each one requests its file; 'start' stops it.
  var imageWatch = null;
  if (typeof MutationObserver === 'function' && document.documentElement) {
    imageWatch = new MutationObserver((records) => {
      for (var r = 0; r < records.length; r++) {
        var nodes = records[r].addedNodes;
        for (var n = 0; n < nodes.length; n++) if (nodes[n].nodeType === 1) lightenImages(nodes[n]);
      }
    });
    imageWatch.observe(document.documentElement, { childList: true, subtree: true });
  }

  /** Icon sheet loaded on demand (see "Images and icons on the canvas"). */
  var ICONS = CONFIG.iconSheet && typeof CONFIG.iconSheet.href === 'string' ? CONFIG.iconSheet : null;
  var ICON_SELECTOR = ICONS ? validSelector(ICONS.selector) : null;
  function ensureIconSheet() {
    if (!ICONS || ICONS.loaded || !ICON_SELECTOR || !document.head || !document.body) return;
    if (!document.body.querySelector(ICON_SELECTOR)) return;
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = ICONS.href;
    link.setAttribute(BASE, '');
    // Before the base and the author's CSS, as on the published page: author rules keep winning.
    var before = document.head.querySelector('[' + BASE + ']') ||
      document.head.querySelector('style:not([' + BRIDGE + ']), link[rel~="stylesheet"]:not([' + BRIDGE + '])');
    document.head.insertBefore(link, before);
    ICONS.loaded = true;
  }

  var STYLE_PROPS = ['display', 'position', 'top', 'right', 'bottom', 'left', 'z-index',
    'width', 'height', 'min-width', 'min-height', 'max-width', 'max-height',
    'margin-top', 'margin-right', 'margin-bottom', 'margin-left',
    'padding-top', 'padding-right', 'padding-bottom', 'padding-left',
    'flex-direction', 'flex-wrap', 'justify-content', 'align-items', 'align-self', 'gap',
    'row-gap', 'column-gap', 'flex-grow', 'flex-shrink', 'flex-basis',
    'grid-template-columns', 'grid-template-rows',
    'color', 'background-color', 'background-image', 'opacity',
    'border-top-left-radius', 'border-top-right-radius', 'border-bottom-right-radius',
    'border-bottom-left-radius', 'border-top-width', 'border-top-style', 'border-top-color',
    'border-right-width', 'border-bottom-width', 'border-left-width',
    'box-shadow', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height',
    'letter-spacing', 'text-align', 'text-transform', 'text-decoration-line', 'object-fit',
    'overflow'];
  var ATTRIBUTES = ['href', 'src', 'alt', 'title', 'type', 'name', 'placeholder', 'role',
    'aria-label', 'target', 'for', 'value'];
  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, LINK: 1, META: 1, NOSCRIPT: 1, TEMPLATE: 1, HEAD: 1 };
  var INLINE_TAGS = { B: 1, I: 1, EM: 1, STRONG: 1, SPAN: 1, A: 1, BR: 1, SMALL: 1, U: 1,
    MARK: 1, CODE: 1, S: 1, SUB: 1, SUP: 1, ABBR: 1, TIME: 1, LABEL: 1 };
  var NO_TEXT_EDIT = { INPUT: 1, TEXTAREA: 1, SELECT: 1, IMG: 1, VIDEO: 1, AUDIO: 1, IFRAME: 1,
    SVG: 1, CANVAS: 1, HTML: 1, BODY: 1 };
  var INHERITED = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height',
    'letter-spacing', 'text-align', 'text-transform'];
  var MOBILE_MEDIA = CONFIG.mobileMedia;
  var MOBILE_STYLE_ID = CONFIG.prefix + '-mobile-styles';
  var MOBILE_CLASS_PREFIX = CONFIG.prefix + 'r-';
  var MOBILE_CLASS = new RegExp('^' + MOBILE_CLASS_PREFIX + '[a-z0-9]{4,12}$');
  var FONT_HREF = /^https:\/\/fonts\.googleapis\.com\/css2\?family=[^"'<>\s\\]{1,300}$/;
  var STRUCTURE = CONFIG.structure || {};
  var SECTION = validSelector(STRUCTURE.section);
  var ROW = validSelector(STRUCTURE.row);
  var COLUMN = validSelector(STRUCTURE.column);
  var REGENERATE = null;
  try {
    REGENERATE = typeof CONFIG.regenerate === 'string' && CONFIG.regenerate ? new RegExp(CONFIG.regenerate) : null;
  } catch (error) { REGENERATE = null; }
  var KINDS = (Array.isArray(CONFIG.kinds) ? CONFIG.kinds : []).filter(function (entry) {
    return entry && typeof entry.kind === 'string' && validSelector(entry.match) !== null;
  }).slice(0, 60);
  var ATOMIC = KINDS.filter(function (entry) { return entry.atomic === true; })
    .map(function (entry) { return entry.match; }).join(', ');
  var PREVIEW = P + '-preview';
  // '-open' goes last: clearPreview keeps it (it belongs to the open popup, not to the preview).
  var PREVIEW_ATTRS = [PREVIEW, PREVIEW + '-kind', PREVIEW + '-static', PREVIEW + '-block',
    PREVIEW + '-srcdoc', PREVIEW + '-empty', PREVIEW + '-image', PREVIEW + '-rich', PREVIEW + '-open'];
  /** Host of a drawn preview (shadow root); its BRIDGE attribute drops it in serialize(). */
  var PREVIEW_HOST = PREVIEW + '-host';
  var PREVIEW_ACTION = PREVIEW + '-action';
  /** Preview background image: only an SVG data URL (no quotes, braces or raw <) or an https cover. */
  var PREVIEW_SVG = /^url\("data:image\/svg\+xml;utf8,[^"{}<>\\]{1,40000}"\)$/;
  var PREVIEW_IMAGE_URL = /^https:\/\/[^"'()\\\s<>{}]{1,500}$/;
  var previewImages = [];
  var previewSpecs = Object.create(null);
  var previewStyle = null;
  var OVERLAY = KINDS.filter((entry) => entry.overlay === true)
    .map((entry) => entry.match).join(', ');
  var THEME = CONFIG.previewTheme || { bg: '#fafafa', fg: '#3f3f46', border: '#a1a1aa', stripe: 'rgba(0,0,0,.04)' };
  var PREVIEW_BOX = 'display:flex;flex-direction:column;align-items:center;justify-content:center;' +
    'text-align:center;padding:12px;font:600 13px/1.5 system-ui,-apple-system,sans-serif;color:' + THEME.fg +
    ';background:repeating-linear-gradient(135deg,' + THEME.stripe + ' 0 10px,transparent 10px 20px),' +
    THEME.bg + ';border:1.5px dashed ' + THEME.border + ';box-sizing:border-box;';
  var ACTION = 'a, button, ' + CTA + ', [role="button"]';
  var CLICKABLE = ACTION + ', label, summary, img';
  /** Distance (page px) at which free position snaps to an edge or center. */
  var SNAP = 5;

  var GUIDE = P + '-guide';
  var GUIDE_ATTRS = [GUIDE, GUIDE + '-empty', GUIDE + '-static'];
  var GUIDE_TAGS = { DIV: 1, SECTION: 1, ARTICLE: 1, ASIDE: 1, MAIN: 1, HEADER: 1, FOOTER: 1, NAV: 1 };
  var GUIDE_COLOR = /^(#[0-9a-fA-F]{3,8}|rgba?\([0-9.,\s%]{1,40}\))$/;
  /** Outlines turned on by the host ({ labels, theme }), or null. */
  var guides = null;
  var guideStyle = null;

  /** An attribute the bridge adds and the saved HTML never carries. */
  function isBridgeAttribute(name) {
    return name === NODE || name === EDITING || name === LAZY || name.indexOf(PREVIEW) === 0 ||
      name.indexOf(GUIDE) === 0;
  }

  /** The first detailAttributes value with content, trimmed ('' if none): one read for three uses. */
  function firstDetailValue(element, spec) {
    var names = Array.isArray(spec.detailAttributes) ? spec.detailAttributes : [];
    for (var i = 0; i < names.length && i < 10; i++) {
      var value = typeof names[i] === 'string' ? element.getAttribute(names[i]) : null;
      if (value && value.trim()) return value.trim();
    }
    return '';
  }

  /** Empty = no detailAttributes with a value and the state does not match. */
  function previewIsEmpty(element, spec) {
    if (firstDetailValue(element, spec)) return false;
    return previewDetail(element, spec) === (typeof spec.empty === 'string' ? spec.empty : '');
  }

  function previewDetail(element, spec) {
    var detail = firstDetailValue(element, spec);
    if (detail) return (typeof spec.detailPrefix === 'string' ? spec.detailPrefix : '') + detail.slice(0, 80);
    if (spec.state && typeof spec.state.name === 'string') {
      var holder = element;
      if (typeof spec.state.selector === 'string') {
        try { holder = element.matches(spec.state.selector) ? element : element.querySelector(spec.state.selector); }
        catch (error) { holder = null; }
      }
      var current = holder ? holder.getAttribute(spec.state.name) : null;
      var ok = Boolean(current);
      if (ok && typeof spec.state.pattern === 'string') {
        try { ok = new RegExp(spec.state.pattern).test(current); } catch (error) { ok = false; }
      }
      if (ok) return typeof spec.configured === 'string' ? spec.configured : '';
    }
    return typeof spec.empty === 'string' ? spec.empty : '';
  }

  /** Raw value for the drawn preview's {{detail}}: the first detailAttributes with content. */
  function previewValue(element, spec) {
    return firstDetailValue(element, spec).slice(0, 120);
  }

  function escapeHtml(value) {
    return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function richHostOf(element) {
    for (var i = 0; i < element.children.length; i++) {
      if (element.children[i].hasAttribute(PREVIEW_HOST)) return element.children[i];
    }
    return null;
  }

  /**
   * Drawn preview in a shadow root (the page's CSS does not get in, nor does it leak out). A host
   * copied without its shadow root (duplicate) is replaced by a new one.
   */
  function setRichPreview(element, html, variant) {
    var host = richHostOf(element);
    if (host && !host.shadowRoot) { host.parentNode.removeChild(host); host = null; }
    if (!host) {
      host = document.createElement('div');
      host.setAttribute(BRIDGE, '');
      host.setAttribute(PREVIEW_HOST, '');
      element.appendChild(host);
      host.attachShadow({ mode: 'open' });
    }
    if (host.__c4aHtml !== html) {
      host.__c4aHtml = html;
      host.shadowRoot.innerHTML = html;
      hoistPreviewFonts(host.shadowRoot);
    }
    host.__c4aVariant = variant === true;
    element.setAttribute(PREVIEW + '-rich', '');
  }

  var KEEP_VARIANT = {};

  /**
   * The block's own preview (spec.variants, rendered by the host for its attribute value). A value
   * the host has not sent yet: KEEP_VARIANT if the block already shows one, else null (drawn).
   */
  function variantOf(element, spec) {
    var variants = spec.variants;
    if (!variants || typeof variants.attribute !== 'string' || !variants.html ||
      typeof variants.html !== 'object') return null;
    var value = element.getAttribute(variants.attribute) || '';
    var html = Object.prototype.hasOwnProperty.call(variants.html, value) ? variants.html[value] : null;
    if (typeof html === 'string' && html && html.length < 400000) return html;
    var host = richHostOf(element);
    return host && host.shadowRoot && host.__c4aVariant ? KEEP_VARIANT : null;
  }

  /**
   * A Google Fonts sheet the preview asks for: @font-face only works when declared in the
   * document, not inside a shadow root. It goes to the <head> marked as the bridge's, which
   * serialize() strips: none of it reaches the saved HTML.
   */
  function hoistPreviewFonts(root) {
    var links = root.querySelectorAll('link[rel="stylesheet"][href]');
    for (var i = 0; i < links.length && i < 5; i++) {
      var href = links[i].getAttribute('href');
      if (!FONT_HREF.test(href)) continue;
      var present = document.querySelectorAll('link[href]');
      var found = false;
      for (var j = 0; j < present.length && !found; j++) found = present[j].getAttribute('href') === href;
      if (found) continue;
      var link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.setAttribute(BRIDGE, '');
      link.setAttribute(PREVIEW + '-font', '');
      (document.head || document.documentElement).appendChild(link);
    }
  }

  /** Removes preview fonts no shadow root asks for anymore (the font changed). */
  function dropUnusedPreviewFonts() {
    var fonts = document.querySelectorAll('link[' + PREVIEW + '-font]');
    if (!fonts.length) return;
    var used = [];
    var hosts = document.querySelectorAll('[' + PREVIEW_HOST + ']');
    for (var h = 0; h < hosts.length; h++) {
      if (!hosts[h].shadowRoot) continue;
      var links = hosts[h].shadowRoot.querySelectorAll('link[href]');
      for (var l = 0; l < links.length; l++) used.push(links[l].getAttribute('href'));
    }
    for (var f = 0; f < fonts.length; f++) {
      if (used.indexOf(fonts[f].getAttribute('href')) < 0) fonts[f].parentNode.removeChild(fonts[f]);
    }
  }

  function clearRichPreview(element) {
    var host = richHostOf(element);
    if (host) host.parentNode.removeChild(host);
    element.removeAttribute(PREVIEW + '-rich');
  }

  /** Action of the drawn-preview button under the click (the event target is the host). */
  function previewActionOf(event) {
    var path = typeof event.composedPath === 'function' ? event.composedPath() : [];
    for (var i = 0; i < path.length && i < 30; i++) {
      var item = path[i];
      if (item && item.getAttribute && item.hasAttribute(PREVIEW_ACTION)) {
        var action = item.getAttribute(PREVIEW_ACTION);
        return /^[a-z-]{1,40}$/.test(action) ? action : null;
      }
      if (item && item.hasAttribute && item.hasAttribute(PREVIEW_HOST)) return null;
    }
    return null;
  }

  function previewDocument(label) {
    var escaped = label.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br>');
    return '<!doctype html><html><body style="margin:0;height:100vh;' + PREVIEW_BOX + '">' + escaped + '</body></html>';
  }

  function previewCss() {
    var css = '[' + PREVIEW + '-static]{position:relative !important;}' +
      '[' + PREVIEW + '-block]{display:block !important;}' +
      '[' + PREVIEW + ']:not(iframe)::after{content:attr(' + PREVIEW + ');position:absolute;inset:0;' +
      'z-index:2147483000;white-space:pre-line;pointer-events:none;border-radius:inherit;' + PREVIEW_BOX + '}' +
      '[' + PREVIEW + '] iframe,iframe[' + PREVIEW + ']{pointer-events:none !important;}' +
      '[' + PREVIEW + '-open][' + PREVIEW + '-open]{display:flex !important;visibility:visible !important;}' +
      // Drawn preview: it sets the block's height; the real children (iframe, fields) are hidden.
      '[' + PREVIEW + '-rich]::after{content:none !important;}' +
      '[' + PREVIEW + '-rich][' + PREVIEW + '-rich]{min-height:0 !important;}' +
      '[' + PREVIEW + '-rich]>:not([' + PREVIEW_HOST + ']){display:none !important;}' +
      '[' + PREVIEW_HOST + ']{display:block !important;width:100%;}';
    Object.keys(previewSpecs).forEach((kind) => {
      if (!/^[a-z0-9-]{1,40}$/.test(kind)) return;
      var height = previewSpecs[kind].minHeight;
      if (typeof height === 'number' && isFinite(height) && height > 0) {
        css += '[' + PREVIEW + '-kind="' + kind + '"]:not(iframe){min-height:' + Math.min(2000, Math.round(height)) + 'px;}';
      }
      var image = previewSpecs[kind].backgroundImage;
      if (typeof image === 'string' && PREVIEW_SVG.test(image)) {
        // With an image, it is the preview (the text turns transparent); empty, the text shows on top.
        var at = '[' + PREVIEW + '-kind="' + kind + '"]:not(iframe)::after';
        css += at + '{background:' + image + ' center/cover no-repeat,#b8b0a4 !important;' +
          'border:0 !important;color:transparent !important;}' +
          // Empty: caption at the bottom over a dark band, without covering the drawing.
          '[' + PREVIEW + '-kind="' + kind + '"][' + PREVIEW + '-empty]:not(iframe)::after{' +
          'background:linear-gradient(transparent 55%,rgba(17,17,17,.82)),' + image +
          ' center/cover no-repeat,#5c5650 !important;color:#fff !important;' +
          'justify-content:flex-end !important;padding-bottom:20px !important;}';
      }
    });
    for (var p = 0; p < previewImages.length; p++) {
      css += '[' + PREVIEW + '-image="' + p + '"]:not(iframe)::after{background:url("' +
        previewImages[p] + '") center/cover no-repeat,#111 !important;}';
    }
    return css;
  }

  function clearPreview(element) {
    if (element.hasAttribute(PREVIEW + '-srcdoc')) element.removeAttribute('srcdoc');
    clearRichPreview(element);
    for (var i = 0; i < PREVIEW_ATTRS.length - 1; i++) element.removeAttribute(PREVIEW_ATTRS[i]);
  }

  /** Marks each atomic root with the preview of its kind (see "Atomic block previews"). */
  function decorate() {
    if (!document.body) return;
    if (!previewStyle || !previewStyle.parentNode) {
      previewStyle = document.createElement('style');
      previewStyle.setAttribute(BRIDGE, '');
      (document.head || document.documentElement).appendChild(previewStyle);
    }
    var seen = [];
    previewImages = [];
    for (var i = 0; i < KINDS.length; i++) {
      var spec = previewSpecs[KINDS[i].kind];
      if (!spec || KINDS[i].atomic !== true) continue;
      var found = document.body.querySelectorAll(KINDS[i].match);
      for (var j = 0; j < found.length && seen.length < 200; j++) {
        var element = found[j];
        if (atomicOf(element) !== element || seen.indexOf(element) >= 0) continue;
        seen.push(element);
        var detail = previewDetail(element, spec);
        var label = (spec.title + (detail ? '\n' + detail : '')).slice(0, 200);
        if (element.getAttribute(PREVIEW) !== label) element.setAttribute(PREVIEW, label);
        element.setAttribute(PREVIEW + '-kind', KINDS[i].kind.slice(0, 40));
        var empty = previewIsEmpty(element, spec);
        if (empty) element.setAttribute(PREVIEW + '-empty', '');
        else element.removeAttribute(PREVIEW + '-empty');
        var rich = empty ? spec.emptyHtml : spec.html;
        var canShadow = element.tagName !== 'IFRAME' && typeof element.attachShadow === 'function';
        var variant = canShadow ? variantOf(element, spec) : null;
        if (variant === KEEP_VARIANT) {
          // Keeps the preview already drawn until the host sends the one for the new value.
        } else if (typeof variant === 'string') {
          setRichPreview(element, variant, true);
        } else if (typeof rich === 'string' && rich && rich.length < 60000 && canShadow) {
          setRichPreview(element, rich.split('{{detail}}').join(escapeHtml(previewValue(element, spec))));
        } else clearRichPreview(element);
        var image = typeof spec.imageAttribute === 'string' ? element.getAttribute(spec.imageAttribute) : null;
        if (image && PREVIEW_IMAGE_URL.test(image.trim()) && previewImages.length < 50) {
          element.setAttribute(PREVIEW + '-image', String(previewImages.length));
          previewImages.push(image.trim());
        } else element.removeAttribute(PREVIEW + '-image');
        if (element.tagName === 'IFRAME') {
          // An author srcdoc stays: the preview only replaces an iframe that would fetch a URL.
          if (!element.hasAttribute('srcdoc') || element.hasAttribute(PREVIEW + '-srcdoc')) {
            var html = previewDocument(label);
            if (element.getAttribute('srcdoc') !== html) element.setAttribute('srcdoc', html);
            element.setAttribute(PREVIEW + '-srcdoc', '');
          }
        } else if (!element.hasAttribute(PREVIEW + '-static')) {
          var computed = window.getComputedStyle(element);
          if (computed.position === 'static') element.setAttribute(PREVIEW + '-static', '');
          if (computed.display === 'inline') element.setAttribute(PREVIEW + '-block', '');
        }
      }
    }
    var stale = document.body.querySelectorAll('[' + PREVIEW + ']');
    for (var k = 0; k < stale.length; k++) {
      if (seen.indexOf(stale[k]) < 0) clearPreview(stale[k]);
    }
    dropUnusedPreviewFonts();
    var css = previewCss();
    if (previewStyle.textContent !== css) previewStyle.textContent = css;
    decorateGuides();
  }

  /** The 'guides' command's outlines, validated: labels are text and colors only hex or rgb(a). */
  function readGuides(value) {
    if (!value || typeof value !== 'object' || !value.labels || !value.theme) return null;
    var labels = {};
    var names = ['section', 'column', 'box'];
    for (var i = 0; i < names.length; i++) {
      var label = value.labels[names[i]];
      if (typeof label !== 'string' || !label.trim()) return null;
      labels[names[i]] = label.slice(0, 80);
    }
    var theme = {};
    var keys = ['line', 'soft', 'fg', 'bg'];
    for (var j = 0; j < keys.length; j++) {
      var color = value.theme[keys[j]];
      if (typeof color !== 'string' || !GUIDE_COLOR.test(color)) return null;
      theme[keys[j]] = color;
    }
    return { labels: labels, theme: theme };
  }

  /** No text and no child that shows (only what the bridge added, or script/style). */
  function isHollow(element) {
    if ((element.textContent || '').trim()) return false;
    for (var i = 0; i < element.children.length; i++) {
      var child = element.children[i];
      if (!SKIP_TAGS[child.tagName] && !child.hasAttribute(BRIDGE)) return false;
    }
    return true;
  }

  /**
   * An empty block that already shows on its own (computed height, background or border): a
   * divider, a dot, a spacer, a decorative circle. Not a column or container to outline.
   */
  function isDrawn(element, computed) {
    if (element.getBoundingClientRect().height >= 1) return true;
    if (computed.backgroundImage && computed.backgroundImage !== 'none') return true;
    if (!/^(transparent|rgba\(0, 0, 0, 0\))$/.test(computed.backgroundColor)) return true;
    return parseFloat(computed.borderTopWidth) > 0 || parseFloat(computed.borderRightWidth) > 0 ||
      parseFloat(computed.borderBottomWidth) > 0 || parseFloat(computed.borderLeftWidth) > 0;
  }

  /**
   * Kind of structural block for the outline ('' = none); see "Structural block outlines". An
   * empty column is a marked column (structure.column) or an empty div that does not show inside
   * a row. The height test does not apply to marked columns and sections because the outline's
   * own 'min-height' gives them height, and on the next pass the block would stop being
   * empty-without-height (the outline would flicker).
   */
  function guideKindOf(element, empty, computed) {
    if (!GUIDE_TAGS[element.tagName] || element.hasAttribute(BRIDGE) || atomicOf(element)) return '';
    // A row is as big as its columns: its outline would only double theirs.
    if (matchesSelector(element, ROW) && !empty) return '';
    if (matchesSelector(element, SECTION)) return 'section';
    if (matchesSelector(element, COLUMN)) return 'column';
    if (empty && isDrawn(element, computed)) return '';
    var parent = element.parentElement;
    if (empty && parent && parent !== document.body && rowAxis(parent)) return 'column';
    return /flex|grid/.test(computed.display) ? 'box' : '';
  }

  /**
   * The author already uses the block's '::after': the label (also an '::after') would erase it.
   * With the label on, the computed '::after' is the bridge's, so what was read before counts.
   */
  function hasAuthorAfter(element) {
    if (element.getAttribute(GUIDE + '-empty')) return element.__c4aAuthorAfter === true;
    var content = window.getComputedStyle(element, '::after').content;
    element.__c4aAuthorAfter = content !== 'none' && content !== 'normal';
    return element.__c4aAuthorAfter;
  }

  /**
   * Scan ceiling: a real page has a few hundred blocks. Above 3000 (in document order) the rest get
   * no outline, and marks they had are removed by the cleanup loop: the scan runs on every
   * 'decorate' and must not freeze a huge page.
   */
  var GUIDE_SCAN_MAX = 3000;
  var guidePass = 0;
  function decorateGuides() {
    if (!document.body) return;
    var pass = ++guidePass;
    if (guides && canvasMode) {
      // Two phases: read everything (computed style, height), then write the attributes. Reading
      // after writing would force the browser to recompute style for every block.
      var found = document.body.querySelectorAll('div, section, article, aside, main, header, footer, nav');
      var marks = [];
      for (var i = 0; i < found.length && i < GUIDE_SCAN_MAX; i++) {
        var element = found[i];
        var empty = isHollow(element);
        var computed = window.getComputedStyle(element);
        var kind = guideKindOf(element, empty, computed);
        if (!kind) continue;
        var label = null;
        var setStatic = false;
        // A background image already shows the block: the outline stays, without the empty label.
        if (empty && (!computed.backgroundImage || computed.backgroundImage === 'none')) {
          // '' marks the block as empty without drawing the label.
          label = hasAuthorAfter(element) ? '' : guides.labels[kind];
          // The label is absolute in the middle; an empty block has no child 'relative' could move.
          setStatic = label !== '' && computed.position === 'static';
        }
        marks.push({ element: element, kind: kind, label: label, setStatic: setStatic });
      }
      for (var m = 0; m < marks.length; m++) {
        var mark = marks[m];
        var target = mark.element;
        target.__c4aGuide = pass;
        if (target.getAttribute(GUIDE) !== mark.kind) target.setAttribute(GUIDE, mark.kind);
        if (mark.label !== null) {
          if (target.getAttribute(GUIDE + '-empty') !== mark.label) target.setAttribute(GUIDE + '-empty', mark.label);
          if (mark.setStatic) target.setAttribute(GUIDE + '-static', '');
          else if (mark.label === '') target.removeAttribute(GUIDE + '-static');
        } else {
          target.removeAttribute(GUIDE + '-empty');
          target.removeAttribute(GUIDE + '-static');
        }
      }
    }
    var marked = document.body.querySelectorAll('[' + GUIDE + ']');
    for (var k = 0; k < marked.length; k++) {
      if (marked[k].__c4aGuide === pass) continue;
      for (var a = 0; a < GUIDE_ATTRS.length; a++) marked[k].removeAttribute(GUIDE_ATTRS[a]);
    }
    applyGuideCss();
  }

  /**
   * Always: empty blocks (dashed, minimum height, label) and columns (soft dashed, the divider).
   * On hover, only the innermost block under the pointer, so outlines do not stack. During insert
   * and drag, all of them. 'outline' only: it does not change the layout mid-drag.
   */
  function guideCss() {
    if (!guides || !canvasMode) return '';
    var theme = guides.theme;
    var all = tool === 'insert' || Boolean(dragging && dragging.active);
    var any = '[' + GUIDE + ']';
    var empty = '[' + GUIDE + '-empty]';
    var line = '{outline:1px dashed ' + theme.line + ' !important;outline-offset:-1px !important;}';
    var soft = '{outline:1px dashed ' + theme.soft + ' !important;outline-offset:-1px !important;}';
    return (all ? any + soft : '[' + GUIDE + '="column"]' + soft) +
      empty + line +
      // A rule of its own: a browser without :has() drops only this one.
      any + ':hover:not(:has(' + any + ':hover))' + line +
      '[' + GUIDE + '-static]{position:relative;}' +
      // Minimum height only on marked columns and sections: see 'guideKindOf'.
      (COLUMN ? ':is(' + COLUMN + ')' + empty + '{min-height:60px;}' : '') +
      '[' + GUIDE + '="section"]' + empty + '{min-height:120px;}' +
      empty + ':not([' + GUIDE + '-empty=""])::after{content:attr(' + GUIDE + '-empty);position:absolute;top:50%;left:50%;' +
      'transform:translate(-50%,-50%);max-width:calc(100% - 16px);box-sizing:border-box;' +
      'padding:4px 10px;border-radius:999px;background:' + theme.bg + ';color:' + theme.fg + ';' +
      'font:500 12px/1.4 system-ui,-apple-system,sans-serif;letter-spacing:normal;text-transform:none;' +
      'text-align:center;white-space:normal;pointer-events:none;z-index:1;}';
  }

  function applyGuideCss() {
    var css = guideCss();
    if (!css) {
      if (guideStyle && guideStyle.parentNode) guideStyle.parentNode.removeChild(guideStyle);
      guideStyle = null;
      return;
    }
    if (!guideStyle || !guideStyle.parentNode) {
      guideStyle = document.createElement('style');
      guideStyle.setAttribute(BRIDGE, '');
      (document.head || document.documentElement).appendChild(guideStyle);
    }
    if (guideStyle.textContent !== css) guideStyle.textContent = css;
  }

  function overlayOf(element) {
    return OVERLAY && element && element.closest ? element.closest(OVERLAY) : null;
  }

  /** Opens a hidden block (popup) on the canvas and closes the others; null closes all. */
  function openOverlay(root) {
    if (!OVERLAY) return;
    var open = document.querySelectorAll('[' + PREVIEW + '-open]');
    var changedOverlay = false;
    for (var i = 0; i < open.length; i++) {
      if (open[i] !== root) { open[i].removeAttribute(PREVIEW + '-open'); changedOverlay = true; }
    }
    if (root && !root.hasAttribute(PREVIEW + '-open')) { root.setAttribute(PREVIEW + '-open', ''); changedOverlay = true; }
    if (changedOverlay) { lastHeight = -1; measure(); sendRects(); }
  }

  /** What is under the pointer: a preview iframe gets no mouse events, so a click over it is its. */
  function pointTarget(event) {
    var target = event.target;
    if (!target || !target.querySelectorAll) return target;
    var frames = target.querySelectorAll('iframe[' + PREVIEW + ']');
    for (var i = 0; i < frames.length && i < 50; i++) {
      var box = frames[i].getBoundingClientRect();
      if (event.clientX >= box.left && event.clientX <= box.right &&
        event.clientY >= box.top && event.clientY <= box.bottom) return frames[i];
    }
    return target;
  }

  /** Posts an event to the host: 'type' goes in the event key, the rest as fields. */
  function post(type, fields) {
    var message = fields || {};
    message.__c4aEvent = type;
    try { parentWindow.postMessage(message, TARGET); } catch (error) { /* host closed */ }
  }

  function assignIds(root) {
    if (!root) return;
    if (root.nodeType === 1 && !root.hasAttribute(NODE)) root.setAttribute(NODE, 'n' + nextNode++);
    var all = root.querySelectorAll ? root.querySelectorAll('*') : [];
    for (var i = 0; i < all.length; i++) {
      if (!all[i].hasAttribute(NODE) && !SKIP_TAGS[all[i].tagName]) {
        all[i].setAttribute(NODE, 'n' + nextNode++);
      }
    }
  }

  function byId(nodeId) {
    if (typeof nodeId !== 'string' || !/^n\d{1,7}$/.test(nodeId)) return null;
    return document.querySelector('[' + NODE + '="' + nodeId + '"]');
  }

  function byPath(path) {
    if (typeof path !== 'string' || !/^(\d{1,5}(\.\d{1,5}){0,80})?$/.test(path)) return null;
    var element = document.body;
    if (!path) return element;
    var steps = path.split('.');
    for (var i = 0; i < steps.length && element; i++) {
      element = element.children[Number(steps[i])] || null;
    }
    return element;
  }

  function pathOf(element) {
    var steps = [];
    while (element && element !== document.body && element.parentElement) {
      var index = Array.prototype.indexOf.call(element.parentElement.children, element);
      steps.unshift(index);
      element = element.parentElement;
    }
    return steps.join('.');
  }

  function isPageElement(element) {
    return Boolean(element && element.nodeType === 1 && document.body &&
      (element === document.body || document.body.contains(element)) &&
      !SKIP_TAGS[element.tagName]);
  }

  var CLEAR_COLOR = /^$|^transparent$|^rgba\(.*,\s*0\)$|\/\s*0\)$/;

  function isSet(value) {
    return Boolean(value) && !/(^|\s)none$/.test(value);
  }

  /* Something of the box itself shows: a corner of it is a shape on the page. */
  function paints(element, style) {
    return /^(IMG|VIDEO|CANVAS)$/.test(element.tagName) || isSet(style.backgroundImage) ||
      isSet(style.boxShadow) || !CLEAR_COLOR.test(style.backgroundColor) ||
      (parseFloat(style.borderTopWidth) > 0 && isSet(style.borderTopStyle) &&
        !CLEAR_COLOR.test(style.borderTopColor));
  }

  var CORNERS = [['TopLeft', 'left', 'top', 1, 1], ['TopRight', 'right', 'top', -1, 1],
    ['BottomRight', 'right', 'bottom', -1, -1], ['BottomLeft', 'left', 'bottom', 1, -1]];
  var CORNER_LIMIT = 40;
  var CORNER_SCAN = 3000;
  /* Differences up to this many px do not show. */
  var CORNER_TOLERANCE = 2;

  function radiusOf(style, box, corner) {
    var value = style['border' + corner + 'Radius'].split(' ')[0];
    var size = parseFloat(value) || 0;
    if (value.slice(-1) === '%') size = size / 100 * box.width;
    return Math.min(size, box.width / 2, box.height / 2);
  }

  /**
   * Boxes near a rounded corner of the box around them whose own radius is not that radius minus
   * the distance between the two edges: the curves do not share a center. One (the worst corner)
   * per element. Pills and circles are left alone (a shape of their own), and so is a child the
   * parent clips.
   */
  function looseCorners() {
    var found = [];
    var all = document.body ? document.body.querySelectorAll('*') : [];
    for (var i = 0; i < all.length && i < CORNER_SCAN && found.length < CORNER_LIMIT; i++) {
      var child = all[i];
      if (!isPageElement(child) || (child.closest('svg') && child.tagName !== 'svg')) continue;
      var style = window.getComputedStyle(child);
      if (style.display === 'inline' || style.visibility === 'hidden' || isSet(style.transform) ||
        !paints(child, style)) continue;
      var box = child.getBoundingClientRect();
      if (box.width < 8 || box.height < 8) continue;
      var parent = child.parentElement;
      var around = null;
      while (parent && parent !== document.body) {
        around = window.getComputedStyle(parent);
        if (paints(parent, around)) break;
        parent = parent.parentElement;
      }
      if (!parent || parent === document.body || isSet(around.transform)) continue;
      var outerBox = parent.getBoundingClientRect();
      var worst = null;
      for (var c = 0; c < CORNERS.length; c++) {
        var corner = CORNERS[c];
        var outer = radiusOf(around, outerBox, corner[0]);
        var dx = (box[corner[1]] - outerBox[corner[1]]) * corner[3];
        var dy = (box[corner[2]] - outerBox[corner[2]]) * corner[4];
        var distance = (dx + dy) / 2;
        if (outer < 4 || dx < -0.5 || dy < -0.5 || distance >= outer || Math.abs(dx - dy) > 2) continue;
        if (around.overflowX && around.overflowX !== 'visible' && distance <= (parseFloat(around.borderTopWidth) || 0) + 0.5) continue;
        var inner = radiusOf(style, box, corner[0]);
        if (inner > 0 && inner >= Math.min(box.width, box.height) / 2 - 0.5) continue;
        var off = Math.abs(inner - (outer - distance));
        if (off > CORNER_TOLERANCE && (!worst || off > worst.off)) {
          worst = { off: off, outer: outer, distance: Math.max(0, distance), inner: inner };
        }
      }
      if (worst) {
        found.push({ path: pathOf(child), outer: worst.outer, distance: worst.distance, inner: worst.inner });
      }
    }
    return found;
  }

  function shortText(element, max) {
    var text = (element.innerText || element.textContent || '').replace(/\s+/g, ' ').trim();
    return text.length > max ? text.slice(0, max) + '…' : text;
  }

  function ownText(element) {
    var text = '';
    for (var i = 0; i < element.childNodes.length; i++) {
      if (element.childNodes[i].nodeType === 3) text += element.childNodes[i].textContent;
    }
    text = text.replace(/\s+/g, ' ').trim();
    if (!text && canEditText(element)) text = shortText(element, 40);
    return text.length > 40 ? text.slice(0, 40) + '…' : text;
  }

  /** Editable text: has text and only inline children (strong, a, br…), no block or media. */
  function canEditText(element) {
    if (!element || NO_TEXT_EDIT[element.tagName.toUpperCase()]) return false;
    if (!(element.textContent || '').trim()) return false;
    var stack = Array.prototype.slice.call(element.children);
    while (stack.length) {
      var child = stack.pop();
      if (!INLINE_TAGS[child.tagName.toUpperCase()]) return false;
      for (var i = 0; i < child.children.length; i++) stack.push(child.children[i]);
    }
    return true;
  }

  /** An inline run (span, strong, a…) of a text climbs to the whole text, like a Figma text layer. */
  function textBlockOf(target) {
    var element = target;
    while (element && element !== document.body && INLINE_TAGS[element.tagName.toUpperCase()] &&
      element.parentElement && element.parentElement !== document.body &&
      canEditText(element.parentElement)) {
      element = element.parentElement;
    }
    return element;
  }

  /**
   * What a click picks: the clickable (link, button, CTA, image) before the text inside it;
   * outside a clickable, the whole text instead of the inline run. With the clickable already
   * selected, the next click goes into it (a card link with a title and an image); a text-only
   * button has nowhere to go and stays selected (a double click edits its text).
   */
  function pickTarget(target) {
    if (!isPageElement(target) || target === document.body) return target;
    var locked = lockedOf(target);
    if (locked && locked !== document.body) return locked;
    var atom = atomicOf(target);
    if (atom) return atom;
    var inner = target.closest ? target.closest(CLICKABLE) : null;
    if (!inner || inner === document.body || !document.body.contains(inner)) return textBlockOf(target);
    // An image inside a link: the outer link counts (the outermost, if there are several).
    var clickable = inner;
    var up = clickable.parentElement && clickable.parentElement.closest(ACTION);
    while (up && up !== document.body && document.body.contains(up)) {
      clickable = up;
      up = clickable.parentElement && clickable.parentElement.closest(ACTION);
    }
    if (selected === clickable && clickable !== target && !canEditText(clickable)) {
      return inner !== clickable ? inner : textBlockOf(target);
    }
    return clickable;
  }

  /** Kind of the element from the config's 'kinds' ('' = none). */
  function kindOf(element) {
    for (var i = 0; i < KINDS.length; i++) {
      if (element.matches && element.matches(KINDS[i].match)) return KINDS[i].kind.slice(0, 40);
    }
    return '';
  }

  /** Root of the atomic block that contains the element (the outermost), or null. */
  function atomicOf(element) {
    if (!ATOMIC || !element || !element.closest) return null;
    var found = null;
    var current = element.closest(ATOMIC);
    while (current && current !== document.body && document.body.contains(current)) {
      found = current;
      current = current.parentElement ? current.parentElement.closest(ATOMIC) : null;
    }
    return found;
  }

  /** Inside an atomic block without being its root: out of the editor's reach. */
  function insideAtomic(element) {
    var root = atomicOf(element);
    return Boolean(root && root !== element);
  }

  /** The locked element (itself or the ancestor with the lock attribute), or null. */
  function lockedOf(element) {
    return element && element.closest ? element.closest('[' + LOCKED + ']') : null;
  }

  /** The text a double click opens: the selection if it is text, else the text under the pointer. */
  function textTargetOf(target) {
    if (lockedOf(target) || atomicOf(target)) return null;
    if (selected && selected !== document.body && selected.contains(target) && canEditText(selected)) {
      return selected;
    }
    var picked = pickTarget(target);
    if (picked && canEditText(picked)) return picked;
    var element = target;
    while (element && element !== document.body && !canEditText(element)) element = element.parentElement;
    return element && element !== document.body ? element : null;
  }

  function rectOf(element) {
    var rect = element.getBoundingClientRect();
    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
  }

  /*
   * Attributes are always read through getAttributeNames() + getAttribute(), never
   * 'element.attributes[i]': reading the item creates an Attr node that Blink keeps on the element
   * for as long as it lives. 'tree()' walks up to 800 elements and left ~1,650 extra nodes in the
   * document's count after a few edits.
   */
  function markerOf(element) {
    var names = element.getAttributeNames();
    for (var i = 0; i < names.length; i++) {
      var name = names[i];
      if (name.indexOf(P + '-') === 0 && !isBridgeAttribute(name) && name !== LOCKED) {
        return { name: name.slice(P.length + 1), value: (element.getAttribute(name) || '').slice(0, 60) };
      }
    }
    return null;
  }

  function readDeclarations(style) {
    var out = {};
    var pinned = pinnedValues && pinnedValues.get(style);
    for (var i = 0; i < style.length && i < 80; i++) {
      var name = style[i];
      var value = (pinned && pinned[name]) || style.getPropertyValue(name);
      if (style.getPropertyPriority(name)) value += ' !important';
      out[name] = value;
    }
    return out;
  }

  function eachRule(rules, visit) {
    for (var i = 0; i < rules.length; i++) {
      var rule = rules[i];
      if (rule.style && rule.selectorText !== undefined) visit(rule);
      if (rule.cssRules) {
        var media = rule.media && rule.media.mediaText;
        if (!media || !window.matchMedia || window.matchMedia(media).matches) eachRule(rule.cssRules, visit);
      }
    }
  }

  function eachSheetRule(visit) {
    for (var i = 0; i < document.styleSheets.length; i++) {
      var rules = null;
      try { rules = document.styleSheets[i].cssRules; } catch (error) { rules = null; }
      if (rules) eachRule(rules, visit);
    }
  }

  function matchedRules(element) {
    var found = [];
    eachSheetRule((rule) => {
      var matches = false;
      try { matches = element.matches(rule.selectorText); } catch (error) { matches = false; }
      if (matches) found.push({ selector: rule.selectorText, declarations: readDeclarations(rule.style) });
    });
    return found.slice(-20);
  }

  function declares(element, rules, name) {
    if (element.style && element.style.getPropertyValue(name)) return true;
    for (var i = 0; i < rules.length; i++) if (rules[i].declarations[name] !== undefined) return true;
    return false;
  }

  function ancestorOf(element) {
    return {
      nodeId: element.getAttribute(NODE) || '',
      tag: element.tagName.toLowerCase(),
      id: element.id || '',
      classes: Array.prototype.slice.call(element.classList, 0, 4),
      marker: markerOf(element),
    };
  }

  /** Inherited properties the element does not declare, with the ancestor that declares them. */
  function inheritedValues(element, computed, ownRules) {
    var out = [];
    var cache = [];
    for (var i = 0; i < INHERITED.length; i++) {
      var name = INHERITED[i];
      if (declares(element, ownRules, name)) continue;
      var parent = element.parentElement;
      var depth = 0;
      while (parent && depth < 30) {
        if (!cache[depth]) cache[depth] = matchedRules(parent);
        if (declares(parent, cache[depth], name)) {
          out.push({ property: name, value: computed.getPropertyValue(name), from: ancestorOf(parent) });
          break;
        }
        parent = parent.parentElement;
        depth++;
      }
    }
    return out;
  }

  /*
   * Fingerprint of the element's HTML (FNV-1a + length): the host only asks for a new snapshot when
   * it changes, not on every selection round trip. '<body>' gets none: it would be the whole page
   * on every edit. Only sent with 'select' and change answers, not with previews (every tick of a
   * value drag). The bridge's marks are removed first: outlines, ids and text editing change
   * without the author's HTML changing.
   */
  var HASH_IGNORED = new RegExp('\\s(?:' + NODE + '|' + EDITING + '|' + LAZY + '|contenteditable|' +
    GUIDE + '[a-z-]*)="[^"]*"', 'g');
  function htmlHash(element) {
    if (element === document.body || element === document.documentElement) return undefined;
    var html = element.outerHTML.replace(HASH_IGNORED, '');
    var hash = 2166136261;
    for (var i = 0; i < html.length; i++) {
      hash ^= html.charCodeAt(i);
      hash = Math.imul(hash, 16777619);
    }
    return (hash >>> 0).toString(36) + '.' + html.length.toString(36);
  }

  /** 'withHash': only 'select' and change answers carry 'htmlHash' (see 'htmlHash'). */
  function describe(element, withHash) {
    var computed = window.getComputedStyle(element);
    var styles = {};
    for (var i = 0; i < STYLE_PROPS.length; i++) {
      styles[STYLE_PROPS[i]] = computed.getPropertyValue(STYLE_PROPS[i]);
    }
    var attributes = {};
    // A component (kind) sends every attribute: that is where the configuration a panel edits lives.
    var kind = kindOf(element);
    var attributeNames = element.getAttributeNames();
    for (var j = 0; j < attributeNames.length; j++) {
      var attributeName = attributeNames[j];
      if (isBridgeAttribute(attributeName) || /^on/i.test(attributeName)) continue;
      if (kind || ATTRIBUTES.indexOf(attributeName) >= 0 || attributeName.indexOf(P + '-') === 0) {
        attributes[attributeName] = element.getAttribute(attributeName);
      }
    }
    var ancestors = [];
    var parent = element.parentElement;
    while (parent && parent !== document.documentElement && ancestors.length < 30) {
      ancestors.unshift(ancestorOf(parent));
      parent = parent.parentElement;
    }
    var rules = matchedRules(element);
    var parentStyle = element.parentElement && element !== document.body
      ? window.getComputedStyle(element.parentElement) : null;
    return {
      nodeId: element.getAttribute(NODE) || '',
      path: pathOf(element),
      tag: element.tagName.toLowerCase(),
      id: element.id || '',
      classes: Array.prototype.slice.call(element.classList, 0, 24),
      text: shortText(element, 160),
      rect: rectOf(element),
      styles: styles,
      inline: readDeclarations(element.style),
      rules: rules,
      inherited: inheritedValues(element, computed, rules),
      parent: parentStyle ? {
        display: parentStyle.getPropertyValue('display'),
        flexDirection: parentStyle.getPropertyValue('flex-direction'),
      } : null,
      attributes: attributes,
      marker: markerOf(element),
      ancestors: ancestors,
      editableText: canEditText(element) && !atomicOf(element),
      hidden: element.style.display === 'none',
      locked: Boolean(lockedOf(element)),
      kind: kind,
      inOverlay: Boolean(overlayOf(element)),
      childCount: element.children.length,
      htmlHash: withHash ? htmlHash(element) : undefined,
    };
  }

  // Each style samples the first element of its type; the selectors of one entry apply in
  // PRIORITY order (a single list in querySelector would take the first in the document, and a
  // form <button> before the marked CTA would become the "Button" style).
  var TEXT_STYLES = [['h1', ['h1']], ['h2', ['h2']], ['h3', ['h3']], ['h4', ['h4']], ['p', ['p']],
    ['cta', [CTA, 'a.button, a.btn, [role="button"]', 'button']]];
  var TEXT_STYLE_PROPS = ['font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing',
    'text-transform'];

  /** Typography of the first element of each type the page has ("Heading 1 · 48"). */
  function textStyles() {
    var out = [];
    for (var i = 0; i < TEXT_STYLES.length; i++) {
      var element = null;
      for (var k = 0; k < TEXT_STYLES[i][1].length && document.body && !element; k++) {
        element = document.body.querySelector(TEXT_STYLES[i][1][k]);
      }
      if (!element) continue;
      var computed = window.getComputedStyle(element);
      var declarations = {};
      for (var j = 0; j < TEXT_STYLE_PROPS.length; j++) {
        declarations[TEXT_STYLE_PROPS[j]] = computed.getPropertyValue(TEXT_STYLE_PROPS[j]);
      }
      out.push({ id: TEXT_STYLES[i][0], declarations: declarations });
    }
    return out;
  }

  /** Cursor for the whole document (comment bubble, insert crosshair); null restores the page's. */
  function setCursor(value) {
    if (cursorStyle && cursorStyle.parentNode) cursorStyle.parentNode.removeChild(cursorStyle);
    cursorStyle = null;
    if (typeof value !== 'string' || !value) return;
    cursorStyle = document.createElement('style');
    cursorStyle.setAttribute(BRIDGE, '');
    cursorStyle.textContent = '*, *::before, *::after { cursor: ' + value + ' !important; }';
    (document.head || document.documentElement).appendChild(cursorStyle);
  }

  function tree() {
    var count = 0;
    function walk(element, depth) {
      if (count >= 800) return null;
      count++;
      var node = {
        nodeId: element.getAttribute(NODE) || '',
        tag: element.tagName.toLowerCase(),
        id: element.id || '',
        classes: Array.prototype.slice.call(element.classList, 0, 3),
        marker: markerOf(element),
        text: ownText(element),
        hidden: element.style.display === 'none',
        kind: kindOf(element),
        children: [],
      };
      // An atomic block is a single layer, without its children.
      if (depth < 40 && atomicOf(element) !== element) {
        for (var i = 0; i < element.children.length; i++) {
          if (SKIP_TAGS[element.children[i].tagName]) continue;
          var child = walk(element.children[i], depth + 1);
          if (child) node.children.push(child);
        }
      }
      return node;
    }
    return document.body ? walk(document.body, 0) : null;
  }

  /** Attributes of an element as text, without the bridge's (ephemeral id, editing). */
  function attributesText(element) {
    var out = '';
    var names = element.getAttributeNames();
    for (var i = 0; i < names.length; i++) {
      var name = names[i];
      if (name === NODE || name === EDITING || name === 'contenteditable' || name.indexOf(GUIDE) === 0) continue;
      out += ' ' + name + '="' + escapeHtml(element.getAttribute(name) || '') + '"';
    }
    return out;
  }

  /*
   * An ancestor reduced to its shell: same tag, classes and attributes (author selectors such as
   * ".hero h1" and the background of a dark section still apply), with no box of its own (the
   * element sits at the top, without the parent's padding and grid).
   */
  var SNAPSHOT_SHELL = ';display:block!important;position:static!important;margin:0!important;' +
    'padding:0!important;border:0!important;width:auto!important;min-width:0!important;' +
    'max-width:none!important;height:auto!important;min-height:0!important;max-height:none!important;' +
    'transform:none!important;overflow:visible!important;box-shadow:none!important;';

  /*
   * Ceiling of the snapshot document: the same 'maxHtmlBytes' the host validates answers with, in
   * characters as there. Above it the bridge answers 'too_large'. The big parts (the page CSS and
   * the element) are measured before building the document.
   */
  var SNAPSHOT_MAX = CONFIG.maxHtmlBytes;

  /*
   * ## Animations
   *
   * CSS animations and the Web Animations API can be read and moved in time; what a script draws
   * by itself (requestAnimationFrame, a canvas) cannot. A copy of the page (thumbnail, snapshot,
   * export) has no clock, so the animated values are written into it as plain CSS: the page at a
   * given time, or settled (finite animations over, endless ones at their start). Without this, an
   * element that fades in from its own 'opacity: 0' would be missing from every image.
   */
  var MOTION = P + '-motion';
  var MOTION_LIMIT = 1000;
  /** Finished animations leave getAnimations(): kept here so they can be played again. */
  var motionSeen = [];

  function isTransition(animation) {
    return typeof CSSTransition === 'function' && animation instanceof CSSTransition;
  }

  /** The page's animations on the document's clock (not scroll-driven ones), finished included. */
  function motionList(withTransitions) {
    if (typeof document.getAnimations !== 'function') return [];
    var now = document.getAnimations().filter((animation) => {
      var target = animation.effect && animation.effect.target;
      return target && target.getRootNode() === document && animation.timeline === document.timeline;
    });
    now.forEach((animation) => {
      if (!isTransition(animation) && motionSeen.indexOf(animation) < 0) motionSeen.push(animation);
    });
    motionSeen = motionSeen.filter((animation) =>
      animation.playState !== 'idle' && animation.effect && animation.effect.target &&
      animation.effect.target.isConnected).slice(-MOTION_LIMIT);
    return withTransitions ? motionSeen.concat(now.filter(isTransition)) : motionSeen.slice();
  }

  function motionEnd(animation) {
    return Number(animation.effect.getComputedTiming().endTime);
  }

  /** A keyframe's property as CSS writes it. */
  function cssName(key) {
    if (key === 'cssFloat') return 'float';
    if (key === 'cssOffset') return 'offset';
    return key.indexOf('--') === 0 ? key : key.replace(/[A-Z]/g, (letter) => '-' + letter.toLowerCase());
  }

  /** A CSS rule with the element's computed values of 'names'; marks the element it applies to. */
  function computedRule(element, pseudo, names, marked) {
    var style = window.getComputedStyle(element, pseudo || null);
    var text = '';
    names.forEach((name) => {
      var value = style.getPropertyValue(name);
      if (value) text += name + ':' + value.replace(/</g, '\\3c ') + '!important;';
    });
    if (!text) return '';
    var index = marked.indexOf(element);
    if (index < 0) index = marked.push(element) - 1;
    element.setAttribute(MOTION, String(index));
    return '[' + MOTION + '="' + index + '"]' + pseudo + '{' + text + '}\n';
  }

  /**
   * The browser cannot write back a shorthand with a var() once a longhand of it is set too:
   * 'border: 2px solid var(--a); border-top-color: var(--b)' reads 'border-top-style: ;' in the
   * rule's text, and the copy would lose the border. Those properties go in as computed values.
   */
  function lostShorthandCss(marked) {
    var css = '';
    eachSheetRule((rule) => {
      var lost = rule.cssText.match(/[\w-]+(?=: ;)/g);
      if (!lost || !rule.selectorText) return;
      rule.selectorText.split(/,(?![^(\[]*[)\]])/).forEach((selector) => {
        var pseudo = (/::?(before|after)\s*$/.exec(selector) || [''])[0].trim();
        var elements = [];
        try {
          elements = document.querySelectorAll(pseudo ? selector.trim().slice(0, -pseudo.length) || '*' : selector);
        } catch (error) { return; }
        for (var i = 0; i < elements.length && marked.length < MOTION_LIMIT; i++) {
          css += computedRule(elements[i], pseudo, lost, marked);
        }
      });
    });
    return css;
  }

  /** CSS rules with the animated values as they are now. */
  function motionCss(list, marked) {
    var css = '';
    list.forEach((animation) => {
      var element = animation.effect.target;
      var pseudo = animation.effect.pseudoElement || '';
      var names = {};
      animation.effect.getKeyframes().forEach((frame) => {
        Object.keys(frame).forEach((key) => {
          if (key === 'offset' || key === 'computedOffset' || key === 'easing' || key === 'composite') return;
          names[cssName(key)] = true;
        });
      });
      css += computedRule(element, pseudo, Object.keys(names), marked);
    });
    return css;
  }

  /**
   * The animations started with element.animate() as CSS ones, for a copy that keeps moving. An
   * element that also has CSS animations keeps only those: 'animation' holds them all.
   */
  function scriptedCss(list, marked) {
    var css = '';
    var isCss = (animation) => typeof CSSAnimation === 'function' && animation instanceof CSSAnimation;
    list.forEach((animation, index) => {
      if (isCss(animation) || isTransition(animation)) return;
      var effect = animation.effect;
      var element = effect.target;
      if (list.some((other) => isCss(other) && other.effect.target === element)) return;
      var pseudo = effect.pseudoElement || '';
      var timing = effect.getTiming();
      var frames = effect.getKeyframes();
      var name = P.replace('data-', '') + '-motion-' + index;
      css += '@keyframes ' + name + '{' + frames.map((frame) => {
        var text = '';
        Object.keys(frame).forEach((key) => {
          if (key === 'offset' || key === 'computedOffset' || key === 'easing' || key === 'composite') return;
          text += cssName(key) + ':' + String(frame[key]).replace(/[<>{};]/g, '') + ';';
        });
        /* The easing of the whole animation: exact with two frames, the usual case. */
        var easing = frame.easing === 'linear' && frames.length === 2 ? timing.easing : frame.easing;
        return Math.round(frame.computedOffset * 1e4) / 100 + '%{' + text +
          'animation-timing-function:' + easing + '}';
      }).join('') + '}\n';
      var slot = marked.indexOf(element);
      if (slot < 0) slot = marked.push(element) - 1;
      element.setAttribute(MOTION, String(slot));
      css += '[' + MOTION + '="' + slot + '"]' + pseudo + '{animation:' + name + ' ' +
        (Number(timing.duration) || 0) + 'ms linear ' + (Number(timing.delay) || 0) + 'ms ' +
        (isFinite(timing.iterations) ? timing.iterations : 'infinite') + ' ' + timing.direction + ' ' +
        (timing.fill === 'auto' ? 'none' : timing.fill) + '!important}\n';
    });
    return css;
  }

  /**
   * Runs 'copy(css)' with the page at 'time' ms (null = settled) and puts every animation back.
   * All of it is synchronous, so nothing of it is painted.
   */
  function withMotion(time, copy, animated) {
    var list = motionList(true);
    var moved = [];
    var marked = [];
    try {
      list.forEach((animation) => {
        if (time === null && animation.playState === 'finished') return;
        var end = motionEnd(animation);
        var to = time === null
          ? (isFinite(end) ? end : Math.max(0, Number(animation.effect.getComputedTiming().delay) || 0))
          : Math.min(time, end);
        moved.push({ animation: animation, from: animation.currentTime });
        animation.currentTime = to;
      });
      return copy(lostShorthandCss(marked) + (animated ? scriptedCss(list, marked) : motionCss(list, marked)));
    } finally {
      marked.forEach((element) => element.removeAttribute(MOTION));
      moved.forEach((entry) => { entry.animation.currentTime = entry.from === null ? 0 : entry.from; });
    }
  }

  function motionTime(command) {
    return typeof command.time === 'number' && command.time >= 0 && command.time <= 600000 ? command.time : null;
  }

  /** 'motion' command: plays, pauses, restarts or moves the animations, and says where they are. */
  function motionOf(command) {
    var list = motionList(false);
    var over = (animation) => Number(animation.currentTime) >= motionEnd(animation);
    var restart = command.action === 'restart' || (command.action === 'play' && list.every(over));
    list.forEach((animation) => {
      if (restart) {
        animation.currentTime = 0;
        animation.play();
      } else if (command.action === 'play') {
        // play() rewinds an animation that is over: a finished step of a sequence stays finished.
        if (over(animation)) animation.finish(); else animation.play();
      } else if (command.action === 'pause') {
        if (animation.playState === 'running') animation.pause();
      } else if (command.action === 'seek' && motionTime(command) !== null) {
        animation.pause();
        animation.currentTime = command.time;
      }
    });
    var state = { count: list.length, duration: 0, infinite: false, time: 0, playing: false,
      end: 0, loop: 0, loopStart: 0 };
    var loops = [];
    list.forEach((animation) => {
      var timing = animation.effect.getComputedTiming();
      var end = Number(timing.endTime);
      if (!isFinite(end)) {
        state.infinite = true;
        var delay = Math.max(0, Number(timing.delay) || 0);
        var turn = Number(timing.duration) || 0;
        end = delay + turn;
        if (turn) {
          loops.push(Math.round(turn * (/^alternate/.test(timing.direction) ? 2 : 1)));
          state.loopStart = Math.max(state.loopStart, delay);
        }
      } else {
        state.end = Math.max(state.end, end);
      }
      state.duration = Math.max(state.duration, end);
      state.time = Math.max(state.time, Number(animation.currentTime) || 0);
      if (animation.playState === 'running') state.playing = true;
    });
    /* Where every endless animation is back at its start, when that comes soon; else the longest. */
    var gcd = (a, b) => (b ? gcd(b, a % b) : a);
    var common = loops.reduce((a, b) => (a && b ? (a / gcd(a, b)) * b : a || b), 0);
    state.loop = common <= 6000 ? common : Math.max.apply(null, loops);
    return state;
  }

  // One that starts later (a hover, a class a script adds) may be over before anyone asks.
  document.addEventListener('animationstart', () => { motionList(false); }, true);

  /**
   * Standalone document of one element (for a selection chip): just the element, inside its
   * ancestors' shells, with the page CSS (the author's '<style>'/'<link>' and the base; the drawn
   * previews' style goes in too, so widgets show as on the canvas). A preview in a shadow root
   * becomes a declarative shadow root. No script: the host shows it in an empty sandboxed iframe.
   */
  function snapshotOf(element, motion) {
    var rect = element.getBoundingClientRect();
    var width = Math.max(1, Math.round(rect.width));
    var height = Math.max(1, Math.round(Math.min(rect.height, 4000)));
    var head = '';
    var sources = document.querySelectorAll('style, link[rel~="stylesheet"]');
    for (var i = 0; i < sources.length; i++) {
      var source = sources[i];
      if (source.hasAttribute(BRIDGE) && source !== previewStyle &&
        !source.hasAttribute(PREVIEW + '-font')) continue;
      if (element.contains(source)) continue;
      head += source.outerHTML;
    }
    var clone = inertClone(element);
    var hosts = element.querySelectorAll('[' + PREVIEW_HOST + ']');
    var cloneHosts = clone.querySelectorAll('[' + PREVIEW_HOST + ']');
    for (var h = 0; h < hosts.length && h < cloneHosts.length; h++) {
      var shadow = hosts[h].shadowRoot ? hosts[h].shadowRoot.innerHTML : '';
      var holder = clone.ownerDocument.createElement('div');
      holder.setAttribute(PREVIEW_HOST, '');
      holder.innerHTML = '<template shadowrootmode="open">' + shadow + '</template>';
      cloneHosts[h].parentNode.replaceChild(holder, cloneHosts[h]);
    }
    if (head.length > SNAPSHOT_MAX) return null;
    var drop = clone.querySelectorAll('script, [' + BRIDGE + ']');
    for (var d = 0; d < drop.length; d++) drop[d].parentNode.removeChild(drop[d]);
    stripGuides(clone);
    stripLazy(clone);
    var tagged = clone.querySelectorAll('[' + NODE + '], [' + EDITING + ']');
    for (var t = 0; t < tagged.length; t++) {
      tagged[t].removeAttribute(NODE);
      tagged[t].removeAttribute(EDITING);
      tagged[t].removeAttribute('contenteditable');
    }
    clone.removeAttribute(NODE);
    clone.removeAttribute(EDITING);
    clone.removeAttribute('contenteditable');
    clone.setAttribute('style', (clone.getAttribute('style') || '') + ';width:' + width +
      'px!important;max-width:none!important;margin:0!important;position:relative!important;' +
      'inset:auto!important;transform:none!important;');
    var body = clone.outerHTML;
    if (head.length + body.length > SNAPSHOT_MAX) return null;
    var open = '';
    var close = '';
    for (var node = element.parentElement; node && node !== document.body && node !== document.documentElement;
      node = node.parentElement) {
      var tag = node.tagName.toLowerCase();
      var shellStyle = (node.getAttribute('style') || '') + SNAPSHOT_SHELL;
      var attrs = attributesText(node).replace(/\sstyle="[^"]*"/, '');
      open = '<' + tag + attrs + ' style="' + escapeHtml(shellStyle) + '">' + open;
      close = close + '</' + tag + '>';
    }
    var html = '<!DOCTYPE html><html' + attributesText(document.documentElement) + '><head>' +
      '<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="' + escapeHtml(CONFIG.csp) + '">' +
      '<base href="' + escapeHtml(document.baseURI) + '">' + head +
      '<style>html,body{margin:0!important;padding:0!important;min-height:0!important;height:auto!important;' +
      'overflow:hidden!important}*{animation:none!important;transition:none!important}' + motion + '</style></head><body' +
      attributesText(document.body) + '>' + open + body + close + '</body></html>';
    if (html.length > SNAPSHOT_MAX) return null;
    /* The canvas viewport: the author's "vw" and "vh" (fluid type, full-screen sections) measure as here. */
    var viewportHeight = typeof CONFIG.viewportHeight === 'number' && CONFIG.viewportHeight > 0
      ? CONFIG.viewportHeight : window.innerHeight;
    return {
      html: html, width: width, height: height,
      viewportWidth: Math.max(width, Math.round(document.documentElement.clientWidth || window.innerWidth)),
      viewportHeight: Math.round(viewportHeight),
    };
  }

  /**
   * A copy to read HTML from (serialize, snapshots) in a document without a window. Cloned in the
   * artboard's document, each '<img>' of the copy would fetch its file right away (an image
   * outside the DOM loads and ignores 'lazy'), and every edit would download and decode every
   * image of the page again.
   */
  var inertDocument = null;
  function inertClone(node) {
    if (!inertDocument && document.implementation) inertDocument = document.implementation.createHTMLDocument('');
    return inertDocument ? inertDocument.importNode(node, true) : node.cloneNode(true);
  }

  /*
   * Image of the whole artboard ('thumbnail' command): a host can replace the iframe with it when
   * the artboard leaves the view or the zoom gets low, because each live document costs tens of MB
   * (DOM, layout, decoded images, raster). The origin is opaque and the host cannot read this DOM,
   * so the image is made here: the document becomes an SVG with a foreignObject, drawn on a small
   * canvas and returned as a Blob (postMessage copies it without turning it into text).
   *
   * An SVG image loads nothing from outside: img, video and iframe become a grey box of the size
   * they have here (the layout does not shift), and https backgrounds and fonts are left out.
   * Copying image pixels would taint the canvas (cross-origin without CORS) and toBlob would
   * refuse; a cross-origin <link> sheet does not even let us read its rules, and text falls back to
   * the fallback font. At ~1/4 scale this does not change how the page reads. Any failure (tainted
   * canvas, invalid XML, a browser that does not draw foreignObject) answers ok:false and the host
   * keeps the artboard live.
   */
  var THUMB_ROOT = CONFIG.prefix + '-thumb-root';
  var THUMB_MEDIA = 'img, video, iframe, canvas, object, embed, [' + PREVIEW_HOST + ']';
  var THUMB_DROP_ATTRS = { src: 1, srcset: 1, sizes: 1, srcdoc: 1, poster: 1, data: 1, alt: 1 };
  var THUMB_FILL = '#e5e7eb';
  var THUMB_MAX_WIDTH = 3200;
  /* A WebP holds 16,383 px at most. */
  var THUMB_MAX_HEIGHT = 16000;
  var thumbnailBusy = false;
  /** The image being made lacks something of the page: a photo, a sheet or a web font. */
  var thumbnailLacks = false;

  /** Does the media query match HERE (at the artboard's screen size)? Invalid = no. */
  function mediaMatches(text) {
    if (!text || text === 'all') return true;
    try { return window.matchMedia(text).matches; } catch (error) { return false; }
  }

  /**
   * Text of the readable sheets, in order; ":root" becomes the copy's <html> class. @media rules
   * are resolved against the artboard's screen: inside the SVG they would measure the image
   * (400 px), and a desktop artboard would turn into the mobile one in the thumbnail.
   */
  function thumbnailCss() {
    var css = '';
    var addRules = (rules) => {
      var text = '';
      for (var r = 0; r < rules.length; r++) {
        var rule = rules[r];
        /* @import: the imported sheet's rules, if readable; an https @font-face does not load. */
        if (rule.type === 3) {
          var imported = null;
          try { imported = rule.styleSheet && rule.styleSheet.cssRules; } catch (error) { imported = null; }
          if (imported && mediaMatches(rule.media && rule.media.mediaText)) text += addRules(imported);
          continue;
        }
        if (rule.type === 5) { thumbnailLacks = true; continue; }
        if (!thumbnailLacks && /url\(\s*["']?https?:/i.test(rule.cssText)) thumbnailLacks = true;
        if (rule.type === 4) {
          if (mediaMatches(rule.media && rule.media.mediaText)) text += addRules(rule.cssRules);
          continue;
        }
        text += rule.cssText + '\n';
      }
      return text;
    };
    for (var i = 0; i < document.styleSheets.length; i++) {
      var sheet = document.styleSheets[i];
      var owner = sheet.ownerNode;
      if (sheet.disabled) continue;
      if (owner && owner.hasAttribute && owner.hasAttribute(BRIDGE) && owner !== previewStyle) continue;
      if (!mediaMatches(sheet.media && sheet.media.mediaText)) continue;
      var rules = null;
      try { rules = sheet.cssRules; } catch (error) { rules = null; }
      if (rules) css += addRules(rules); else thumbnailLacks = true;
    }
    return css.replace(/:root\b/g, '.' + THUMB_ROOT);
  }

  /** Copy of the <body> ready for the foreignObject: no script, no bridge marks, media as boxes. */
  function thumbnailBody() {
    var body = document.body;
    /* Copy in the windowless document (inertClone): in the artboard's, each <img> would download. */
    var clone = inertClone(body);
    var owner = clone.ownerDocument || document;
    var media = body.querySelectorAll(THUMB_MEDIA);
    var cloneMedia = clone.querySelectorAll(THUMB_MEDIA);
    for (var m = 0; m < media.length && m < cloneMedia.length; m++) {
      var source = media[m];
      var copy = cloneMedia[m];
      if (!copy.parentNode) continue;
      var src = source.getAttribute('src') || '';
      if (source.tagName === 'IMG' && src.indexOf('data:') === 0) continue;
      if (/^https?:/i.test(source.currentSrc || src || source.getAttribute('poster') || '')) thumbnailLacks = true;
      /* A canvas the page drew without tainting it is copied; one that cannot be read stays clear:
         it often lies behind or over text, which a grey box would hide. */
      var isCanvas = source.tagName === 'CANVAS';
      if (isCanvas) {
        var data = '';
        try { data = source.width && source.height ? source.toDataURL('image/png') : ''; } catch (error) { data = ''; }
        if (data.indexOf('data:image/') === 0) {
          copy.parentNode.replaceChild(exportImage(owner, source, copy, data), copy);
          continue;
        }
      }
      var rect = source.getBoundingClientRect();
      var display = window.getComputedStyle(source).display;
      var box = owner.createElement('div');
      var copyNames = copy.getAttributeNames();
      for (var a = 0; a < copyNames.length; a++) {
        if (!Object.prototype.hasOwnProperty.call(THUMB_DROP_ATTRS, copyNames[a])) box.setAttribute(copyNames[a], copy.getAttribute(copyNames[a]) || '');
      }
      box.setAttribute('style', (copy.getAttribute('style') || '') + ';display:' +
        (display === 'inline' ? 'inline-block' : display) + ';width:' + rect.width + 'px!important;height:' +
        rect.height + 'px!important;box-sizing:border-box;' + (isCanvas ? '' : 'background-color:' + THUMB_FILL + ';'));
      copy.parentNode.replaceChild(box, copy);
    }
    var drop = clone.querySelectorAll('script, noscript, style, link, template, [' + BRIDGE + ']');
    for (var d = 0; d < drop.length; d++) if (drop[d].parentNode) drop[d].parentNode.removeChild(drop[d]);
    stripGuides(clone);
    stripLazy(clone);
    var tagged = clone.querySelectorAll('[' + NODE + '], [' + EDITING + ']');
    for (var t = 0; t < tagged.length; t++) {
      tagged[t].removeAttribute(NODE);
      tagged[t].removeAttribute(EDITING);
      tagged[t].removeAttribute('contenteditable');
    }
    clone.removeAttribute(NODE);
    return clone;
  }

  /** First background color of <body> or <html> that shows, or ''. */
  function pageColor() {
    var elements = [document.body, document.documentElement];
    for (var i = 0; i < elements.length; i++) {
      var color = elements[i] ? window.getComputedStyle(elements[i]).backgroundColor : '';
      if (color && color !== 'transparent' && !/rgba\([^)]*,\s*0\)$/.test(color)) return color;
    }
    return '';
  }

  /** The color behind an image of the page: its own, otherwise white (the iframe's). */
  function thumbnailBackground() { return pageColor() || '#ffffff'; }

  /**
   * Target width 'width' (image px) and height ceiling 'maxHeight'. A page that is too tall
   * shrinks the scale down to half the target width before cropping: its top always shows, and
   * what passes the ceiling is left out ('pageHeight' says how much of the page the image covers).
   */
  function thumbnailOf(command, motion) {
    var target = typeof command.width === 'number' && command.width >= 16 && command.width <= THUMB_MAX_WIDTH ? command.width : 400;
    var maxHeight = typeof command.maxHeight === 'number' && command.maxHeight >= 16 && command.maxHeight <= THUMB_MAX_HEIGHT
      ? command.maxHeight : 3000;
    var width = Math.max(1, Math.round(document.documentElement.clientWidth || window.innerWidth));
    var full = Math.min(contentHeight(), 20000);
    if (!document.body || full <= 0) return Promise.reject(new Error('empty'));
    var scale = command.enlarge ? target / width : Math.min(1, target / width);
    if (full * scale > maxHeight) scale = Math.max(target / 2 / width, maxHeight / full);
    var outWidth = Math.max(1, Math.round(width * scale));
    var outHeight = Math.max(1, Math.min(maxHeight, Math.round(full * scale)));
    var covered = Math.min(full, Math.round(outHeight / scale));
    var root = document.documentElement;
    var rootAttrs = '';
    var rootNames = root.getAttributeNames();
    for (var i = 0; i < rootNames.length; i++) {
      var rootName = rootNames[i];
      if (rootName === 'class' || rootName === 'xmlns' || rootName === NODE) continue;
      rootAttrs += ' ' + rootName + '="' + escapeHtml(root.getAttribute(rootName) || '') + '"';
    }
    var rootClass = ((root.getAttribute('class') || '') + ' ' + THUMB_ROOT).trim();
    thumbnailLacks = /url\((&quot;|["'])?https?:/i.test(document.body.innerHTML);
    var css = (thumbnailCss() + '*{animation:none!important;transition:none!important}' + motion)
      .split(']]>').join(']]]]><![CDATA[>');
    var body = new XMLSerializer().serializeToString(thumbnailBody());
    /*
     * The image is born at the output size (the viewBox scales the page): at the page's size,
     * Chrome rasterized 1280 × 20,000 px (~100 MB) inside the iframe only to shrink it afterwards,
     * and the artboards' process peaked there.
     */
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + outWidth + '" height="' + outHeight +
      '" viewBox="0 0 ' + width + ' ' + covered + '" preserveAspectRatio="none">' +
      '<foreignObject x="0" y="0" width="' + width + '" height="' + covered + '">' +
      '<html xmlns="http://www.w3.org/1999/xhtml"' + rootAttrs + ' class="' + escapeHtml(rootClass) + '">' +
      '<head><style><![CDATA[' + css + ']]></style></head>' + body + '</html></foreignObject></svg>';
    var background = thumbnailBackground();
    var lacks = thumbnailLacks;
    return new Promise((resolve, reject) => {
      var image = new Image();
      image.onerror = () => reject(new Error('render_failed'));
      image.onload = () => {
        var canvas = document.createElement('canvas');
        canvas.width = outWidth;
        canvas.height = outHeight;
        var context = canvas.getContext && canvas.getContext('2d');
        if (!context || typeof canvas.toBlob !== 'function') return reject(new Error('unsupported'));
        try {
          context.fillStyle = background;
          context.fillRect(0, 0, outWidth, outHeight);
          context.drawImage(image, 0, 0, outWidth, outHeight);
          /* Releases the SVG's document (a full copy of the page) as soon as it is drawn. */
          image.onerror = null;
          image.removeAttribute('src');
          /* WebP where the browser encodes it (Chrome); Safari returns PNG. A tainted canvas throws. */
          canvas.toBlob((blob) => {
            canvas.width = 0;
            canvas.height = 0;
            if (!blob) return reject(new Error('encode_failed'));
            resolve({ blob: blob, width: outWidth, height: outHeight, pageWidth: width, pageHeight: covered, fullHeight: full, lacks: lacks });
          }, 'image/webp', 0.8);
        } catch (error) {
          reject(new Error('tainted'));
        }
      };
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
  }

  /*
   * Copy of the page for an export ('exportSnapshot' command). Unlike the thumbnail, it keeps
   * what the host can make whole: images keep their (current) address and the host inlines them,
   * fonts stay, and the style sheets this document cannot read (cross-origin links) are named by
   * address for the host to fetch, in their place in the cascade. Media queries of the readable
   * rules are decided here, at the artboard's screen size. Frames, videos without a poster and
   * drawn previews become grey boxes of their size; a canvas becomes its image when it can.
   */
  var EXPORT_BOXES = 'iframe, object, embed, video, [' + PREVIEW_HOST + ']';
  var EXPORT_TARGET = P + '-export-target';
  var EXPORT_MAX_HEIGHT = 20000;
  var EXPORT_WAIT_MS = 8000;
  var exportBusy = false;

  /** Readable rules as text and unreadable sheets as { href }, in cascade order. */
  function exportCss() {
    var out = [];
    var text = '';
    var flush = () => { if (text) out.push({ text: text }); text = ''; };
    var external = (href) => {
      if (typeof href !== 'string' || !/^https:\/\//i.test(href)) return;
      flush();
      out.push({ href: href });
    };
    var addRules = (rules) => {
      for (var r = 0; r < rules.length; r++) {
        var rule = rules[r];
        if (rule.type === 3) {
          if (!mediaMatches(rule.media && rule.media.mediaText)) continue;
          var imported = null;
          try { imported = rule.styleSheet && rule.styleSheet.cssRules; } catch (error) { imported = null; }
          if (imported) addRules(imported);
          else external(rule.styleSheet && rule.styleSheet.href);
          continue;
        }
        if (rule.type === 4) {
          if (mediaMatches(rule.media && rule.media.mediaText)) addRules(rule.cssRules);
          continue;
        }
        text += rule.cssText + '\n';
      }
    };
    for (var i = 0; i < document.styleSheets.length; i++) {
      var sheet = document.styleSheets[i];
      var owner = sheet.ownerNode;
      if (sheet.disabled) continue;
      if (owner && owner.hasAttribute && owner.hasAttribute(BRIDGE)) continue;
      if (!mediaMatches(sheet.media && sheet.media.mediaText)) continue;
      var rules = null;
      try { rules = sheet.cssRules; } catch (error) { rules = null; }
      if (rules) addRules(rules); else external(sheet.href);
    }
    flush();
    return out;
  }

  /** A grey box in place of media that cannot be exported, at its size. */
  function exportBox(owner, source, copy) {
    var rect = source.getBoundingClientRect();
    var display = window.getComputedStyle(source).display;
    var box = owner.createElement('div');
    var names = copy.getAttributeNames();
    for (var a = 0; a < names.length; a++) {
      if (!Object.prototype.hasOwnProperty.call(THUMB_DROP_ATTRS, names[a])) box.setAttribute(names[a], copy.getAttribute(names[a]) || '');
    }
    box.setAttribute('style', (copy.getAttribute('style') || '') + ';display:' +
      (display === 'inline' ? 'inline-block' : display) + ';width:' + rect.width + 'px!important;height:' +
      rect.height + 'px!important;box-sizing:border-box;background-color:' + THUMB_FILL + ';');
    return box;
  }

  /** An <img> standing for a source element (a canvas, a video's poster), at its size. */
  function exportImage(owner, source, copy, src) {
    var rect = source.getBoundingClientRect();
    var image = owner.createElement('img');
    var names = copy.getAttributeNames();
    for (var a = 0; a < names.length; a++) {
      if (!Object.prototype.hasOwnProperty.call(THUMB_DROP_ATTRS, names[a]) && names[a] !== 'width' &&
        names[a] !== 'height') image.setAttribute(names[a], copy.getAttribute(names[a]) || '');
    }
    image.setAttribute('src', src);
    image.setAttribute('style', (copy.getAttribute('style') || '') + ';width:' + rect.width +
      'px!important;height:' + rect.height + 'px!important;');
    return image;
  }

  /** Copy of the <body> for the export: live images, form values and canvases; no script. */
  function exportBody(target) {
    var body = document.body;
    var clone = inertClone(body);
    var owner = clone.ownerDocument || document;
    var sources = [body].concat(Array.prototype.slice.call(body.querySelectorAll('*')));
    var copies = [clone].concat(Array.prototype.slice.call(clone.querySelectorAll('*')));
    for (var i = 0; i < sources.length && i < copies.length; i++) {
      var source = sources[i];
      var copy = copies[i];
      // Inside an element already replaced (a box for a video): nothing left to do.
      if (copy !== clone && !clone.contains(copy)) continue;
      if (source === target) copy.setAttribute(EXPORT_TARGET, '');
      var names = copy.getAttributeNames();
      for (var a = 0; a < names.length; a++) {
        var value = copy.getAttribute(names[a]) || '';
        if (/^on/i.test(names[a]) || (/^(href|src|xlink:href|action|formaction)$/i.test(names[a]) &&
          /^\s*javascript:/i.test(value))) copy.removeAttribute(names[a]);
      }
      var tag = source.tagName;
      if (tag === 'IMG') {
        var current = source.currentSrc || source.getAttribute('src') || '';
        if (current) copy.setAttribute('src', current);
        copy.removeAttribute('srcset');
        copy.removeAttribute('sizes');
        var box = source.getBoundingClientRect();
        if (box.width && box.height) {
          copy.setAttribute('style', (copy.getAttribute('style') || '') + ';width:' + box.width +
            'px!important;height:' + box.height + 'px!important;');
        }
      } else if (tag === 'SOURCE' && source.parentElement && source.parentElement.tagName === 'PICTURE') {
        copy.parentNode.removeChild(copy);
      } else if (tag === 'CANVAS') {
        var data = '';
        try { data = source.toDataURL('image/png'); } catch (error) { data = ''; }
        copy.parentNode.replaceChild(data ? exportImage(owner, source, copy, data) : exportBox(owner, source, copy), copy);
      } else if (tag === 'VIDEO' && source.getAttribute('poster')) {
        copy.parentNode.replaceChild(exportImage(owner, source, copy, source.poster), copy);
      } else if (source.matches && source.matches(EXPORT_BOXES)) {
        copy.parentNode.replaceChild(exportBox(owner, source, copy), copy);
      } else if (tag === 'INPUT') {
        if (source.type === 'checkbox' || source.type === 'radio') {
          if (source.checked) copy.setAttribute('checked', ''); else copy.removeAttribute('checked');
        } else if (source.type !== 'file' && source.type !== 'password') {
          copy.setAttribute('value', source.value);
        }
      } else if (tag === 'TEXTAREA') {
        copy.textContent = source.value;
      }
    }
    var drop = clone.querySelectorAll('script, noscript, style, link, template, [' + BRIDGE + ']');
    for (var d = 0; d < drop.length; d++) if (drop[d].parentNode) drop[d].parentNode.removeChild(drop[d]);
    stripGuides(clone);
    stripLazy(clone);
    var tagged = clone.querySelectorAll('[' + NODE + '], [' + EDITING + ']');
    for (var t = 0; t < tagged.length; t++) {
      tagged[t].removeAttribute(NODE);
      tagged[t].removeAttribute(EDITING);
      tagged[t].removeAttribute('contenteditable');
    }
    clone.removeAttribute(NODE);
    return clone;
  }

  /** Waits (at most EXPORT_WAIT_MS) for the page's images and fonts. */
  function exportReady() {
    var images = Array.prototype.slice.call(document.images);
    var waits = [];
    images.forEach((image) => {
      // An image the bridge made lazy may be out of view and never load.
      if ((image.getAttribute(LAZY) || '').indexOf('loading') >= 0) image.loading = 'eager';
      if (!image.complete) {
        waits.push(new Promise((done) => {
          image.addEventListener('load', done, { once: true });
          image.addEventListener('error', done, { once: true });
        }));
      }
    });
    if (document.fonts && document.fonts.ready) waits.push(document.fonts.ready);
    return Promise.race([
      Promise.all(waits),
      new Promise((done) => setTimeout(done, EXPORT_WAIT_MS)),
    ]);
  }

  /**
   * The linked style sheets, which Chrome lays nothing out without: before them the page has no
   * height, and an image of it would be of an empty strip.
   */
  var SHEET_WAIT_MS = 1500;
  var sheetsPending = false;
  /** null when there is none to wait for. */
  function sheetsLoaded() {
    var waits = [];
    document.querySelectorAll('link[rel~="stylesheet"][href]').forEach((link) => {
      if (link.sheet || link.disabled || !mediaMatches(link.media)) return;
      waits.push(new Promise((done) => {
        link.addEventListener('load', done, { once: true });
        link.addEventListener('error', done, { once: true });
      }));
    });
    if (!waits.length) return null;
    return Promise.race([Promise.all(waits), new Promise((done) => setTimeout(done, SHEET_WAIT_MS))]);
  }

  /**
   * Waits for the page's style sheets, then at most 'ms' for its images and fonts; whether they all
   * came (or failed) in that time.
   */
  function pageSettled(ms) {
    return (sheetsLoaded() || Promise.resolve()).then(() => restSettled(ms));
  }

  function restSettled(ms) {
    var loaded = document.readyState === 'complete' ? Promise.resolve()
      : new Promise((done) => window.addEventListener('load', done, { once: true }));
    return Promise.race([
      loaded.then(exportReady).then(() => true),
      new Promise((done) => setTimeout(() => done(false), ms)),
    ]);
  }

  /**
   * Tells the host once the page has been drawn on screen: it keeps an image of the page over the
   * iframe until then, so neither a white frame nor a page without its photos and fonts shows.
   * Chrome runs no frames in an iframe out of view, so there it is told when it comes into view.
   */
  var PAINT_WAIT_MS = 1000;
  function tellPainted() {
    var tell = () => post('painted', { opaque: /^(#|rgb\()/.test(pageColor()) });
    if (typeof requestAnimationFrame !== 'function') { tell(); return; }
    var drawn = () => requestAnimationFrame(() => requestAnimationFrame(tell));
    var waits = [];
    if (document.readyState !== 'complete') {
      waits.push(new Promise((done) => window.addEventListener('load', done, { once: true })));
    }
    if (document.fonts && document.fonts.ready) waits.push(document.fonts.ready);
    if (document.images.length && typeof IntersectionObserver === 'function') {
      waits.push(new Promise((done) => {
        /* Only the images on screen: the others are lazy and may never load. */
        var observer = new IntersectionObserver((entries) => {
          observer.disconnect();
          Promise.all(entries.filter((entry) => entry.isIntersecting).map((entry) =>
            entry.target.decode ? entry.target.decode().catch(() => undefined) : undefined)).then(done);
        });
        Array.prototype.forEach.call(document.images, (image) => observer.observe(image));
      }));
    }
    requestAnimationFrame(() => {
      Promise.race([Promise.all(waits), new Promise((done) => setTimeout(done, PAINT_WAIT_MS))]).then(drawn);
    });
  }

  function exportSnapshotOf(command) {
    var target = null;
    if (typeof command.path === 'string') {
      target = byPath(command.path);
      if (!target || !isPageElement(target)) return Promise.reject(new Error('not_found'));
    }
    var animated = command.animated === true;
    var inTime = true;
    var waited = typeof command.settle === 'number'
      ? pageSettled(Math.max(0, Math.min(command.settle, EXPORT_WAIT_MS))).then((settled) => { inTime = settled; })
      : exportReady();
    return waited.then(() => withMotion(animated ? null : motionTime(command), (motion) => {
      var width = Math.max(1, Math.round(document.documentElement.clientWidth || window.innerWidth));
      var height = Math.max(1, Math.min(contentHeight(), EXPORT_MAX_HEIGHT));
      var rect = null;
      if (target && target !== document.body) {
        var box = target.getBoundingClientRect();
        var left = Math.max(0, Math.floor(box.left + window.scrollX));
        var top = Math.max(0, Math.floor(box.top + window.scrollY));
        var right = Math.min(width, Math.ceil(box.right + window.scrollX));
        var bottom = Math.min(height, Math.ceil(box.bottom + window.scrollY));
        if (right <= left || bottom <= top) throw new Error('empty');
        rect = { x: left, y: top, width: right - left, height: bottom - top };
      }
      var root = document.documentElement;
      var rootAttributes = '';
      var rootNames = root.getAttributeNames();
      for (var i = 0; i < rootNames.length; i++) {
        var rootName = rootNames[i];
        if (rootName === 'class' || rootName === 'xmlns' || rootName === NODE || /^on/i.test(rootName)) continue;
        rootAttributes += ' ' + rootName + '="' + escapeHtml(root.getAttribute(rootName) || '') + '"';
      }
      var css = exportCss();
      if (motion) css.push({ text: motion });
      var transparent = command.transparent === true;
      if (transparent) {
        // From <body> down only: in the export SVG these rules reach the <svg> and its
        // <foreignObject> too, and a hidden <foreignObject> draws nothing at all.
        var hide = rect
          ? 'body,body *:not([' + EXPORT_TARGET + ']):not([' + EXPORT_TARGET + '] *){visibility:hidden!important}' +
            '[' + EXPORT_TARGET + ']{visibility:visible!important}'
          : '';
        css.push({ text: 'html,body{background:transparent!important}' + hide });
      }
      var shown = (target || document.body).innerText || '';
      var chars = {};
      var text = '';
      for (var c = 0; c < shown.length && text.length < 4000; c++) {
        if (!chars[shown[c]]) { chars[shown[c]] = 1; text += shown[c]; }
      }
      return {
        width: width,
        height: height,
        viewportHeight: typeof CONFIG.viewportHeight === 'number' && CONFIG.viewportHeight > 0
          ? CONFIG.viewportHeight : window.innerHeight,
        css: css,
        body: new XMLSerializer().serializeToString(exportBody(target)),
        rootAttributes: rootAttributes,
        rootClass: ((root.getAttribute('class') || '') + ' ' + THUMB_ROOT).trim(),
        rootMarker: THUMB_ROOT,
        background: transparent ? '' : thumbnailBackground(),
        text: text,
        rect: rect,
        settled: inTime,
      };
    }, animated));
  }

  /** Removes outline marks from a copy (the root and its descendants). */
  function stripGuides(root) {
    var marked = root.querySelectorAll('[' + GUIDE + ']');
    for (var i = -1; i < marked.length; i++) {
      var element = i < 0 ? root : marked[i];
      for (var a = 0; a < GUIDE_ATTRS.length; a++) element.removeAttribute(GUIDE_ATTRS[a]);
    }
  }

  /** The page's HTML as the author wrote it, with nothing the bridge put in the document. */
  function serialize() {
    var clone = inertClone(document.documentElement);
    var bridges = clone.querySelectorAll('[' + BRIDGE + '], [' + BASE + ']');
    for (var i = 0; i < bridges.length; i++) bridges[i].parentNode.removeChild(bridges[i]);
    var metas = clone.querySelectorAll('meta[http-equiv]');
    for (var j = 0; j < metas.length; j++) {
      if (metas[j].getAttribute('http-equiv').toLowerCase() === 'content-security-policy' &&
        metas[j].getAttribute('content') === CONFIG.csp) {
        metas[j].parentNode.removeChild(metas[j]);
        break;
      }
    }
    var previewed = clone.querySelectorAll('[' + PREVIEW_ATTRS.join('],[') + ']');
    for (var q = 0; q < previewed.length; q++) {
      if (previewed[q].hasAttribute(PREVIEW + '-srcdoc')) previewed[q].removeAttribute('srcdoc');
      for (var r = 0; r < PREVIEW_ATTRS.length; r++) previewed[q].removeAttribute(PREVIEW_ATTRS[r]);
    }
    stripGuides(clone);
    stripLazy(clone);
    var tagged = clone.querySelectorAll('[' + NODE + ']');
    for (var k = 0; k < tagged.length; k++) tagged[k].removeAttribute(NODE);
    clone.removeAttribute(NODE);
    var edited = clone.querySelectorAll('[' + EDITING + ']');
    for (var m = 0; m < edited.length; m++) {
      edited[m].removeAttribute(EDITING);
      edited[m].removeAttribute('contenteditable');
    }
    var doctype = document.doctype;
    var head = doctype
      ? '<!DOCTYPE ' + doctype.name +
        (doctype.publicId ? ' PUBLIC "' + doctype.publicId + '"' : '') +
        (doctype.systemId ? (doctype.publicId ? '' : ' SYSTEM') + ' "' + doctype.systemId + '"' : '') +
        '>\n'
      : '';
    return head + clone.outerHTML;
  }

  /** Replaces vh with px in style sheet rules; keeps the original value for the descriptor. */
  function pinViewportUnits() {
    var height = CONFIG.viewportHeight;
    /* An invalid height would turn vh into NaN/0px; without it, rules stay as they are. */
    if (typeof height !== 'number' || !isFinite(height) || height <= 0) return;
    eachSheetRule((rule) => {
      var style = rule.style;
      for (var i = 0; i < style.length; i++) {
        var name = style[i];
        var value = style.getPropertyValue(name);
        if (!/\d(s|d|l)?vh\b/.test(value)) continue;
        if (pinnedValues) {
          var pinned = pinnedValues.get(style) || {};
          if (!pinned[name]) pinned[name] = value;
          pinnedValues.set(style, pinned);
        }
        style.setProperty(name, value.replace(/(-?\d*\.?\d+)(?:s|d|l)?vh\b/g, (_, amount) => (parseFloat(amount) * height / 100) + 'px'), style.getPropertyPriority(name));
      }
    });
  }

  /**
   * The body's own px 'min-height' (vh is pinned to px in canvas mode): a page centered in a
   * 'min-height: 100vh' body is as tall as the body, not as its content. A percentage follows the
   * iframe and would never let the artboard shrink, so it is ignored.
   */
  function bodyFloor(body, style) {
    var value = style.minHeight;
    if (!/px$/.test(value)) return 0;
    var min = parseFloat(value) || 0;
    if (!min) return 0;
    var extra =
      style.boxSizing === 'border-box'
        ? 0
        : (parseFloat(style.paddingTop) || 0) +
          (parseFloat(style.paddingBottom) || 0) +
          (parseFloat(style.borderTopWidth) || 0) +
          (parseFloat(style.borderBottomWidth) || 0);
    return body.offsetTop + min + extra + (parseFloat(style.marginBottom) || 0);
  }

  /**
   * Height of the content, not of the document: with html/body at 100% the scrollHeight is never
   * smaller than the iframe, and the artboard would not shrink after a section is removed.
   */
  function contentHeight() {
    var body = document.body;
    if (!body) return 0;
    var bottom = 0;
    for (var i = 0; i < body.children.length; i++) {
      var child = body.children[i];
      if (SKIP_TAGS[child.tagName]) continue;
      var position = window.getComputedStyle(child).position;
      if (position === 'fixed') continue;
      var rect = child.getBoundingClientRect();
      var margin = parseFloat(window.getComputedStyle(child).marginBottom) || 0;
      bottom = Math.max(bottom, rect.bottom + margin + window.scrollY);
    }
    var bodyStyle = window.getComputedStyle(body);
    bottom += (parseFloat(bodyStyle.paddingBottom) || 0) + (parseFloat(bodyStyle.marginBottom) || 0);
    bottom = Math.max(bottom, bodyFloor(body, bodyStyle));
    return Math.ceil(bottom || body.scrollHeight);
  }

  function measure() {
    if (measureQueued || !canvasMode || sheetsPending) return;
    measureQueued = true;
    var timer = 0;
    var run = () => {
      if (!measureQueued) return;
      measureQueued = false;
      clearTimeout(timer);
      var height = contentHeight();
      if (height !== lastHeight) {
        lastHeight = height;
        post('size', { height: height });
      }
    };
    /*
     * Chrome runs no frames (no rAF, no ResizeObserver) in an off-screen cross-origin iframe: an
     * artboard mounted out of view only sent 'ready' (height 0 before its sheets loaded) and stayed
     * at the minimum height. The timer measures even without frames; whichever comes first wins.
     */
    timer = setTimeout(run, 250);
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run);
  }

  /**
   * Scroll mode: scrolls (smoothly) to the element when it is out of view, leaving room at the top
   * for a selection toolbar and at the bottom for the host's toolbar, which sit over the page. An
   * element taller than the view: its top shows. On the canvas there is no scrolling (the host
   * moves its camera).
   */
  var REVEAL_TOP = 72;
  var REVEAL_BOTTOM = 96;
  function reveal(element) {
    if (!CONFIG.scroll || !element || !element.getBoundingClientRect) return;
    var rect = element.getBoundingClientRect();
    var view = window.innerHeight;
    var delta = 0;
    if (rect.top < REVEAL_TOP) delta = rect.top - REVEAL_TOP;
    else if (rect.bottom > view - REVEAL_BOTTOM) {
      delta = Math.min(rect.top - REVEAL_TOP, rect.bottom - (view - REVEAL_BOTTOM));
    }
    if (Math.abs(delta) >= 1) window.scrollBy({ top: delta, behavior: 'smooth' });
  }

  // One notice per frame: the host re-reads pins and outlines (inspect/locate) after scrolling.
  var scrollQueued = false;
  function postScroll() {
    if (scrollQueued) return;
    scrollQueued = true;
    var run = () => {
      scrollQueued = false;
      post('scroll', { y: window.scrollY });
    };
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(run); else setTimeout(run, 16);
  }

  function sendRects() {
    post('rects', {
      selected: selected && document.contains(selected) ? rectOf(selected) : null,
      hovered: hovered && document.contains(hovered) ? rectOf(hovered) : null,
    });
  }

  function setHovered(element) {
    if (element === hovered) return;
    hovered = element;
    post('hover', {
      node: element ? {
        nodeId: element.getAttribute(NODE) || '',
        tag: element.tagName.toLowerCase(),
        id: element.id || '',
        marker: markerOf(element),
        rect: rectOf(element),
      } : null,
    });
  }

  function reply(id, result) {
    result.id = id;
    post('result', result);
  }

  /** After a change: clean HTML, the selection again (its rectangle changed) and the tree. */
  function changed(id) {
    assignIds(document.body);
    lightenImages(document.body);
    ensureIconSheet();
    decorate();
    reply(id, {
      ok: true,
      html: serialize(),
      selection: selected && document.contains(selected) ? describe(selected, true) : null,
      tree: tree(),
    });
    lastHeight = -1;
    measure();
  }

  function selectElement(element, withHash) {
    selected = element && isPageElement(element) ? element : null;
    openOverlay(selected ? overlayOf(selected) : null);
    return selected ? describe(selected, withHash) : null;
  }

  /** Gets ready to keep keystrokes: focus comes to this window (the mousedown was cancelled). */
  function expectTyping(mode) {
    earlyTyping = { mode: mode, text: '', until: Date.now() + EARLY_TYPING_MS };
    try { window.focus(); } catch (error) { /* without focus, keys keep going to the host */ }
  }

  /** Text in place of the edited field's selection, as if typed. */
  function insertTyped(text) {
    var done = false;
    try { done = document.execCommand('insertText', false, text); } catch (error) { done = false; }
    if (done) return;
    var selection = window.getSelection();
    if (!selection || !selection.rangeCount) return;
    var range = selection.getRangeAt(0);
    range.deleteContents();
    var node = document.createTextNode(text);
    range.insertNode(node);
    range.setStartAfter(node);
    range.collapse(true);
    selection.removeAllRanges();
    selection.addRange(range);
  }

  function finishEditing(commit) {
    if (!editing) return;
    var current = editing;
    editing = null;
    current.element.removeAttribute('contenteditable');
    current.element.removeAttribute(EDITING);
    if (!commit) current.element.innerHTML = current.original;
    if (commit && current.element.innerHTML !== current.original) {
      changed(current.id);
    } else {
      reply(current.id, { ok: true, selection: selectElement(current.element) });
    }
  }

  function startEditing(id, element) {
    if (lockedOf(element)) return reply(id, { ok: false, error: 'locked' });
    if (!canEditText(element)) return reply(id, { ok: false, error: 'not_text' });
    finishEditing(true);
    editing = { id: id, element: element, original: element.innerHTML };
    selected = element;
    element.setAttribute(EDITING, '');
    // plaintext-only: pasting and typing go in as plain text. A browser without it throws in the setter.
    var mode = 'plaintext-only';
    try { element.contentEditable = mode; } catch (error) { mode = 'true'; }
    element.setAttribute('contenteditable', mode);
    element.focus();
    var range = document.createRange();
    range.selectNodeContents(element);
    var selection = window.getSelection();
    if (selection) { selection.removeAllRanges(); selection.addRange(range); }
    // What the person already typed while the edit was opening replaces the selected text.
    var typed = earlyTyping && earlyTyping.mode === 'edit' && Date.now() < earlyTyping.until ? earlyTyping.text : '';
    earlyTyping = null;
    if (typed) insertTyped(typed);
  }

  function safeAttribute(name, value) {
    if (typeof name !== 'string' || !/^[a-zA-Z_:][-a-zA-Z0-9_:.]{0,60}$/.test(name)) return false;
    var lower = name.toLowerCase();
    if (lower.indexOf('on') === 0 || lower === NODE || lower === EDITING || lower === 'contenteditable') return false;
    if (value !== null && typeof value !== 'string') return false;
    if (value && /^(href|src|action|formaction|xlink:href)$/.test(lower) &&
      /^\s*(javascript|vbscript):/i.test(value)) return false;
    return true;
  }

  function applyDeclarations(element, declarations) {
    if (!declarations || typeof declarations !== 'object') return false;
    var names = Object.keys(declarations);
    for (var i = 0; i < names.length && i < 80; i++) {
      var name = names[i];
      if (!/^-{0,2}[a-zA-Z][a-zA-Z0-9-]{0,60}$/.test(name)) continue;
      var value = declarations[name];
      if (value === null || value === '') { element.style.removeProperty(name); continue; }
      if (typeof value !== 'string') continue;
      var important = /\s*!important\s*$/i.test(value);
      element.style.setProperty(name, value.replace(/\s*!important\s*$/i, ''), important ? 'important' : '');
    }
    if (!element.style.length) element.removeAttribute('style');
    return true;
  }

  function mobileClassOf(element) {
    for (var i = 0; i < element.classList.length; i++) {
      if (MOBILE_CLASS.test(element.classList[i])) return element.classList[i];
    }
    return null;
  }

  function newMobileClass() {
    var name;
    do { name = MOBILE_CLASS_PREFIX + Math.random().toString(36).slice(2, 8); }
    while (name.length < MOBILE_CLASS_PREFIX.length + 4 || document.querySelector('.' + name));
    return name;
  }

  /** Rules of the mobile <style> as { '.<prefix>r-x': { prop: 'value !important' } }, in order. */
  function readMobileModel() {
    var model = {};
    var style = document.getElementById(MOBILE_STYLE_ID);
    var rules = null;
    try { rules = style && style.sheet ? style.sheet.cssRules : null; } catch (error) { rules = null; }
    if (!rules) return model;
    for (var i = 0; i < rules.length; i++) {
      var inner = rules[i].cssRules;
      if (!inner) continue;
      for (var j = 0; j < inner.length; j++) {
        if (inner[j].style && MOBILE_CLASS.test((inner[j].selectorText || '').slice(1))) {
          model[inner[j].selectorText] = readDeclarations(inner[j].style);
        }
      }
    }
    return model;
  }

  /** Rewrites the mobile <style>; a rule whose class left the page goes with it. */
  function writeMobileModel(model) {
    var body = '';
    Object.keys(model).forEach((selector) => {
      var declarations = model[selector];
      var names = Object.keys(declarations);
      if (!names.length || !document.querySelector(selector)) return;
      body += '  ' + selector + ' { ' + names.map((name) => name + ': ' + declarations[name] + ';').join(' ') + ' }\n';
    });
    var style = document.getElementById(MOBILE_STYLE_ID);
    if (!body) {
      if (style) style.parentNode.removeChild(style);
      return;
    }
    if (!style) {
      style = document.createElement('style');
      style.id = MOBILE_STYLE_ID;
      (document.head || document.documentElement).appendChild(style);
    }
    style.textContent = '\n@media ' + MOBILE_MEDIA + ' {\n' + body + '}\n';
    pinViewportUnits();
  }

  function applyMobileDeclarations(element, declarations) {
    if (!declarations || typeof declarations !== 'object') return false;
    var model = readMobileModel();
    var name = mobileClassOf(element);
    if (!name) { name = newMobileClass(); element.classList.add(name); }
    var selector = '.' + name;
    var current = model[selector] || {};
    var names = Object.keys(declarations);
    for (var i = 0; i < names.length && i < 80; i++) {
      var property = names[i];
      if (!/^-{0,2}[a-zA-Z][a-zA-Z0-9-]{0,60}$/.test(property)) continue;
      var value = declarations[property];
      if (value === null || value === '') { delete current[property]; continue; }
      if (typeof value !== 'string' || /[;{}<]/.test(value)) continue;
      current[property] = value.replace(/\s*!important\s*$/i, '') + ' !important';
    }
    model[selector] = current;
    if (!Object.keys(current).length) {
      delete model[selector];
      element.classList.remove(name);
      if (!element.classList.length) element.removeAttribute('class');
    }
    writeMobileModel(model);
    return true;
  }

  /** A copy (duplicate) gets mobile classes of its own, with the same rules. */
  function forkMobileClasses(root) {
    var model = readMobileModel();
    var changed = false;
    var all = [root].concat(Array.prototype.slice.call(root.querySelectorAll('[class]')));
    for (var i = 0; i < all.length; i++) {
      var name = mobileClassOf(all[i]);
      if (!name) continue;
      var fresh = newMobileClass();
      all[i].classList.replace(name, fresh);
      if (model['.' + name]) {
        model['.' + fresh] = JSON.parse(JSON.stringify(model['.' + name]));
        changed = true;
      }
    }
    if (changed) writeMobileModel(model);
  }

  /** A Google Fonts sheet the page does not load yet: a <link> in the <head>. */
  function ensureFont(href) {
    if (typeof href !== 'string' || !FONT_HREF.test(href)) return;
    var family = /family=([^&:]+)/.exec(href);
    var key = family ? 'family=' + family[1] : href;
    var links = document.querySelectorAll('link[href], style');
    for (var i = 0; i < links.length; i++) {
      var source = links[i].tagName === 'LINK' ? links[i].getAttribute('href') : links[i].textContent;
      if (source && source.indexOf(key) >= 0) return;
    }
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    (document.head || document.documentElement).appendChild(link);
  }

  /**
   * A font picked for a text applies to its inline runs too. Base CSS often declares a font on
   * 'span' (and authors style the highlighted word of a heading): without this, changing the font
   * of "Load <span>fast</span>" changed only half of the heading. Only a run that would not
   * inherit the new font gets 'font-family: inherit'.
   */
  function inheritFontInRuns(element, mobile) {
    var family = window.getComputedStyle(element).fontFamily;
    var runs = element.querySelectorAll('*');
    for (var i = 0; i < runs.length && i < 200; i++) {
      var run = runs[i];
      if (!INLINE_TAGS[run.tagName.toUpperCase()]) continue;
      if (window.getComputedStyle(run).fontFamily === family) continue;
      if (mobile) applyMobileDeclarations(run, { 'font-family': 'inherit' });
      else run.style.setProperty('font-family', 'inherit');
    }
  }

  function randomSuffix() {
    return Math.random().toString(36).slice(2, 10).padEnd(8, '0');
  }

  /**
   * A copy of an element with ids of its own. A repeated 'id' breaks anchors and anything that
   * finds elements by id (scripts, analytics, form labels); attributes matching the config's
   * 'regenerateOnDuplicate' (per-instance keys of your components) get a fresh random value too.
   * 'for'/'aria-*' in the copy that pointed to one of its ids follow the new id.
   */
  function forkUniqueIds(root) {
    var all = [root].concat(Array.prototype.slice.call(root.querySelectorAll('*')));
    // No prototype: ids come from the HTML, and 'constructor' or '__proto__' must not find anything.
    var renamed = Object.create(null);
    for (var i = 0; i < all.length; i++) {
      var element = all[i];
      var id = element.getAttribute('id');
      if (id) {
        var base = id.replace(/-[a-z0-9]{6,12}$/i, '');
        var next = base + '-' + randomSuffix();
        while (document.getElementById(next)) next = base + '-' + randomSuffix();
        renamed[id] = next;
        element.setAttribute('id', next);
      }
      if (!REGENERATE) continue;
      var names = element.getAttributeNames();
      for (var j = 0; j < names.length; j++) {
        var name = names[j];
        if (name !== 'id' && !isBridgeAttribute(name) && REGENERATE.test(name)) {
          element.setAttribute(name, randomSuffix());
        }
      }
    }
    var REFS = ['for', 'aria-labelledby', 'aria-describedby', 'aria-controls'];
    for (var k = 0; k < all.length; k++) {
      for (var r = 0; r < REFS.length; r++) {
        var value = all[k].getAttribute(REFS[r]);
        if (!value) continue;
        var mapped = value.split(/\s+/).map((part) => renamed[part] || part).join(' ');
        if (mapped !== value) all[k].setAttribute(REFS[r], mapped);
      }
    }
  }

  function stripIds(fragment) {
    var tagged = fragment.querySelectorAll('[' + NODE + ']');
    for (var i = 0; i < tagged.length; i++) tagged[i].removeAttribute(NODE);
  }

  function rootVariables() {
    var names = {};
    eachSheetRule((rule) => {
      if (!/(^|,)\s*(:root|html)\s*(,|$)/.test(rule.selectorText)) return;
      for (var i = 0; i < rule.style.length; i++) {
        if (rule.style[i].indexOf('--') === 0) names[rule.style[i]] = 1;
      }
    });
    var inline = document.documentElement.style;
    for (var j = 0; j < inline.length; j++) if (inline[j].indexOf('--') === 0) names[inline[j]] = 1;
    var computed = window.getComputedStyle(document.documentElement);
    var out = {};
    Object.keys(names).slice(0, 100).forEach((name) => {
      out[name] = computed.getPropertyValue(name).trim();
    });
    return out;
  }

  /**
   * A simple element added by hand, relative to the selection: a section goes after the selected
   * element's section (a child of <body>); anything else goes inside the selection when it takes
   * blocks, otherwise right after it. With no selection, at the end of the last section (or of the
   * <body>). The HTML comes from the host.
   */
  function insertElement(id, command) {
    if (typeof command.html !== 'string' || command.html.length > (CONFIG.maxInsertHtml || 4000)) {
      return reply(id, { ok: false, error: 'invalid' });
    }
    var template = document.createElement('template');
    template.innerHTML = command.html;
    stripIds(template.content);
    var created = template.content.firstElementChild;
    if (!created || !document.body) return reply(id, { ok: false, error: 'invalid' });
    if (command.targetId) {
      var target = byId(command.targetId);
      var position = command.position;
      if (!target || !isPageElement(target) ||
        (position !== 'before' && position !== 'after' && position !== 'inside') ||
        (target === document.body && position !== 'inside') ||
        (position === 'inside' ? lockedOf(target) || atomicOf(target) : lockedOf(target.parentElement)) ||
        insideAtomic(target)) {
        return reply(id, { ok: false, error: 'invalid' });
      }
      if (position === 'inside') target.appendChild(created);
      else target.parentNode.insertBefore(created, position === 'before' ? target : target.nextSibling);
      selected = created;
      return changed(id);
    }
    var anchor = command.nodeId ? byId(command.nodeId) : null;
    if (anchor && !isPageElement(anchor)) anchor = null;
    // Nothing goes into a locked block: the new element goes after it.
    var lockedAnchor = anchor ? lockedOf(anchor) : null;
    if (lockedAnchor && lockedAnchor !== document.body && command.placement !== 'section') {
      lockedAnchor.parentNode.insertBefore(created, lockedAnchor.nextSibling);
      selected = created;
      return changed(id);
    }
    if (command.placement === 'section') {
      var top = anchor;
      while (top && top.parentElement && top.parentElement !== document.body) top = top.parentElement;
      if (top && top !== document.body) top.parentNode.insertBefore(created, top.nextSibling);
      else document.body.appendChild(created);
    } else if (anchor && anchor !== document.body) {
      if (canContain(anchor)) anchor.appendChild(created);
      else anchor.parentNode.insertBefore(created, anchor.nextSibling);
    } else {
      var last = null;
      for (var i = document.body.children.length - 1; i >= 0 && !last; i--) {
        var candidate = document.body.children[i];
        if (!SKIP_TAGS[candidate.tagName] && canContain(candidate)) last = candidate;
      }
      (last || document.body).appendChild(created);
    }
    // A block that is only the wrapper of an atomic component: the selection goes to the
    // component, which is the one with a panel and a preview.
    var only = created.children.length === 1 ? created.children[0] : null;
    selected = ATOMIC && only && !created.matches(ATOMIC) && only.matches(ATOMIC) ? only : created;
    return changed(id);
  }

  var SVG_NS = 'http://www.w3.org/2000/svg';
  var SKETCH_PATH = /^[MLQAZ0-9 .,-]+$/;
  var SKETCH_COLOR = /^(#[0-9a-fA-F]{3,8}|currentColor)$/;
  var SKETCH_LIMIT = 100000;

  function sketchNumber(value, min) {
    return typeof value === 'number' && isFinite(value) && value >= min && Math.abs(value) <= SKETCH_LIMIT;
  }

  function round1(value) {
    var rounded = Math.round(value * 10) / 10;
    return rounded === 0 ? 0 : rounded;
  }

  /*
   * The corner (page px) that an absolute child of the body counts left/top from: the body or the
   * html when one of them is positioned or transformed, otherwise the page origin.
   */
  function sketchOrigin() {
    var holders = [document.body, document.documentElement];
    for (var i = 0; i < holders.length; i++) {
      var style = window.getComputedStyle(holders[i]);
      if (style.position !== 'static' || (style.transform && style.transform !== 'none')) {
        var rect = holders[i].getBoundingClientRect();
        return {
          x: rect.left + window.scrollX + holders[i].clientLeft,
          y: rect.top + window.scrollY + holders[i].clientTop,
        };
      }
    }
    return { x: 0, y: 0 };
  }

  /*
   * Places the sketch over the page box (page px): its viewBox is that box, so the paths keep page
   * coordinates and growing the box never rewrites them. Then, with real layout, it measures where
   * the svg landed and corrects what the origin guess missed (a filter or contain on the body).
   */
  function placeSketch(svg, box) {
    var origin = sketchOrigin();
    var place = (left, top) => {
      svg.setAttribute('style', 'position:absolute;left:' + round1(left) + 'px;top:' + round1(top) +
        'px;width:' + round1(box.width) + 'px;height:' + round1(box.height) +
        'px;overflow:visible;pointer-events:none;z-index:2147483000');
    };
    var left = box.x - origin.x;
    var top = box.y - origin.y;
    place(left, top);
    svg.setAttribute('viewBox', round1(box.x) + ' ' + round1(box.y) + ' ' + round1(box.width) + ' ' + round1(box.height));
    var landed = svg.getBoundingClientRect();
    if (landed.width > 0 && landed.height > 0) {
      var dx = box.x - (landed.left + window.scrollX);
      var dy = box.y - (landed.top + window.scrollY);
      if (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5) place(left + dx, top + dy);
    }
  }

  function sketchBox(svg) {
    var parts = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (parts.length !== 4 || !sketchNumber(parts[0], -SKETCH_LIMIT) || !sketchNumber(parts[1], -SKETCH_LIMIT) ||
      !sketchNumber(parts[2], 0) || !sketchNumber(parts[3], 0)) return null;
    return { x: parts[0], y: parts[1], width: parts[2], height: parts[3] };
  }

  /*
   * A free-hand stroke from the draw tool: appended to the last sketch directly under the body
   * (growing its box), or to a new one at the end of the body.
   */
  function appendSketchStroke(id, command) {
    var box = command.box;
    if (!document.body || typeof command.path !== 'string' || command.path.length > 40000 ||
      !SKETCH_PATH.test(command.path) || typeof command.color !== 'string' ||
      !SKETCH_COLOR.test(command.color) || !box || !sketchNumber(box.x, -SKETCH_LIMIT) ||
      !sketchNumber(box.y, -SKETCH_LIMIT) || !sketchNumber(box.width, 0) || !sketchNumber(box.height, 0)) {
      return reply(id, { ok: false, error: 'invalid' });
    }
    if (lockedOf(document.body)) return reply(id, { ok: false, error: 'locked' });
    var sketch = null;
    if (command.newSketch !== true) {
      for (var i = document.body.children.length - 1; i >= 0 && !sketch; i--) {
        var child = document.body.children[i];
        if (child.namespaceURI === SVG_NS && child.getAttribute('data-component') === 'sketch' && sketchBox(child)) {
          sketch = child;
        }
      }
    }
    var next = { x: box.x, y: box.y, width: box.width, height: box.height };
    if (sketch) {
      var current = sketchBox(sketch);
      var right = Math.max(current.x + current.width, box.x + box.width);
      var bottom = Math.max(current.y + current.height, box.y + box.height);
      next.x = Math.min(current.x, box.x);
      next.y = Math.min(current.y, box.y);
      next.width = right - next.x;
      next.height = bottom - next.y;
    } else {
      sketch = document.createElementNS(SVG_NS, 'svg');
      sketch.setAttribute('data-component', 'sketch');
      sketch.setAttribute('xmlns', SVG_NS);
      sketch.setAttribute('aria-hidden', 'true');
      document.body.appendChild(sketch);
    }
    var path = document.createElementNS(SVG_NS, 'path');
    path.setAttribute('d', command.path);
    path.setAttribute('fill', command.color);
    sketch.appendChild(path);
    placeSketch(sketch, next);
    return changed(id);
  }

  function run(id, command) {
    var element = command.nodeId ? byId(command.nodeId) : null;
    switch (command.type) {
      case 'select': {
        var selectTarget = element || (command.path !== undefined ? byPath(command.path) : null);
        var selectResult = selectElement(selectTarget, true);
        // A selection asked by the host (layers, a new element): in scroll mode the element may be
        // out of view, and the page scrolls to it.
        if (selectTarget) reveal(selectTarget);
        return reply(id, { ok: true, selection: selectResult });
      }
      case 'reveal': {
        var revealTarget = command.path !== undefined ? byPath(command.path) : null;
        if (!revealTarget || !isPageElement(revealTarget)) return reply(id, { ok: false, error: 'not_found' });
        reveal(revealTarget);
        return reply(id, { ok: true });
      }
      case 'highlight':
        setHovered(element);
        return reply(id, { ok: true });
      case 'tree':
        return reply(id, { ok: true, tree: tree() });
      case 'serialize':
        return reply(id, { ok: true, html: serialize() });
      case 'finishEdit':
        finishEditing(true);
        return reply(id, { ok: true });
      case 'setTool':
        tool = command.tool === 'pan' || command.tool === 'comment' || command.tool === 'insert'
          ? command.tool : 'select';
        insertKind = command.insert === 'section' ? 'section' : 'element';
        if (tool === 'pan' || tool === 'insert') setHovered(null);
        if (tool === 'comment' || tool === 'insert') finishEditing(true);
        if (tool !== 'insert') showInsertPoint(null);
        setCursor(tool === 'comment' ? CONFIG.commentCursor : tool === 'insert' ? 'crosshair' : null);
        applyGuideCss();
        return reply(id, { ok: true });
      case 'guides':
        guides = readGuides(command.guides);
        decorateGuides();
        lastHeight = -1;
        measure();
        sendRects();
        return reply(id, { ok: true });
      case 'textStyles':
        return reply(id, { ok: true, textStyles: textStyles() });
      case 'previews':
        previewSpecs = Object.create(null);
        if (command.previews && typeof command.previews === 'object') {
          Object.keys(command.previews).slice(0, 60).forEach((kind) => {
            var spec = command.previews[kind];
            if (spec && typeof spec === 'object' && typeof spec.title === 'string') previewSpecs[kind] = spec;
          });
        }
        decorate();
        lastHeight = -1;
        measure();
        sendRects();
        return reply(id, { ok: true });
      case 'overlay': {
        if (!OVERLAY || !document.body) return reply(id, { ok: false, error: 'invalid' });
        if (command.open !== true) {
          if (selected && overlayOf(selected)) selected = null;
          openOverlay(null);
          return reply(id, { ok: true, selection: selected ? describe(selected) : null });
        }
        var from = command.nodeId ? byId(command.nodeId) : null;
        var overlayRoot = overlayOf(from) || document.body.querySelector(OVERLAY);
        if (!overlayRoot) return reply(id, { ok: false, error: 'not_found' });
        // Selects the popup's box (the first descendant with more than one child), not the backdrop.
        var focus = overlayRoot;
        while (focus.children.length === 1 && !SKIP_TAGS[focus.children[0].tagName]) focus = focus.children[0];
        return reply(id, { ok: true, selection: selectElement(focus) });
      }
      case 'motion':
        return reply(id, { ok: true, motion: motionOf(command) });
      case 'getRootVariables':
        return reply(id, { ok: true, variables: rootVariables() });
      case 'snapshot': {
        if (!element) return reply(id, { ok: false, error: 'not_found' });
        var snapshot = withMotion(null, (motion) => snapshotOf(element, motion));
        return snapshot ? reply(id, { ok: true, snapshot: snapshot }) : reply(id, { ok: false, error: 'too_large' });
      }
      case 'thumbnail': {
        /* One at a time: the host waits for the previous one, and two copies of the page only cost memory. */
        if (thumbnailBusy || editing || dragging) return reply(id, { ok: false, error: 'busy' });
        var pending;
        /* settle: the page's images and fonts first (a capture), so its height is the final one. */
        try {
          var draw = () => withMotion(motionTime(command), (motion) => thumbnailOf(command, motion));
          pending = typeof command.settle === 'number'
            ? pageSettled(Math.max(0, Math.min(command.settle, EXPORT_WAIT_MS))).then((settled) =>
              draw().then((thumbnail) => { thumbnail.settled = settled; return thumbnail; }))
            : command.settle ? exportReady().then(draw) : draw();
        } catch (error) { pending = Promise.reject(error); }
        thumbnailBusy = true;
        pending.then((thumbnail) => {
          thumbnailBusy = false;
          reply(id, { ok: true, thumbnail: thumbnail });
        }, (error) => {
          thumbnailBusy = false;
          reply(id, { ok: false, error: error && error.message ? error.message : 'render_failed' });
        });
        return;
      }
      case 'exportSnapshot': {
        if (exportBusy || editing || dragging) return reply(id, { ok: false, error: 'busy' });
        var exporting;
        try { exporting = exportSnapshotOf(command); } catch (error) { exporting = Promise.reject(error); }
        exportBusy = true;
        exporting.then((exportSnapshot) => {
          exportBusy = false;
          reply(id, { ok: true, exportSnapshot: exportSnapshot });
        }, (error) => {
          exportBusy = false;
          reply(id, { ok: false, error: error && error.message ? error.message : 'failed' });
        });
        return;
      }
      case 'setRootVariable':
        if (typeof command.name !== 'string' || !/^--[a-zA-Z0-9_-]{1,60}$/.test(command.name) ||
          typeof command.value !== 'string') return reply(id, { ok: false, error: 'invalid' });
        document.documentElement.style.setProperty(command.name, command.value);
        if (command.preview === true) return reply(id, { ok: true });
        return changed(id);
      // Scroll mode: the artboard reloaded (undo, an agent changed it) and returns to its scroll.
      case 'tap': {
        var tapped = document.elementFromPoint(command.x, command.y);
        if (tapped) tapped.dispatchEvent(new MouseEvent('click', {
          bubbles: true, cancelable: true, view: window, clientX: command.x, clientY: command.y,
        }));
        return reply(id, { ok: true });
      }
      case 'scrollTo':
        if (typeof command.y === 'number' && isFinite(command.y)) window.scrollTo(0, Math.max(0, command.y));
        return reply(id, { ok: true });
      case 'inspect': {
        var inspected = byPath(command.path);
        return reply(id, inspected && isPageElement(inspected)
          ? { ok: true, node: describe(inspected) }
          : { ok: false, error: 'not_found' });
      }
      // Drag from a handle outside the iframe: the pointer lives in the host, which sends
      // coordinates already in page px; from here on it is the same drag as the mouse inside.
      case 'dragMove':
        if (!dragging || !dragging.active || typeof command.x !== 'number' || typeof command.y !== 'number' ||
          !isFinite(command.x) || !isFinite(command.y)) {
          return reply(id, { ok: false, error: 'invalid' });
        }
        dragTo(command.x, command.y);
        return reply(id, { ok: true });
      case 'dragEnd':
        endDrag(command.commit === true);
        suppressClick = false;
        return reply(id, { ok: true });
      case 'locate': {
        // Where the commented elements are (pins): by path when the tag matches; otherwise (the
        // element moved) the first one with the same tag and the same text start.
        var located = {};
        var anchors = Array.isArray(command.anchors) ? command.anchors.slice(0, 300) : [];
        for (var p = 0; p < anchors.length; p++) {
          var anchor = anchors[p];
          if (!anchor || typeof anchor.path !== 'string' || typeof anchor.tag !== 'string') continue;
          var found = byPath(anchor.path);
          if (!found || !isPageElement(found) || found.tagName.toLowerCase() !== anchor.tag) {
            found = null;
            var text = typeof anchor.text === 'string' ? anchor.text.slice(0, 40) : '';
            var candidates = text && /^[a-z][a-z0-9-]{0,39}$/.test(anchor.tag)
              ? document.body.getElementsByTagName(anchor.tag) : [];
            for (var c = 0; c < candidates.length && !found; c++) {
              if (shortText(candidates[c], 160).indexOf(text) === 0) found = candidates[c];
            }
          }
          if (found) located[anchor.path] = { tag: found.tagName.toLowerCase(), rect: rectOf(found) };
        }
        return reply(id, { ok: true, located: located });
      }
      case 'insert':
        return insertElement(id, command);
      case 'appendSketchStroke':
        return appendSketchStroke(id, command);
      case 'corners':
        return reply(id, { ok: true, corners: withMotion(null, looseCorners) });
      case 'measure': {
        var measured = byId(command.nodeId);
        if (!measured || !isPageElement(measured) || measured === document.body) {
          return reply(id, { ok: false, error: 'not_found' });
        }
        var holder = measured.parentElement;
        var parentInfo = null;
        if (holder) {
          var box = rectOf(holder);
          var holderStyle = window.getComputedStyle(holder);
          var left = (parseFloat(holderStyle.borderLeftWidth) || 0) + (parseFloat(holderStyle.paddingLeft) || 0);
          var top = (parseFloat(holderStyle.borderTopWidth) || 0) + (parseFloat(holderStyle.paddingTop) || 0);
          parentInfo = {
            rect: { x: box.x + left, y: box.y + top, width: holder.clientWidth -
              (parseFloat(holderStyle.paddingLeft) || 0) - (parseFloat(holderStyle.paddingRight) || 0),
              height: holder.clientHeight -
              (parseFloat(holderStyle.paddingTop) || 0) - (parseFloat(holderStyle.paddingBottom) || 0) },
            display: holderStyle.display,
          };
        }
        var siblings = [];
        var kids = holder ? holder.children : [];
        for (var s = 0; s < kids.length && siblings.length < 40; s++) {
          if (kids[s] !== measured && !SKIP_TAGS[kids[s].tagName]) siblings.push(rectOf(kids[s]));
        }
        var natural = measured.tagName === 'IMG' && measured.naturalWidth && measured.naturalHeight
          ? { width: measured.naturalWidth, height: measured.naturalHeight } : null;
        return reply(id, { ok: true, measure: { parent: parentInfo, siblings: siblings, natural: natural } });
      }
    }
    if (!element || !isPageElement(element)) return reply(id, { ok: false, error: 'not_found' });
    // Locked: only the lock attribute itself may change (and editText answers 'locked' on its own).
    if (lockedOf(element) && command.type !== 'editText' &&
      !(command.type === 'setAttribute' && command.name === LOCKED)) {
      return reply(id, { ok: false, error: 'locked' });
    }
    if (insideAtomic(element) || (command.type === 'editText' && atomicOf(element))) {
      return reply(id, { ok: false, error: 'atomic' });
    }
    switch (command.type) {
      case 'editText':
        return startEditing(id, element);
      case 'dragStart': {
        if (element === document.body || editing) return reply(id, { ok: false, error: 'invalid' });
        endDrag(false);
        var box = rectOf(element);
        dragging = { element: element, x: box.x + box.width, y: box.y, active: true, drop: null };
        if (typeof command.x === 'number' && typeof command.y === 'number' &&
          isFinite(command.x) && isFinite(command.y)) {
          dragging.x = command.x;
          dragging.y = command.y;
        }
        if (command.free === true) startFree(dragging);
        applyGuideCss();
        setHovered(null);
        return reply(id, { ok: true, selection: selectElement(element) });
      }
      case 'applyStyle': {
        var applied = command.scope === 'mobile'
          ? applyMobileDeclarations(element, command.declarations)
          : applyDeclarations(element, command.declarations);
        if (!applied) return reply(id, { ok: false, error: 'invalid' });
        if (command.fontHref) ensureFont(command.fontHref);
        if (command.declarations && typeof command.declarations['font-family'] === 'string' &&
          command.declarations['font-family']) {
          inheritFontInRuns(element, command.scope === 'mobile');
        }
        if (command.preview === true) return reply(id, { ok: true, selection: selectElement(element) });
        return changed(id);
      }
      case 'setText': {
        if (typeof command.text !== 'string' || (element.children.length && !canEditText(element))) {
          return reply(id, { ok: false, error: 'not_text' });
        }
        // A button with its text in a single <span>: the text changes inside it and the span's style stays.
        var holder = element;
        while (holder.children.length === 1 && holder.childNodes.length === 1) holder = holder.children[0];
        holder.textContent = command.text;
        return changed(id);
      }
      case 'setAttributes': {
        var patch = command.attributes;
        if (!patch || typeof patch !== 'object') return reply(id, { ok: false, error: 'invalid' });
        var names = Object.keys(patch).slice(0, 40);
        for (var a = 0; a < names.length; a++) {
          if (!safeAttribute(names[a], patch[names[a]]) || isBridgeAttribute(names[a])) {
            return reply(id, { ok: false, error: 'invalid' });
          }
        }
        for (var b = 0; b < names.length; b++) {
          releaseLazy(element, names[b]);
          if (patch[names[b]] === null) element.removeAttribute(names[b]);
          else element.setAttribute(names[b], patch[names[b]]);
        }
        return changed(id);
      }
      case 'setAttribute':
        if (!safeAttribute(command.name, command.value) || isBridgeAttribute(command.name)) {
          return reply(id, { ok: false, error: 'invalid' });
        }
        releaseLazy(element, command.name);
        if (command.value === null) element.removeAttribute(command.name);
        else element.setAttribute(command.name, command.value);
        return changed(id);
      case 'setHidden':
        if (command.hidden) element.style.setProperty('display', 'none');
        else element.style.removeProperty('display');
        if (!element.style.length) element.removeAttribute('style');
        return changed(id);
      case 'remove': {
        if (element === document.body) return reply(id, { ok: false, error: 'invalid' });
        var parent = element.parentElement;
        element.parentNode.removeChild(element);
        selected = parent && isPageElement(parent) ? parent : null;
        if (document.getElementById(MOBILE_STYLE_ID)) writeMobileModel(readMobileModel());
        return changed(id);
      }
      case 'duplicate': {
        if (element === document.body) return reply(id, { ok: false, error: 'invalid' });
        var copy = element.cloneNode(true);
        copy.removeAttribute(NODE);
        stripIds(copy);
        forkUniqueIds(copy);
        element.parentNode.insertBefore(copy, element.nextSibling);
        forkMobileClasses(copy);
        selected = copy;
        return changed(id);
      }
      case 'move': {
        if (element === document.body) return reply(id, { ok: false, error: 'invalid' });
        if (command.direction === 'up' || command.direction === 'down') {
          var sibling = command.direction === 'up' ? element.previousElementSibling : element.nextElementSibling;
          if (!sibling) return reply(id, { ok: false, error: 'invalid' });
          element.parentNode.insertBefore(element, command.direction === 'up' ? sibling : sibling.nextSibling);
          return changed(id);
        }
        var target = byId(command.targetId);
        if (!target || !isPageElement(target) || element.contains(target) ||
          (lockedOf(target) && (command.position === 'inside' || lockedOf(target) !== target)) ||
          insideAtomic(target) || (command.position === 'inside' && atomicOf(target)) ||
          (target === document.body && command.position !== 'inside')) {
          return reply(id, { ok: false, error: 'invalid' });
        }
        if (command.position === 'before') target.parentNode.insertBefore(element, target);
        else if (command.position === 'after') target.parentNode.insertBefore(element, target.nextSibling);
        else if (command.position === 'inside') target.appendChild(element);
        else return reply(id, { ok: false, error: 'invalid' });
        return changed(id);
      }
      case 'replace': {
        if (element === document.body || typeof command.html !== 'string') return reply(id, { ok: false, error: 'invalid' });
        var template = document.createElement('template');
        template.innerHTML = command.html;
        stripIds(template.content);
        var first = template.content.firstElementChild;
        element.parentNode.replaceChild(template.content, element);
        selected = first;
        if (document.getElementById(MOBILE_STYLE_ID)) writeMobileModel(readMobileModel());
        return changed(id);
      }
    }
    return reply(id, { ok: false, error: 'invalid' });
  }

  /** Takes blocks: not media, a field, a text (heading, paragraph, button) or inline. */
  function canContain(element) {
    var tag = element.tagName.toUpperCase();
    if (element === document.body) return true;
    if (NO_TEXT_EDIT[tag] || INLINE_TAGS[tag] || tag === 'BUTTON') return false;
    return !canEditText(element);
  }

  function rowAxis(element) {
    var style = window.getComputedStyle(element);
    if (/grid/.test(style.display)) return true;
    return /flex/.test(style.display) && style.flexDirection.indexOf('row') === 0;
  }

  /** A thin line on the rectangle's edge: vertical in a row layout, horizontal otherwise. */
  function edgeLine(rect, horizontal, after) {
    return horizontal
      ? { x: after ? rect.x + rect.width - 1 : rect.x - 1, y: rect.y, width: 2, height: rect.height }
      : { x: rect.x, y: after ? rect.y + rect.height - 1 : rect.y - 1, width: rect.width, height: 2 };
  }

  /** Out of the flow (positioned decoration): neither a drop target nor a neighbour. */
  function outOfFlow(element) {
    if (element === document.body) return false;
    var position = window.getComputedStyle(element).position;
    return position === 'absolute' || position === 'fixed';
  }

  function flowChildren(element) {
    var children = [];
    for (var i = 0; i < element.children.length; i++) {
      var child = element.children[i];
      if (!SKIP_TAGS[child.tagName] && child !== movingElement() && !outOfFlow(child) &&
        child.style.display !== 'none') children.push(child);
    }
    return children;
  }

  /**
   * Where the dragged element would land with the pointer at (x, y), always in the flow: before or
   * after a sibling, or inside a block, like Figma's auto layout. Never 'position: absolute'. Two
   * guards keep it from leaving the column: the before/after band of a block that takes children
   * is narrow (up to 12 px from the edge, not 25% of a whole section), and a block whose only child
   * is another block (section > container > column) passes the turn to it.
   */
  function dropAt(x, y) {
    var moving = movingElement();
    var element = document.elementFromPoint(x, y);
    while (element && (!isPageElement(element) || (moving && moving.contains(element)) ||
      outOfFlow(element))) {
      element = element.parentElement;
    }
    // Outside the content (an empty page, or below the last element: the point hits <html>).
    if (!element) return endPoint();
    // A locked block: nothing goes in, only before or after the whole block.
    var locked = outerLocked(element) || atomicOf(element);
    if (locked) element = locked;
    var rect = rectOf(element);
    var parent = element.parentElement;
    var horizontal = parent && parent !== document.documentElement ? rowAxis(parent) : false;
    var ratio = horizontal ? (x - rect.x) / (rect.width || 1) : (y - rect.y) / (rect.height || 1);
    var size = horizontal ? rect.width : rect.height;
    var band = Math.min(0.25, 12 / (size || 1));
    var inside = element === document.body ||
      (!locked && canContain(element) && ratio > band && ratio < 1 - band);
    if (!inside) {
      return { target: element, position: ratio < 0.5 ? 'before' : 'after',
        indicator: edgeLine(rect, horizontal, ratio >= 0.5), kind: 'line' };
    }
    var children = flowChildren(element);
    while (children.length === 1 && canContain(children[0]) && !canEditText(children[0]) &&
      !lockedOf(children[0]) && !atomicOf(children[0])) {
      element = children[0];
      children = flowChildren(element);
    }
    if (!children.length) {
      return { target: element, position: 'inside', indicator: rectOf(element), kind: 'box' };
    }
    var row = rowAxis(element);
    for (var j = 0; j < children.length; j++) {
      var box = rectOf(children[j]);
      var middle = row ? box.x + box.width / 2 : box.y + box.height / 2;
      if ((row ? x : y) < middle) {
        return { target: children[j], position: 'before', indicator: edgeLine(box, row, false), kind: 'line' };
      }
    }
    var last = children[children.length - 1];
    return { target: last, position: 'after', indicator: edgeLine(rectOf(last), row, true), kind: 'line' };
  }

  /**
   * End of the page, for a point that hits no element: inside the last section (going down through
   * single-child blocks, like dropAt), at its end; with no sections, at the end of their container
   * (the <body> on an empty page). A locked section, or one that takes no children: after it.
   */
  function endPoint() {
    var container = sectionContainer();
    var children = flowChildren(container);
    if (!children.length) {
      return { target: container, position: 'inside', indicator: rectOf(container), kind: 'box' };
    }
    var element = children[children.length - 1];
    if (lockedOf(element) || atomicOf(element) || !canContain(element) || canEditText(element)) {
      return { target: element, position: 'after', indicator: edgeLine(rectOf(element), false, true), kind: 'line' };
    }
    var inner = flowChildren(element);
    while (inner.length === 1 && canContain(inner[0]) && !canEditText(inner[0]) &&
      !lockedOf(inner[0]) && !atomicOf(inner[0])) {
      element = inner[0];
      inner = flowChildren(element);
    }
    if (!inner.length) {
      return { target: element, position: 'inside', indicator: rectOf(element), kind: 'box' };
    }
    var last = inner[inner.length - 1];
    var row = rowAxis(element);
    return { target: last, position: 'after', indicator: edgeLine(rectOf(last), row, true), kind: 'line' };
  }

  /** The element being dragged (left out of the point computation); none while inserting. */
  function movingElement() {
    return dragging ? dragging.element : null;
  }

  /** The outermost locked element that contains this one (null if none). */
  function outerLocked(element) {
    var found = null;
    var current = lockedOf(element);
    while (current && current !== document.body) {
      found = current;
      current = current.parentElement ? lockedOf(current.parentElement) : null;
    }
    return found;
  }

  /** Where sections live: the parent of the first section, or the <body> itself. */
  function sectionContainer() {
    var first = SECTION ? document.body.querySelector(SECTION) : null;
    return first && first.parentElement && !lockedOf(first.parentElement) ? first.parentElement : document.body;
  }

  /** Point for a new section: before or after the section under the pointer, in their container. */
  function sectionPointAt(x, y) {
    var container = sectionContainer();
    var children = flowChildren(container);
    if (!children.length) {
      return { target: container, position: 'inside', indicator: rectOf(container), kind: 'box' };
    }
    var element = document.elementFromPoint(x, y);
    while (element && element.parentElement !== container) element = element.parentElement;
    if (!element || children.indexOf(element) < 0) {
      var last = children[children.length - 1];
      return { target: last, position: 'after', indicator: edgeLine(rectOf(last), false, true), kind: 'line' };
    }
    var rect = rectOf(element);
    var after = y >= rect.y + rect.height / 2;
    return { target: element, position: after ? 'after' : 'before',
      indicator: edgeLine(rect, false, after), kind: 'line' };
  }

  function showInsertPoint(point) {
    insertPoint = point;
    post('drag', {
      indicator: point ? point.indicator : null,
      kind: point ? point.kind : 'line',
    });
  }

  function insertPointAt(x, y) {
    return insertKind === 'section' ? sectionPointAt(x, y) : dropAt(x, y);
  }

  /** Confirms the insert at the point shown: the host answers with the 'insert' command. */
  function confirmInsert(x, y, keep) {
    var point = insertPointAt(x, y) || insertPoint;
    showInsertPoint(null);
    if (!point) return;
    post('insertAt', {
      targetId: point.target.getAttribute(NODE) || '',
      position: point.position,
      keep: keep === true,
    });
  }

  /**
   * Free position (opt-in: Alt/⌥ when the drag starts, or 'free' on dragStart): offsets the
   * element with 'position: relative' + left/top, so it keeps its place in the column and nothing
   * around it jumps. Snaps (within SNAP px) to the edges and centers of the parent and siblings,
   * and sends those guides for the host to draw. Only the DOM changes during the drag; on release
   * it sends 'freeDrop' and the host stores it with 'applyStyle', like everything else.
   */
  function startFree(state) {
    var element = state.element;
    var computed = window.getComputedStyle(element);
    state.free = {
      rect: rectOf(element),
      left: parseFloat(computed.left) || 0,
      top: parseFloat(computed.top) || 0,
      position: computed.position,
      inline: {
        position: element.style.getPropertyValue('position'),
        left: element.style.getPropertyValue('left'),
        top: element.style.getPropertyValue('top'),
      },
    };
  }

  function snapAxis(start, size, lines) {
    var points = [start, start + size / 2, start + size];
    var best = null;
    for (var i = 0; i < lines.length; i++) {
      for (var j = 0; j < points.length; j++) {
        var delta = lines[i] - points[j];
        if (Math.abs(delta) <= SNAP && (!best || Math.abs(delta) < Math.abs(best.delta))) {
          best = { delta: delta, line: lines[i] };
        }
      }
    }
    return best;
  }

  function freeDragTo(x, y) {
    var state = dragging.free;
    var element = dragging.element;
    var parent = element.parentElement || document.body;
    var boxes = [rectOf(parent)];
    var siblings = flowChildren(parent);
    for (var i = 0; i < siblings.length && i < 60; i++) boxes.push(rectOf(siblings[i]));
    var xs = [];
    var ys = [];
    for (var k = 0; k < boxes.length; k++) {
      var b = boxes[k];
      xs.push(b.x, b.x + b.width / 2, b.x + b.width);
      ys.push(b.y, b.y + b.height / 2, b.y + b.height);
    }
    var dx = x - dragging.x;
    var dy = y - dragging.y;
    var snapX = snapAxis(state.rect.x + dx, state.rect.width, xs);
    var snapY = snapAxis(state.rect.y + dy, state.rect.height, ys);
    if (snapX) dx += snapX.delta;
    if (snapY) dy += snapY.delta;
    var left = Math.round(state.left + dx);
    var top = Math.round(state.top + dy);
    if (state.position === 'static') element.style.setProperty('position', 'relative');
    element.style.setProperty('left', left + 'px');
    element.style.setProperty('top', top + 'px');
    state.result = { left: left + 'px', top: top + 'px' };
    var root = rectOf(document.body);
    var lines = [];
    if (snapX) lines.push({ x: snapX.line, y: root.y, width: 1, height: root.height });
    if (snapY) lines.push({ x: root.x, y: snapY.line, width: root.width, height: 1 });
    post('drag', { indicator: null, kind: 'line', guides: lines });
  }

  function restoreFree(current) {
    var inline = current.free.inline;
    var style = current.element.style;
    ['position', 'left', 'top'].forEach((name) => {
      if (inline[name]) style.setProperty(name, inline[name]);
      else style.removeProperty(name);
    });
    if (!style.length) current.element.removeAttribute('style');
  }

  /** One drag step with the pointer at page (x, y): in the flow or free. */
  function dragTo(x, y) {
    if (dragging.free) { freeDragTo(x, y); return; }
    dragging.drop = dropAt(x, y);
    post('drag', {
      indicator: dragging.drop ? dragging.drop.indicator : null,
      kind: dragging.drop ? dragging.drop.kind : 'line',
    });
  }

  function endDrag(commit) {
    var current = dragging;
    dragging = null;
    if (!current || !current.active) return;
    applyGuideCss();
    suppressClick = true;
    post('drag', { indicator: null, kind: 'line' });
    if (current.free) {
      var result = current.free.result;
      // When storing, the DOM stays as it is until the host's 'applyStyle' (same values).
      if (!commit || !result) restoreFree(current);
      if (commit && result) {
        post('freeDrop', {
          nodeId: current.element.getAttribute(NODE) || '',
          declarations: {
            position: current.free.position === 'static' ? 'relative' : current.free.position,
            left: result.left,
            top: result.top,
          },
        });
      }
      return;
    }
    var drop = current.drop;
    if (commit && drop) {
      post('drop', {
        nodeId: current.element.getAttribute(NODE) || '',
        targetId: drop.target.getAttribute(NODE) || '',
        position: drop.position,
      });
    }
  }

  window.addEventListener('message', (event) => {
    if (event.source !== parentWindow) return;
    var data = event.data;
    if (!data || data.__c4a !== 'command' || typeof data.id !== 'string' ||
      !data.command || typeof data.command.type !== 'string') return;
    try { run(data.id, data.command); } catch (error) { reply(data.id, { ok: false, error: 'failed' }); }
  });

  function forwardKey(event, phase) {
    post('key', {
      phase: phase, key: event.key, code: event.code,
      meta: event.metaKey, ctrl: event.ctrlKey, shift: event.shiftKey, alt: event.altKey,
    });
  }

  window.addEventListener('keydown', (event) => {
    if (editing) {
      // Escape leaves the edit keeping what was typed (as in Figma); the element stays selected.
      if (event.key === 'Escape') { event.preventDefault(); finishEditing(true); }
      else if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); finishEditing(true); }
      return;
    }
    if (dragging && event.key === 'Escape') {
      event.preventDefault();
      endDrag(false);
      return;
    }
    // Escape with a popup open on the canvas closes it (and the selection inside it).
    if (event.key === 'Escape' && canvasMode && tool === 'select' &&
      document.querySelector('[' + PREVIEW + '-open]')) {
      event.preventDefault();
      selectElement(null);
      post('select', { node: null });
      return;
    }
    if (earlyTyping && Date.now() >= earlyTyping.until) earlyTyping = null;
    if (earlyTyping && !event.isComposing && !event.metaKey && !event.ctrlKey && !event.altKey &&
      (event.key.length === 1 || (event.key === 'Backspace' && earlyTyping.mode === 'edit'))) {
      event.preventDefault();
      if (earlyTyping.mode === 'comment') {
        post('typed', { text: event.key });
      } else {
        earlyTyping.text = event.key === 'Backspace' ? earlyTyping.text.slice(0, -1) : earlyTyping.text + event.key;
      }
      return;
    }
    var modified = event.metaKey || event.ctrlKey;
    if (!canvasMode) {
      if (event.key === 'Escape') forwardKey(event, 'down');
      return;
    }
    if (event.key === ' ' || event.key === 'Delete' || event.key === 'Backspace' ||
      event.key === 'Enter' || event.key === 'Escape' || (modified && /^[zydZYD=+\-0]$/.test(event.key))) {
      event.preventDefault();
    }
    forwardKey(event, 'down');
  }, true);

  // keyup goes out even while a text is being edited: the space keydown may have left before the
  // edit opened ('editText' arrives later), and without the keyup the host's pan mode would stay
  // on. Releasing a key triggers no shortcut in the host.
  window.addEventListener('keyup', (event) => {
    if (canvasMode) forwardKey(event, 'up');
  }, true);

  if (canvasMode) {
    // In scroll mode (CONFIG.scroll) the wheel scrolls the document, as in a browser.
    if (!CONFIG.scroll) window.addEventListener('wheel', (event) => {
      event.preventDefault();
      post('wheel', {
        deltaX: event.deltaX, deltaY: event.deltaY,
        deltaMode: event.deltaMode, zoom: event.ctrlKey || event.metaKey, shift: event.shiftKey,
        x: event.clientX, y: event.clientY,
      });
    }, { passive: false });

    document.addEventListener('mousemove', (event) => {
      if (dragging) {
        // Released without the mouseup reaching us (outside the artboard, window switched): the
        // drag does not stay stuck to the pointer.
        if (event.buttons === 0) { endDrag(false); return; }
        if (!dragging.active) {
          if (Math.abs(event.clientX - dragging.x) + Math.abs(event.clientY - dragging.y) < 5) return;
          dragging.active = true;
          applyGuideCss();
          setHovered(null);
          if (selected !== dragging.element) {
            post('select', { node: selectElement(dragging.element, true) });
          }
          if (dragging.wantsFree) startFree(dragging);
        }
        dragTo(event.clientX, event.clientY);
        return;
      }
      if (tool === 'insert') { showInsertPoint(insertPointAt(event.clientX, event.clientY)); return; }
      if ((tool !== 'select' && tool !== 'comment') || editing) return;
      var target = pointTarget(event);
      var hoverTarget = isPageElement(target) && target !== document.body ? pickTarget(target) : null;
      setHovered(hoverTarget && hoverTarget !== document.body ? hoverTarget : null);
    }, true);
    document.addEventListener('mouseleave', () => {
      setHovered(null);
      if (tool === 'insert') showInsertPoint(null);
    });
    // An icon dragged from the host's toolbar: the host already set insert mode when it started.
    document.addEventListener('dragover', (event) => {
      if (tool !== 'insert') return;
      event.preventDefault();
      showInsertPoint(insertPointAt(event.clientX, event.clientY));
    }, true);
    document.addEventListener('dragleave', (event) => {
      if (tool === 'insert' && !event.relatedTarget) showInsertPoint(null);
    }, true);
    document.addEventListener('drop', (event) => {
      if (tool !== 'insert') return;
      event.preventDefault();
      confirmInsert(event.clientX, event.clientY, false);
    }, true);

    document.addEventListener('mousedown', (event) => {
      if (editing && editing.element.contains(event.target)) return;
      event.preventDefault();
      // Releasing outside the artboard generates no click here: the guard must not linger.
      suppressClick = false;
      if (editing || tool !== 'select' || event.button !== 0) return;
      var target = pointTarget(event);
      if (!isPageElement(target)) return;
      var element = selected && selected !== document.body && selected.contains(target) ? selected : pickTarget(target);
      if (element && element !== document.body && !lockedOf(element)) {
        dragging = { element: element, x: event.clientX, y: event.clientY, active: false, drop: null,
          wantsFree: event.altKey };
      }
    }, true);
    window.addEventListener('mouseup', () => { endDrag(true); }, true);
    window.addEventListener('blur', () => {
      endDrag(false);
      // Focus left (the host's comment composer opened): from here on the keys are its.
      if (earlyTyping && earlyTyping.mode === 'comment') earlyTyping = null;
    });

    document.addEventListener('click', (event) => {
      if (editing && editing.element.contains(event.target)) return;
      event.preventDefault();
      event.stopPropagation();
      // The click that ends a drag does not select what is under the pointer.
      if (suppressClick) { suppressClick = false; return; }
      if (editing) finishEditing(true);
      var target = pointTarget(event);
      if (tool === 'insert') {
        expectTyping('edit');
        confirmInsert(event.clientX, event.clientY, event.shiftKey);
        return;
      }
      if (tool === 'comment') {
        var picked = isPageElement(target) ? pickTarget(target) : null;
        if (picked && isPageElement(picked)) {
          expectTyping('comment');
          post('comment', { node: describe(picked) });
        }
        return;
      }
      if (tool !== 'select') return;
      if (!isPageElement(target)) return;
      var chosen = pickTarget(target);
      post('select', { node: selectElement(chosen, true) });
      var previewAction = previewActionOf(event);
      if (previewAction && chosen && chosen.getAttribute) {
        post('previewAction', { nodeId: chosen.getAttribute(NODE) || '', action: previewAction });
      }
    }, true);

    document.addEventListener('dblclick', (event) => {
      if (editing) return;
      event.preventDefault();
      if (tool !== 'select') return;
      var text = isPageElement(event.target) ? textTargetOf(event.target) : null;
      if (text) {
        expectTyping('edit');
        post('dblclick', { nodeId: text.getAttribute(NODE) || '' });
      }
    }, true);

    document.addEventListener('focusout', (event) => {
      if (editing && event.target === editing.element) finishEditing(true);
    }, true);

    document.addEventListener('submit', (event) => { event.preventDefault(); }, true);
    window.addEventListener('scroll', () => {
      sendRects();
      if (CONFIG.scroll) postScroll();
    }, true);
    window.addEventListener('resize', () => { measure(); sendRects(); });
    window.addEventListener('load', measure);
    document.addEventListener('load', measure, true);
  } else {
    document.addEventListener('click', (event) => {
      var link = event.target && event.target.closest ? event.target.closest('a[href]') : null;
      if (!link) return;
      event.preventDefault();
      var href = link.getAttribute('href') || '';
      if (href === '#' || href === '#top') { window.scrollTo({ top: 0, behavior: 'smooth' }); return; }
      if (href.charAt(0) !== '#') return;
      var name = href.slice(1);
      try { name = decodeURIComponent(name); } catch (error) { /* a literal id */ }
      var target = document.getElementById(name) || document.getElementsByName(name)[0];
      if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, true);
    document.addEventListener('submit', (event) => { event.preventDefault(); }, true);
  }

  /**
   * The preview of a page whose 'overflow: hidden' (on <html>, or on <body>, which hands it to the
   * window) would cut it at the window: on the canvas the artboard grows and shows it all. The
   * window scrolls down again, and <body> keeps clipping at its own box, so an app as tall as the
   * screen still scrolls only inside itself. 'clip' keeps 'position: sticky' working.
   */
  function unlockScroll() {
    var html = document.documentElement;
    var body = document.body;
    if (!body) return;
    var locked = /^(hidden|clip)$/;
    var own = window.getComputedStyle(html).overflowY;
    var inner = window.getComputedStyle(body).overflowY;
    if (!locked.test(own) && !(own === 'visible' && locked.test(inner))) return;
    html.style.setProperty('overflow-x', 'hidden', 'important');
    html.style.setProperty('overflow-y', 'auto', 'important');
    if (locked.test(inner)) body.style.setProperty('overflow', 'clip', 'important');
  }

  function start() {
    if (imageWatch) { imageWatch.disconnect(); imageWatch = null; }
    lightenImages(document.body);
    ensureIconSheet();
    motionList(false);
    if (canvasMode) {
      pinViewportUnits();
      assignIds(document.body);
      if (typeof ResizeObserver === 'function') {
        var observer = new ResizeObserver(measure);
        observer.observe(document.documentElement);
        if (document.body) observer.observe(document.body);
      }
      if (document.fonts && document.fonts.ready) document.fonts.ready.then(measure);
    } else unlockScroll();
    /* 0: no height yet. Before its linked sheets the page measures some other height, and the canvas
       would lay everything out for it, only to do it again. */
    var sheets = canvasMode ? sheetsLoaded() : null;
    sheetsPending = Boolean(sheets);
    if (sheets) sheets.then(() => { sheetsPending = false; measure(); });
    post('ready', { height: canvasMode && !sheetsPending ? contentHeight() : 0 });
    measure();
    if (canvasMode) tellPainted();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();`
