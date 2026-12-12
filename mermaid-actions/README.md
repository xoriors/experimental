# mermaid-actions

Clickable actions for diagrams, declared inside plain Markdown + Mermaid files and executed by a
small viewer built on [Pele](https://pele.run/), Obsidian's Mermaid renderer. Nothing in the
docs is a script: every action is a `click … href` line in the Mermaid block, the look is a CSS
file, and the behaviour lives once in `mermaid-actions.js`.

![The deploy-flow doc in the viewer, with the Smoke check node toggled to done](docs/viewer.png)

## Run it

The viewer fetches the docs, so it needs any static server (not `file://`):

```bash
python3 -m http.server 8000 --directory mermaid-actions
# then open http://localhost:8000/viewer.html
```

`viewer.html?f=docs/runbook.md` opens another doc (only `docs/*.md` on the same origin is loaded; anything else falls back to the default doc). The theme select switches light/dark; `auto`
follows the OS.

## How an action is written

A node gets an action by a `click` line with an `href`. The quoted text at the end is the tooltip.

```mermaid
flowchart LR
  deploy[Deploy to Vercel] --> smoke[Smoke check]
  click deploy href "action:copy?text=vercel%20deploy%20--prod%20--yes" "Copy the deploy command"
  click smoke href "action:toggle?class=checked" "Mark as done"
```

| Action | `href` | Done by |
| --- | --- | --- |
| open a URL | `"https://…"` | the browser; Pele emits a real `<a rel="noopener">` |
| jump to a heading in the same doc | `"#tests"` | the browser |
| open another doc at a heading | `"./runbook.md#after-a-release"` | viewer rewrites it to `?f=…#…` |
| copy text to the clipboard | `"action:copy?text=…"` (URL-encoded) | viewer |
| toggle a state class on the node | `"action:toggle?class=checked"` | viewer; `theme.css` styles `.checked` |
| open a `<details>` block in the prose | `"action:show?id=rollback-steps"` | viewer |
| link a kanban card to an issue | `@{ ticket: 54 }` + `ticketBaseUrl` in frontmatter | Mermaid |
| mark meaning or state | `class fix,rollback warn` + `classDef`, or `A@{ shape: … }` | Mermaid and CSS |

`action:` is the only non-standard part. It is a URL scheme, so it needs no new syntax and it
stays inside the diagram text. To add one, call `register(name, fn)` from `mermaid-actions.js`;
`fn(params, node, ctx)` receives the query parameters (`URLSearchParams`), the node's
`<g data-id>` element and `ctx = { root, doc, toast }`.

## The library and its hosts

`mermaid-actions.js` is a dependency-free ES module that owns the actions and the click handler:

```js
import { register, mount } from './mermaid-actions.js';
register('open-ticket', (p) => window.open(`https://example.com/t/${p.get('id')}`));
const { destroy } = mount(document, {
  toast: msg => console.log(msg),         // how a host shows messages
  onLink: (href, a, event) => {},         // other clicks with an href (nav, #heading, ./doc.md)
  // clicks: (target) => parseClicks(src), // for hosts whose renderer strips the link
});
```

`copy`, `toggle` and `show` are registered the same way, so a host can replace them. A host that
cannot get the link out of its renderer reads the `click` lines itself (`parseClicks(source)`) and
passes it to `mount` as `clicks`; the Obsidian and VS Code hosts do this. `watch` and `decorate`
mark the nodes that have an action (`ma-action`) as the diagram renders.

| Host | Folder | Install |
| --- | --- | --- |
| Viewer | `viewer.html` | serve the folder, see above |
| Obsidian plugin | `obsidian/` | copy `main.js`, `manifest.json`, `styles.css` into `<vault>/.obsidian/plugins/mermaid-actions/`, enable it |
| VS Code Markdown preview | `vscode/` | `cd vscode && npx @vscode/vsce package`, then install the `.vsix`; needs the *Markdown Preview Mermaid Support* extension, which draws the diagrams |

`obsidian/main.js`, `obsidian/styles.css`, `vscode/extension.js`, `vscode/media/preview.js` and `vscode/media/preview.css` are generated from
`mermaid-actions.js` plus the `*.src.*` files next to them, so each ships as one file with no build on
the user's side. After editing a source, run `node build-hosts.mjs` (`--check` fails when a
generated file is stale). `node --test test/core.test.mjs` runs the unit tests.

The Obsidian and VS Code hosts were exercised with a stub of the host API and a real browser DOM,
not inside Obsidian or VS Code themselves. Obsidian: reading view only; Live Preview is untested.

## Where each part works

| | GitHub | Obsidian (Pele) | Obsidian + plugin | VS Code preview | VS Code + extension | This viewer |
| --- | --- | --- | --- | --- | --- | --- |
| diagram | yes | yes | yes | with a Mermaid extension | yes | yes |
| `https://`, `#heading`, `./doc.md` links | stripped | yes | yes | depends on the Mermaid extension | depends on the Mermaid extension | yes |
| `action:` links | stripped | blocked scheme, so the node is simply not a link | executed (reading view) | not run | executed | executed |
| `%% status` live status | ignored | ignored | not yet | ignored | not yet | yes, polled |
| `classDef` colours | yes | yes, fixed colours in every theme | same | yes | yes | yes, fixed colours in every theme |
| classes styled from `theme.css` | no | no | `checked` only, from the plugin's `styles.css` | no | `checked` only, from `preview.css` | yes, follow light/dark |
| kanban ticket links | no | yes | yes | no | no | yes |
| `<details>` blocks in the prose | yes | yes | yes | yes | yes | yes |

So a doc degrades to a static diagram on GitHub, a diagram with links in Obsidian, and a diagram
with actions wherever a host from this folder is installed. The same file is committed in every case.

## Gotchas found while building this

Checked against Pele 1.10.0:

- Pele emits no `id` attributes on nodes. The Mermaid id is in `data-id` on the node's `<g>`;
  Mermaid class names and a `clickable` class are on the same element.
- Mermaid theme settings (`themeVariables`, `%%{init}%%`) are accepted and ignored. Colours come
  only from the `--pele-*` CSS variables in `theme.css`. `classDef` colours are honoured but become
  inline styles that do not follow the theme.
- `click node call fn()` callbacks are dropped silently.
- A `subgraph id@{ view: collapsed }` is a parse error in Pele and breaks the whole diagram.
- A `click` line must use single spaces; aligning the `href` column with extra spaces is a parse
  error.
- `marked` renders the raw HTML in the docs, so point the viewer only at docs you wrote.

## Files

```text
mermaid-actions.js   the library: register / mount / parseClicks / nodeIdOf / decorate, built-in actions
viewer.html          Markdown → HTML (marked 16.1.2), each ```mermaid block → Pele 1.10.0, uses the library
obsidian/            Obsidian plugin (main.src.js → generated main.js, manifest.json, styles.css)
vscode/              VS Code Markdown preview extension (extension.src.js, media/preview.src.js, generated bundles)
build-hosts.mjs      builds the host bundles from mermaid-actions.js; --check for CI
test/core.test.mjs   unit tests for the library (node --test)
mermaid-actions.css  styles for the classes the built-in actions and live status use; a host sets `--ma-accent`, `--ma-ok`, `--ma-fail`, `--ma-pending`, `--ma-muted`
theme.css            --pele-* variables for light/dark, styles for the semantic classes, page styles
docs/deploy-flow.md  every action type on one flowchart, plus a kanban with ticket links, live status on the build node
docs/runbook.md      a second doc, to show jumps between docs
docs/viewer.png      screenshot of the viewer
```

Both libraries load pinned from jsdelivr; the viewer has no build step and nothing to install (only the Obsidian and VS Code bundles are generated, see above).

## Live status

A node can follow the state of a system, so a runbook doubles as a dashboard. The node is declared
with a `%% status` line in the Mermaid block. It is a Mermaid comment, so GitHub and Obsidian simply
ignore it, and the node keeps its own `click` line.

```mermaid
flowchart LR
  build[Build on CI] --> check[Check the production URL]
  click build href "https://github.com/xoriors/experimental/actions" "Open CI"
  %% status build github-run?repo=xoriors/rencfs&branch=main
  %% status check http?url=https%3A%2F%2Fweather-voodoo.vercel.app
```

The node gets one of five classes:

| Class | Means | Drawn as |
| --- | --- | --- |
| `status-ok` | the source reports success | solid, `--ma-ok` |
| `status-fail` | the source reports a failure | solid, `--ma-fail` |
| `status-pending` | before the first answer, or a run in progress | dashed, `--ma-pending` |
| `status-none` | the source has nothing to report, such as a repo with no runs | solid, `--ma-muted` |
| `status-unknown` | the last check failed (network, rate limit, bad parameter) | dotted, `--ma-muted` |

`mermaid-actions.css` draws them; `theme.css` sets the colours for light and dark. The line style
differs too, so the state does not depend on colour alone.

| Source | Parameters | State |
| --- | --- | --- |
| `github-run` | `repo` (required), `branch`, `workflow` (file name, e.g. `ci.yml`) | latest run: queued or in progress → pending, success → ok, any other conclusion → fail; no runs → none |
| `http` | `url` (`https://` only, URL-encoded) | reachable → ok, network error → fail |

- **No secrets.** Docs never hold a token. `github-run` uses the unauthenticated GitHub API, which
  works for public repos and allows 60 requests an hour per IP.
- **Polling.** Every 120 s by default. Nodes with the same source and parameters share one request,
  so two nodes on one repo cost one call. After an error the delay doubles, up to 15 minutes, and a
  rate-limit reset or `retry-after` time is waited out. A hidden tab is not polled; a check that fell
  due while it was hidden runs as soon as the tab is shown. Switching docs stops the polling of the
  old one. The 60-an-hour budget is per IP, so it is shared with other tabs open on the viewer.
- **`http` only sees reachability**, and that is the intended scope for now. Without CORS headers
  on the target, the browser hides the response, so a site that answers `500` still shows as ok. A
  `json` source for CORS-enabled health endpoints, with an `expect` parameter, can come later.
- **Docs are trusted.** The viewer requests whatever a doc declares: `http` pings any `https` URL
  named in it, and `github-run` any public repo. Open only docs you trust, as with any runbook.

To add a source, call `registerSource(name, fn)` from `mermaid-actions.js`. `fn(params, { fetch, signal })`
returns `'ok'`, `'fail'`, `'pending'` or `'none'` (`null` counts as `'none'`), and throws on errors so
the poller shows `unknown` and backs off.
