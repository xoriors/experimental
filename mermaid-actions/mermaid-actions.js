/**
 * mermaid-actions: run `action:` links declared as `click node href "action:name?key=value"`
 * lines in a Mermaid block. No dependencies, no DOM globals at import time, so a host (the
 * viewer, an Obsidian plugin, a VS Code preview script) only wires it to its own page.
 *
 *   register(name, fn)   add or replace an action; fn(params, node, ctx)
 *   mount(root, opts)    one click handler on `root`; returns { destroy }
 *   run(href, node, ctx) run one `action:` href
 *   parseClicks(source)  { nodeId: { href, tooltip } } from the `click` lines of a Mermaid source
 *   parseStatus(source)  { nodeId: { source, params } } from the `%% status` lines of a Mermaid source
 *   registerSource(name, fn)  add or replace a status source; fn(params, { fetch, signal }) → 'ok' | 'fail' | 'pending' | 'none'
 *   checkStatus(decl, env)    run one parseStatus() entry once
 *   pollStatus(root, decls, opts)  poll parseStatus() entries, one request per source + params, set status-<state> on their nodes; returns { stop }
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
 */
function mount(root, opts = {}) {
  const ctx = {
    root,
    doc: root.ownerDocument ?? root,
    toast: opts.toast ?? (msg => console.info('[mermaid-actions]', msg)),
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

// `%% status <nodeId> <source>?<params>`, a Mermaid comment, so GitHub and Pele ignore it.
const STATUS = /^\s*%%\s*status\s+([^\s"]+)\s+([a-z][\w-]*)(?:\?(\S*))?\s*$/i;

function parseStatus(source) {
  const out = Object.create(null);
  for (const line of String(source).split(/\r?\n/)) {
    const m = STATUS.exec(line);
    if (m) out[m[1]] = { source: m[2], params: new URLSearchParams(m[3] ?? '') };
  }
  return out;
}

const sources = new Map();

function registerSource(name, fn) {
  if (!/^[a-z][\w-]*$/i.test(name)) throw new TypeError(`Invalid source name: ${name}`);
  if (typeof fn !== 'function') throw new TypeError(`Source ${name} must be a function`);
  sources.set(name, fn);
}

/** One check for a parseStatus() entry; env = { fetch, signal }. */
function checkStatus(decl, env) {
  const fn = sources.get(decl.source);
  if (!fn) return Promise.reject(new Error(`Unknown status source: ${decl.source}`));
  return fn(decl.params, env);
}

// Latest workflow run: queued / in progress → pending, success → ok, other conclusions → fail, no runs → none.
registerSource('github-run', async (p, { fetch, signal }) => {
  const repo = p.get('repo') ?? '';
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`Invalid repo: ${repo}`);
  const q = new URLSearchParams({ per_page: '1' });
  if (p.get('branch')) q.set('branch', p.get('branch'));
  const wf = p.get('workflow');
  const path = wf ? `actions/workflows/${encodeURIComponent(wf)}/runs` : 'actions/runs';
  const res = await fetch(`https://api.github.com/repos/${repo}/${path}?${q}`, {
    signal, headers: { Accept: 'application/vnd.github+json' },
  });
  if (!res.ok) {
    const err = new Error(`GitHub API ${res.status}`);
    const after = Number(res.headers.get('retry-after'));
    const reset = Number(res.headers.get('x-ratelimit-reset'));
    if (after > 0) err.retryAt = Date.now() + after * 1000; // 429 and secondary 403 limits
    else if (res.headers.get('x-ratelimit-remaining') === '0' && reset) err.retryAt = reset * 1000; // primary limit
    throw err;
  }
  const run = (await res.json()).workflow_runs?.[0];
  if (!run) return 'none';
  if (run.status !== 'completed') return 'pending';
  return run.conclusion === 'success' ? 'ok' : 'fail';
});

// Reachability only: without CORS headers on the target, the browser hides the status code.
registerSource('http', async (p, { fetch, signal }) => {
  const url = new URL(p.get('url') ?? '');
  if (url.protocol !== 'https:') throw new Error(`Only https:// URLs: ${url}`);
  try {
    await fetch(url, { mode: 'no-cors', cache: 'no-store', signal });
    return 'ok';
  } catch (err) {
    if (signal?.aborted) throw err;
    return 'fail';
  }
});

const STATES = ['ok', 'fail', 'pending', 'none', 'unknown'];

/**
 * Poll parseStatus() entries and put `status-<state>` on their nodes: ok, fail, pending, none (the
 * source has nothing to report, such as a repo with no runs) or unknown (the last check failed).
 * Entries with the same source and params share one request per interval. opts: interval (ms,
 * default 120 s: the unauthenticated GitHub API allows 60 requests an hour per IP), maxInterval,
 * fetch, toast. Errors back off exponentially. A hidden tab is not polled; a check that fell due
 * while it was hidden runs as soon as it is shown. Returns { stop }.
 */
function pollStatus(root, decls, opts = {}) {
  const doc = root.ownerDocument ?? root;
  const interval = opts.interval ?? 120_000;
  const max = opts.maxInterval ?? 15 * 60_000;
  const ctrl = new AbortController();
  const env = { fetch: opts.fetch ?? ((...a) => globalThis.fetch(...a)), signal: ctrl.signal };
  const state = Object.create(null);

  // One poller per distinct source + params, shared by every node that declares it.
  const groups = new Map();
  for (const [id, decl] of Object.entries(decls)) {
    const key = `${decl.source}?${decl.params}`;
    if (!groups.has(key)) groups.set(key, { decl, ids: [], timer: 0, busy: false, delay: interval, due: 0 });
    groups.get(key).ids.push(id);
    state[id] = 'pending';
  }

  const apply = () => {
    for (const el of root.querySelectorAll('[data-id], [id]')) {
      const n = nodeIdOf(el);
      if (!n || n.el !== el || !Object.hasOwn(decls, n.id)) continue;
      for (const s of STATES) el.classList.toggle(`status-${s}`, state[n.id] === s);
    }
  };

  const tick = async g => {
    clearTimeout(g.timer);
    if (ctrl.signal.aborted || g.busy || doc.hidden) return; // a hidden tab resumes on visibilitychange
    g.busy = true;
    let result;
    try {
      result = (await checkStatus(g.decl, env)) ?? 'none';
      g.delay = interval;
    } catch (err) {
      if (ctrl.signal.aborted) return;
      result = 'unknown';
      g.delay = Math.min(g.delay * 2, max);
      if (err.retryAt) g.delay = Math.max(g.delay, err.retryAt - Date.now());
      opts.toast?.(`Status of ${g.ids.join(', ')}: ${err.message}`);
    } finally {
      g.busy = false;
    }
    for (const id of g.ids) state[id] = result;
    apply();
    g.due = Date.now() + g.delay;
    if (!ctrl.signal.aborted) g.timer = setTimeout(() => tick(g), g.delay);
  };

  const onVisible = () => {
    if (doc.hidden) return;
    for (const g of groups.values()) {
      clearTimeout(g.timer);
      g.timer = setTimeout(() => tick(g), Math.max(0, g.due - Date.now()));
    }
  };

  doc.addEventListener?.('visibilitychange', onVisible);
  for (const g of groups.values()) tick(g);
  const unwatch = watch(root, apply);
  return {
    stop() {
      ctrl.abort();
      for (const g of groups.values()) clearTimeout(g.timer);
      doc.removeEventListener?.('visibilitychange', onVisible);
      unwatch();
    },
  };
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

export { register, run, mount, parseClicks, parseStatus, nodeIdOf, decorate, watch, toaster, registerSource, checkStatus, pollStatus };
