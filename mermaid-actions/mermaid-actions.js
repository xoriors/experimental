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
 *   toggleStore(storage, key, opts)  remembers `toggle` per doc and diagram: { read, set, clear, prune, apply }
 *   diagramHash(source)  the fingerprint toggleStore and writeState use to tie state to one diagram
 *   writeState(markdown, state)  { text, changes }: the state written into the doc as `class` lines
 *
 * `fn` gets the URL's query as URLSearchParams, the node's element (or null) and
 * ctx = { root, doc, toast, state }.
 *
 * Keep a single `export { … };` statement as the last line: build-hosts.mjs turns this file
 * into the self-contained scripts the Obsidian and VS Code hosts ship.
 */

const registry = new Map();

function register(name, fn) {
  if (!/^[a-z][\w-]*$/i.test(name)) throw new TypeError(`Invalid action name: ${name}`);
  if (typeof fn !== 'function') throw new TypeError(`Action ${name} must be a function`);
  registry.set(name, fn);
}

// The built-in actions are registered like any other, so a host can replace them.
register('copy', (p, node, ctx) => {
  const text = p.get('text') ?? '';
  Promise.resolve()
    .then(() => navigator.clipboard.writeText(text))
    .then(() => ctx.toast(`Copied: ${text}`), () => ctx.toast(`Clipboard blocked here, the text is: ${text}`));
});

register('toggle', (p, node, ctx) => {
  const cls = p.get('class');
  if (!node || !cls) return;
  const on = node.classList.toggle(cls);
  const id = nodeIdOf(node)?.id;
  if (id !== undefined) ctx.state?.set(ctx.state.diagramOf(node), id, cls, on);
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
 *   state                   a toggleStore(); `toggle` records each change in it
 */
function mount(root, opts = {}) {
  const ctx = {
    root,
    doc: root.ownerDocument ?? root,
    toast: opts.toast ?? (msg => console.info('[mermaid-actions]', msg)),
    state: opts.state ?? null,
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
      run(href, nodeIdOf(e.target)?.el ?? null, ctx);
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

const CLASS_NAME = /^[\w-]+$/;
// viewer.html splits a doc into diagrams with this same pattern, so block i here is data-i="i" there.
const MERMAID_BLOCK = /```mermaid\r?\n([\s\S]*?)```/g;
const CLASS_LINE = /^(\s*)class\s+(\S+)\s+([\w-]+)\s*;?\s*$/;

/** { nodeId: className } for the `action:toggle?class=…` click lines of one Mermaid source. */
function toggleTargets(source) {
  const out = Object.create(null);
  const clicks = parseClicks(source);
  for (const id of Object.keys(clicks)) {
    let u;
    try { u = new URL(clicks[id].href); } catch { continue; }
    const cls = u.pathname === 'toggle' ? u.searchParams.get('class') : null;
    if (cls && CLASS_NAME.test(cls)) out[id] = cls;
  }
  return out;
}

const dict = v => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});

/** A short fingerprint (FNV-1a, hex) of a Mermaid source; line endings do not count. */
function diagramHash(source) {
  let h = 0x811c9dc5;
  for (const ch of String(source).replace(/\r\n/g, '\n')) {
    h ^= ch.codePointAt(0);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

/**
 * Remembers what `toggle` did, so a reload keeps the ticks. `storage` is a Storage (localStorage);
 * `key` is a string or a function returning one, so a host that swaps docs in place keeps one store.
 * Stored as JSON { diagram: { src, nodes: { nodeId: { className: on } } } }: the same node id in two
 * diagrams keeps two states, and `src` (diagramHash of the diagram's source when it was ticked) ties
 * the state to that diagram, so it is dropped, not moved, when the doc's diagrams change or reorder.
 * Off is stored too: it overrides a class the doc sets. Options:
 *   diagramOf(el)  the diagram a node is in; default: the nearest `data-i` (the viewer's index)
 *   onChange()     called after every write, e.g. to show or hide a Reset control
 */
function toggleStore(storage, key, opts = {}) {
  const k = () => (typeof key === 'function' ? key() : key);
  const diagramOf = opts.diagramOf ?? (el => el?.closest?.('[data-i]')?.getAttribute('data-i') ?? '0');
  let hashes = [];                                // diagramHash of each diagram of the open doc, from prune()
  const entry = (s, d, src) => (s[d] ??= { src, nodes: Object.create(null) });
  const put = (s, d, src, id, cls, on) => {
    (entry(s, d, src).nodes[id] ??= Object.create(null))[cls] = on;
  };
  // Only well-formed entries survive a read: unknown shapes, bad class names and non-booleans are dropped.
  const read = () => {
    let v;
    try { v = JSON.parse(storage.getItem(k()) ?? '{}'); } catch { v = null; }
    const s = Object.create(null);
    for (const [d, e] of Object.entries(dict(v))) {
      const src = dict(e).src;
      if (typeof src !== 'string') continue;
      for (const [id, classes] of Object.entries(dict(dict(e).nodes))) {
        for (const [cls, on] of Object.entries(dict(classes))) {
          if (CLASS_NAME.test(cls) && typeof on === 'boolean') put(s, d, src, id, cls, on);
        }
      }
    }
    return s;
  };
  const write = s => {
    try {
      if (Object.keys(s).length) storage.setItem(k(), JSON.stringify(s)); else storage.removeItem(k());
    } catch {}
    opts.onChange?.();
  };
  return {
    read,
    diagramOf,
    has: () => Object.keys(read()).length > 0,
    /** Records a tick, stamped with the hash prune() saw for that diagram ('' if none: never written back). */
    set(diagram, id, cls, on) {
      if (!CLASS_NAME.test(cls)) return;
      const s = read(), d = String(diagram), src = hashes[d] ?? '';
      if (s[d] && s[d].src !== src) delete s[d];  // ticks from an older version of this diagram
      put(s, d, src, id, cls, !!on);
      write(s);
    },
    clear: () => write(Object.create(null)),
    /**
     * Call when a doc opens: `sources[i]` is the Mermaid source of diagram i. Keeps only the state of
     * diagrams whose source is unchanged, and of their nodes that still have a matching toggle.
     */
    prune(sources) {
      hashes = sources.map(diagramHash);
      const s = read(), kept = Object.create(null);
      for (const d of Object.keys(s)) {
        if (typeof sources[d] !== 'string' || s[d].src !== hashes[d]) continue;
        const targets = toggleTargets(sources[d]);
        for (const [id, classes] of Object.entries(s[d].nodes)) {
          const cls = targets[id];
          if (cls && typeof classes[cls] === 'boolean') put(kept, d, s[d].src, id, cls, classes[cls]);
        }
      }
      write(kept);
    },
    // Re-applies the stored classes; safe to call on every render (pair it with watch()).
    apply(root) {
      const s = read();
      for (const el of root.querySelectorAll('[data-id], [id]')) {
        const n = nodeIdOf(el);
        if (!n || n.el !== el) continue;
        const classes = s[diagramOf(el)]?.nodes[n.id];
        if (classes) for (const [cls, on] of Object.entries(classes)) el.classList.toggle(cls, on);
      }
    },
  };
}

/**
 * Writes a toggleStore's state into Markdown as Mermaid `class <node> <cls>` lines, so the doc itself
 * records it. `state[i]` goes to the i-th Mermaid block only if its `src` is that block's diagramHash,
 * and only to nodes with an `action:toggle?class=…` click line there.
 * On: a `class <node> <cls>` line goes just before the node's click line, unless one already names it.
 * Off: the node is removed from every `class …,<node>,… <cls>` line (the line goes when it empties).
 * Returns { text, changes: [{ diagram, op: '+' | '-', line }] }; `text === markdown` when nothing changes.
 */
function writeState(markdown, state) {
  const src = String(markdown);
  const eol = src.includes('\r\n') ? '\r\n' : '\n';
  const changes = [];
  let diagram = -1;
  const text = src.replace(MERMAID_BLOCK, (full, body) => {
    diagram++;
    const saved = Object.hasOwn(state, diagram) ? dict(state[diagram]) : {};
    if (saved.src !== diagramHash(body)) return full;   // ticked on another diagram, or an older version of it
    const nodes = dict(saved.nodes);
    const block = body.split(/\r?\n/);
    const before = changes.length;
    const targets = toggleTargets(body);
    for (const id of Object.keys(targets)) {
      const cls = targets[id];
      const on = Object.hasOwn(nodes, id) ? dict(nodes[id])[cls] : undefined;
      if (typeof on !== 'boolean') continue;
      const names = l => { const m = CLASS_LINE.exec(l); return m && m[3] === cls ? m[2].split(',') : null; };
      if (on) {
        if (block.some(l => names(l)?.includes(id))) continue;
        const at = block.findIndex(l => CLICK.exec(l)?.[1] === id);
        const line = `${/^\s*/.exec(block[at])[0]}class ${id} ${cls}`;
        block.splice(at, 0, line);
        changes.push({ diagram, op: '+', line: line.trim() });
      } else {
        for (let j = block.length - 1; j >= 0; j--) {
          const ids = names(block[j]);
          if (!ids?.includes(id)) continue;
          const m = CLASS_LINE.exec(block[j]);
          const rest = ids.filter(x => x !== id);
          changes.push({ diagram, op: '-', line: block[j].trim() });
          if (rest.length) {
            block[j] = `${m[1]}class ${rest.join(',')} ${cls}`;
            changes.push({ diagram, op: '+', line: block[j].trim() });
          } else block.splice(j, 1);
        }
      }
    }
    if (changes.length === before) return full;
    return full.slice(0, full.length - body.length - 3) + block.join(eol) + '```';
  });
  return { text, changes };
}

export { register, run, mount, parseClicks, nodeIdOf, decorate, watch, toaster, toggleStore, writeState, diagramHash };
