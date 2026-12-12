/**
 * mermaid-actions: run `action:` links declared as `click node href "action:name?key=value"`
 * lines in a Mermaid block. No dependencies, no DOM globals at import time, so a host (the
 * viewer, an Obsidian plugin, a VS Code preview script) only wires it to its own page.
 *
 *   register(name, fn)   add or replace an action; fn(params, node, ctx)
 *   mount(root, opts)    one click handler on `root`; returns { destroy }
 *   run(href, node, ctx) run one `action:` href
 *   parseClicks(source)  { nodeId: { href, tooltip } } from the `click` lines of a Mermaid source
 *   nodeIdOf(target)     { id, el } of the diagram node under a DOM element, or null
 *   decorate(root, clicks, cls)  add `cls` to the nodes that have an action
 *   watch(root, fn)      call fn now and, once per burst, after DOM changes under root; returns disconnect
 *   toaster(el, ms)      a toast(msg) function that shows `msg` in `el` by toggling its `on` class
 *
 * `fn` gets the URL's query as URLSearchParams, the node's element (or null) and
 * ctx = { root, doc, toast }.
 *
 * Keep a single `export { … };` statement as the last line: build-hosts.mjs turns this file
 * into the self-contained scripts the Obsidian and VS Code hosts ship.
 */

const registry = new Map();
const stepProgress = new WeakMap();
const trustedViewerClicks = new WeakSet();

function register(name, fn) {
  if (!/^[a-z][\w-]*$/i.test(name)) throw new TypeError(`Invalid action name: ${name}`);
  if (typeof fn !== 'function') throw new TypeError(`Action ${name} must be a function`);
  registry.set(name, fn);
}

// The built-in actions are registered like any other, so a host can replace them.
register('copy', (p, node, ctx) => {
  const text = interpolate(p.get('text') ?? '', ctx.vars);
  if (!ctx.isViewer || !trustedViewerClicks.has(ctx)) {
    throw new Error('Copy actions require a direct click in the viewer');
  }
  let write;
  try {
    write = navigator.clipboard.writeText(text);
  } catch {
    ctx.toast(`Clipboard blocked here, the text is: ${text}`);
    return;
  }
  Promise.resolve(write)
    .then(() => ctx.toast(`Copied: ${text}`), () => ctx.toast(`Clipboard blocked here, the text is: ${text}`));
});

function interpolate(template, vars = {}) {
  return String(template).replace(/\$\{([\w.-]+)\}/g, (_, key) => {
    const value = vars?.[key];
    if (value === undefined || value === null) throw new Error(`Unknown template variable: ${key}`);
    return String(value);
  });
}

function parseFrontmatter(source) {
  const top = {};
  const vars = {};
  let inVars = false;
  const scalar = value => value.trim().replace(/^(?:"(.*)"|'(.*)')$/, (_, dq, sq) => dq ?? sq);
  for (const line of String(source).split(/\r?\n/)) {
    const m = line.match(/^(\s*)([\w.-]+):\s*(.*)$/);
    if (!m) continue;
    const [, indent, key, raw] = m;
    if (key === 'vars' && indent.length === 0) {
      inVars = true;
      const inline = raw.match(/^\{([\s\S]*)\}$/);
      if (inline) {
        for (const pair of inline[1].split(',')) {
          const item = pair.match(/^\s*([\w.-]+):\s*(.*?)\s*$/);
          if (item) vars[item[1]] = scalar(item[2]);
        }
      }
    } else if (inVars && indent.length > 0) {
      vars[key] = scalar(raw);
    } else {
      inVars = false;
      top[key] = scalar(raw);
    }
  }
  return { ...top, ...vars };
}

function isVscodeFileLink(href) {
  try {
    const url = new URL(href);
    return url.protocol === 'vscode:' && url.hostname === 'file' &&
      !url.username && !url.password && !url.port && url.pathname.length > 1;
  } catch { return false; }
}

register('diagram', (p, node, ctx) => {
  const file = p.get('f') ?? p.get('file');
  if (!file) throw new Error('Missing diagram file (use ?f=...)');
  if (!ctx.onDiagram) throw new Error('This host cannot open another diagram');
  ctx.onDiagram(file, p.get('hash') ?? '', node ?? ctx.clickTarget ?? null);
});

register('highlight', (p, node, ctx) => {
  const ids = (p.get('path') ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (!ids.length) throw new Error('Missing path (use ?path=a,b,c)');
  if (!node) return ctx.toast('Highlight actions must be clicked on a diagram node');
  const diagram = actionDiagram(node, ctx);
  if (!diagram?.querySelectorAll) return;
  const labels = new Map();
  for (const el of diagram.querySelectorAll('[data-id], [id]')) {
    const n = nodeIdOf(el);
    if (!n || n.el !== el) continue;
    el.classList.toggle('ma-highlighted', ids.includes(n.id));
    el.classList.toggle('ma-muted', !ids.includes(n.id));
    labels.set(n.id, (el.textContent ?? '').replace(/\s+/g, ' ').trim() || n.id);
  }
  showActionStatus(diagram, ctx, ids.map(id => labels.get(id) ?? id));
});

register('step', (p, node, ctx) => {
  const ids = (p.get('path') ?? '').split(',').map(s => s.trim()).filter(Boolean);
  if (!ids.length) throw new Error('Missing step path (use ?path=a,b,c)');
  const key = ids.join(',');
  const diagram = actionDiagram(node ?? ctx.clickTarget, ctx);
  const progress = stepProgress.get(diagram) ?? new Map();
  const current = progress.get(key) ?? -1;
  const next = (current + 1) % ids.length;
  progress.set(key, next);
  stepProgress.set(diagram, progress);
  if (diagram?.dataset) { diagram.dataset.maStepKey = key; diagram.dataset.maStep = String(next); }
  for (const el of diagram?.querySelectorAll?.('[data-id], [id]') ?? []) {
    const n = nodeIdOf(el);
    if (!n || n.el !== el) continue;
    el.classList.toggle('ma-step-current', n.id === ids[next]);
    el.classList.toggle('ma-step-done', ids.slice(0, next).includes(n.id));
  }
  ctx.toast(`Step ${next + 1} of ${ids.length}: ${ids[next]}`);
});

function actionDiagram(node, ctx) {
  const nested = node?.closest?.('.diagram') ?? node?.closest?.('.mermaid') ?? node?.closest?.('svg');
  if (nested) return nested;
  // A standalone Markdown action link after a diagram can target that preceding diagram.
  const block = node?.closest?.('p, li');
  for (let prev = block?.previousElementSibling; prev; prev = prev.previousElementSibling) {
    if (prev.matches?.('.diagram, .mermaid')) return prev;
  }
  return ctx.root;
}

function showActionStatus(diagram, ctx, labels) {
  const doc = ctx.doc;
  const bar = doc.createElement('div');
  bar.className = 'ma-action-status';
  const path = doc.createElement('span');
  const title = doc.createElement('strong');
  title.textContent = 'Path ';
  path.append(title, doc.createTextNode(labels.join(' → ')));
  bar.append(path);

  const vars = ctx.vars ?? {};
  const env = vars.env;
  if (env) {
    const badge = doc.createElement('span');
    badge.className = 'ma-action-status-env';
    badge.textContent = `env: ${env}`;
    bar.append(badge);
  }

  const clear = doc.createElement('button');
  clear.type = 'button';
  clear.textContent = 'Clear highlight';
  clear.addEventListener('click', () => {
    for (const el of diagram.querySelectorAll('.ma-highlighted, .ma-muted')) {
      el.classList.remove('ma-highlighted', 'ma-muted');
    }
    bar.remove();
  }, { once: true });
  bar.append(clear);

  diagram.parentElement?.querySelector(':scope > .ma-action-status')?.remove();
  diagram.parentElement?.insertBefore(bar, diagram);
}

register('toggle', (p, node) => {
  const cls = p.get('class');
  if (node && cls) node.classList.toggle(cls);
});

register('show', (p, node, ctx) => {
  const id = p.get('id');
  const t = id && ctx.doc.getElementById(id);
  if (!t) return ctx.toast(`No element #${id}`);
  if ('open' in t) t.open = true;
  t.scrollIntoView({ behavior: 'smooth', block: 'center' });
  t.classList.add('flash');
  setTimeout(() => t.classList.remove('flash'), 1500);
});

/** `href` must be an `action:` URL. */
function run(href, node, ctx) {
  let u;
  try {
    u = new URL(href);
  } catch {
    return ctx.toast(`Invalid action link: ${href}`);
  }
  const fn = registry.get(u.pathname);
  if (!fn) return ctx.toast(`Unknown action: ${u.pathname}`);
  try {
    fn(u.searchParams, node, ctx);
  } catch (err) {
    ctx.toast(`Action ${u.pathname} failed: ${err?.message ?? err}`);
  }
}

/**
 * Click handler for `root`. Options (all optional):
 *   toast(msg)              show a message; default logs to the console
 *   clicks(target)          the parseClicks() map for the diagram `target` is in, or null. For hosts whose
 *                           renderer strips the link (Obsidian); the node's action is looked up by its id.
 *                           Without it the href of the enclosing <a> is used.
 *   onLink(href, a, event)  called for every other click that has an href (nav, #heading, ./doc.md)
 *   capture                 listen in the capture phase, to run before the host's own handlers
 *   viewer                  allow copy actions only when backed by a trusted viewer click
 */
function mount(root, opts = {}) {
  const ctx = {
    root,
    doc: root.ownerDocument ?? root,
    toast: opts.toast ?? (msg => console.info('[mermaid-actions]', msg)),
    vars: opts.vars ?? {},
    onDiagram: opts.onDiagram,
    isViewer: opts.viewer === true,
  };
  const onClick = e => {
    if (!(e.target instanceof Element)) return;
    const a = e.target.closest('a[href], a[*|href]');
    const clicks = opts.clicks?.(e.target);
    const id = nodeIdOf(e.target)?.id;
    const href = opts.clicks
      ? (clicks && id !== undefined && Object.hasOwn(clicks, id) ? clicks[id].href : undefined)
      : (a?.getAttribute('href') ?? a?.getAttribute('xlink:href'));
    if (!href) return;
    if (href.startsWith('action:')) {
      e.preventDefault();
      e.stopPropagation();
      const isTrustedViewerClick = opts.viewer === true && e.isTrusted && e.button === 0;
      ctx.clickTarget = e.target;
      if (isTrustedViewerClick) trustedViewerClicks.add(ctx);
      try {
        run(href, nodeIdOf(e.target)?.el ?? null, ctx);
      } finally {
        if (isTrustedViewerClick) trustedViewerClicks.delete(ctx);
        delete ctx.clickTarget;
      }
    } else {
      opts.onLink?.(href, a, e);
    }
  };
  const capture = !!opts.capture;
  root.addEventListener('click', onClick, capture);
  return { destroy: () => root.removeEventListener('click', onClick, capture) };
}

// `click id [href] "target" ["tooltip"]`, one per line, single quotes not allowed by Mermaid.
const CLICK = /^\s*click\s+([^\s"]+)\s+(?:href\s+)?"([^"]*)"(?:\s+"([^"]*)")?(?:\s+_?\w+)?\s*$/;

/** Only `action:` targets are returned; real URLs and `#heading` links need no help. */
function parseClicks(source) {
  const out = Object.create(null);
  for (const line of String(source).split(/\r?\n/)) {
    const m = CLICK.exec(line);
    if (m && m[2].startsWith('action:')) out[m[1]] = { href: m[2], tooltip: m[3] ?? '' };
  }
  return out;
}

/**
 * Pele puts the Mermaid id in `data-id`; mermaid.js 10 names nodes `flowchart-<id>-<n>`. A renderer
 * with another convention is supported by extending this function, not by a lookup in a host.
 */
function nodeIdOf(target) {
  for (let el = target; el && el.nodeType === 1; el = el.parentElement) {
    const d = el.getAttribute('data-id');
    if (d) return { id: d, el };
    const m = /^(?:flowchart|state|class|graph)-(.+)-\d+$/.exec(el.id ?? '');
    if (m) return { id: m[1], el };
    // Mermaid sequence diagrams name actors and message groups directly (actor0, messageLine0, …).
    const sequence = /^(actor\d+|message(?:Line|Text)\d+)$/.exec(el.id ?? '');
    if (sequence) return { id: sequence[1], el };
  }
  return null;
}

function decorate(root, clicks, cls = 'ma-action') {
  for (const el of root.querySelectorAll('[data-id], [id]')) {
    const n = nodeIdOf(el);
    if (n && n.el === el && Object.hasOwn(clicks, n.id)) el.classList.add(cls);
  }
}

// Diagrams render after the host runs and previews re-render on every edit, so hosts re-tag nodes.
// Mutations are coalesced to one call per frame; fn must not itself add or remove child nodes.
function watch(root, fn) {
  const doc = root.ownerDocument ?? root;
  let queued = false;
  const obs = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    (doc.defaultView?.requestAnimationFrame ?? setTimeout)(() => { queued = false; fn(); });
  });
  obs.observe(root, { childList: true, subtree: true });
  fn();
  return () => obs.disconnect();
}

function toaster(el, ms = 4000) {
  let timer;
  return msg => {
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(timer);
    timer = setTimeout(() => el.classList.remove('on'), ms);
  };
}

export { register, run, mount, parseClicks, nodeIdOf, decorate, watch, toaster, interpolate, parseFrontmatter, isVscodeFileLink };
