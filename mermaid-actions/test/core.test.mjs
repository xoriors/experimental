// node --test mermaid-actions/test/core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { register, run, parseClicks, nodeIdOf, interpolate, parseFrontmatter, isVscodeFileLink } from '../mermaid-actions.js';

const ctx = () => { const t = []; return { toasts: t, toast: m => t.push(m), doc: {}, root: {} }; };

test('parseClicks keeps only action: targets, with tooltip, href optional', () => {
  const c = parseClicks([
    'flowchart LR',
    '  click a href "action:copy?text=hi" "Copy it"',
    '  click b "action:toggle?class=checked"',
    '  click c href "https://example.com" "real url"',
    '  click d href "#tests"',
  ].join('\n'));
  assert.deepEqual(Object.keys(c), ['a', 'b']);
  assert.deepEqual(c.a, { href: 'action:copy?text=hi', tooltip: 'Copy it' });
  assert.equal(c.b.tooltip, '');
});

test('run: registered, unknown and throwing actions', () => {
  const seen = [];
  register('probe', (p, node) => seen.push([p.get('k'), node]));
  register('boom', () => { throw new Error('nope'); });
  const c = ctx();
  run('action:probe?k=v', 'N', c);
  assert.deepEqual(seen, [['v', 'N']]);
  run('action:missing', null, c);
  run('action:boom', null, c);
  assert.deepEqual(c.toasts, ['Unknown action: missing', 'Action boom failed: nope']);
  assert.throws(() => register('bad name', () => {}), TypeError);
});

test('run toasts when a copy template references an unknown variable', () => {
  const c = ctx();
  run('action:copy?text=%24%7Bmissing%7D', null, c);
  assert.deepEqual(c.toasts, ['Action copy failed: Unknown template variable: missing']);
});

test('copy does not run outside a trusted viewer click', () => {
  const c = ctx();
  c.vars = { project: 'demo' };
  c.isViewer = true;
  run('action:copy?text=hello', null, c);
  assert.deepEqual(c.toasts, ['Action copy failed: Copy actions require a direct click in the viewer']);
});

test('nodeIdOf reads data-id (Pele) and flowchart-<id>-<n> (mermaid.js)', () => {
  const el = (attrs, parent = null) => ({ nodeType: 1, id: attrs.id ?? '', parentElement: parent, getAttribute: k => attrs[k] ?? null });
  const g = el({ 'data-id': 'deploy' });
  assert.equal(nodeIdOf(el({}, g)).id, 'deploy');
  const m = el({ id: 'flowchart-my-node-3' });
  assert.equal(nodeIdOf(el({}, m)).id, 'my-node');
  assert.equal(nodeIdOf(el({})), null);
});

test('nodeIdOf recognizes Mermaid sequence actors and message groups', () => {
  const el = (id, parent = null) => ({ nodeType: 1, id, parentElement: parent, getAttribute: () => null });
  assert.equal(nodeIdOf(el('actor0')).id, 'actor0');
  assert.equal(nodeIdOf(el('messageLine3')).id, 'messageLine3');
  assert.equal(nodeIdOf(el('messageText3')).id, 'messageText3');
});

test('only vscode://file/... links are allowed', () => {
  assert.equal(isVscodeFileLink('vscode://file/Users/calinfota/project/src.js:12'), true);
  assert.equal(isVscodeFileLink('vscode://command/workbench.action.openSettings'), false);
  assert.equal(isVscodeFileLink('vscode://file'), false);
  assert.equal(isVscodeFileLink('vscode://user@file/Users/file.js'), false);
});

test('frontmatter vars support inline and indented maps for copy templates', () => {
  const inline = parseFrontmatter('title: Deploy\nvars: { scope: xoriors-staging, env: staging }');
  assert.deepEqual(inline, { title: 'Deploy', scope: 'xoriors-staging', env: 'staging' });

  const indented = parseFrontmatter('vars:\n  project: "weather-voodoo"\n  env: production');
  assert.deepEqual(indented, { project: 'weather-voodoo', env: 'production' });
  assert.equal(interpolate('vercel deploy --scope ${scope}', inline), 'vercel deploy --scope xoriors-staging');
  assert.deepEqual(parseFrontmatter('env: production\nvars: { env: staging }'), { env: 'staging' });
  assert.throws(() => interpolate('deploy ${missing}', inline), /Unknown template variable: missing/);
});

test('diagram action delegates navigation and step advances state nodes', () => {
  const c = ctx();
  const diagram = { dataset: {}, querySelectorAll: () => states };
  const node = { closest: () => diagram };
  const classes = () => {
    const values = new Set();
    return { values, toggle: (name, on) => on ? values.add(name) : values.delete(name) };
  };
  const states = ['idle', 'running'].map(id => ({
    nodeType: 1,
    id: '',
    parentElement: null,
    getAttribute: name => name === 'data-id' ? id : null,
    classList: classes(),
  }));
  let destination;
  c.onDiagram = (...args) => { destination = args; };

  run('action:diagram?f=./sub.md&hash=next', node, c);
  assert.deepEqual(destination, ['./sub.md', 'next', node]);

  run('action:step?path=idle,running', node, c);
  assert.equal(diagram.dataset.maStep, '0');
  assert.equal(states[0].classList.values.has('ma-step-current'), true);
  run('action:step?path=idle,running', node, c);
  assert.equal(diagram.dataset.maStep, '1');
  assert.equal(states[0].classList.values.has('ma-step-done'), true);
  assert.equal(states[1].classList.values.has('ma-step-current'), true);
});

test('a prose step link scopes to the diagram immediately above it', () => {
  const c = ctx();
  const classes = new Set();
  const state = {
    nodeType: 1,
    id: '',
    parentElement: null,
    getAttribute: name => name === 'data-id' ? 'idle' : null,
    classList: { toggle: (name, on) => on ? classes.add(name) : classes.delete(name) },
  };
  const diagram = {
    dataset: {},
    querySelectorAll: () => [state],
    matches: selector => selector === '.diagram, .mermaid',
    previousElementSibling: null,
  };
  const paragraph = { previousElementSibling: diagram };
  const link = { closest: selector => selector === 'p, li' ? paragraph : null };
  run('action:step?path=idle,running', link, c);
  assert.equal(diagram.dataset.maStep, '0');
  assert.equal(classes.has('ma-step-current'), true);
});
