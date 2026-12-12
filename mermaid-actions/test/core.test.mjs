// node --test mermaid-actions/test/core.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { register, run, parseClicks, nodeIdOf, toggleStore, writeState } from '../mermaid-actions.js';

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

test('nodeIdOf reads data-id (Pele) and flowchart-<id>-<n> (mermaid.js)', () => {
  const el = (attrs, parent = null) => ({ nodeType: 1, id: attrs.id ?? '', parentElement: parent, getAttribute: k => attrs[k] ?? null });
  const g = el({ 'data-id': 'deploy' });
  assert.equal(nodeIdOf(el({}, g)).id, 'deploy');
  const m = el({ id: 'flowchart-my-node-3' });
  assert.equal(nodeIdOf(el({}, m)).id, 'my-node');
  assert.equal(nodeIdOf(el({})), null);
});

// Minimal Storage and DOM stand-ins: a node is a <g data-id> with a classList.
const memStorage = () => { const m = new Map(); return { m, getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
const gNode = (id, cls = []) => {
  const set = new Set(cls);
  return {
    nodeType: 1, id: '', parentElement: null, getAttribute: k => (k === 'data-id' ? id : null),
    classList: { contains: c => set.has(c), toggle: (c, force = !set.has(c)) => (force ? set.add(c) : set.delete(c), force) },
  };
};

test('toggle records its change in ctx.state, keyed by doc and node id', () => {
  const s = memStorage();
  const state = toggleStore(s, 'doc:a.md');
  const smoke = gNode('smoke');
  const c = { ...ctx(), state };
  run('action:toggle?class=checked', smoke, c);
  assert.equal(smoke.classList.contains('checked'), true);
  assert.deepEqual(JSON.parse(s.getItem('doc:a.md')), { smoke: { checked: true } });
  run('action:toggle?class=checked', smoke, c);
  assert.deepEqual(JSON.parse(s.getItem('doc:a.md')), { smoke: { checked: false } });
  run('action:toggle?class=checked', gNode('x'), ctx());   // no state: still toggles, nothing stored
});

test('toggleStore.apply restores on and off, clear forgets, bad data is ignored', () => {
  const s = memStorage();
  let doc = 'a.md';
  const state = toggleStore(s, () => doc);
  state.set('smoke', 'checked', true);
  state.set('fix', 'checked', false);
  const smoke = gNode('smoke'), fix = gNode('fix', ['checked']), other = gNode('other');
  const root = { querySelectorAll: () => [smoke, fix, other] };
  state.apply(root);
  assert.equal(smoke.classList.contains('checked'), true);
  assert.equal(fix.classList.contains('checked'), false);   // off overrides a class set by the doc
  doc = 'b.md';
  assert.deepEqual(Object.keys(state.read()), []);           // another doc has its own state
  doc = 'a.md';
  state.clear();
  assert.equal(s.getItem('a.md'), null);
  s.setItem('a.md', '{"smoke":{"bad class":true,"__proto__":1}}');
  state.apply(root);                                         // invalid class names are skipped
  s.setItem('a.md', 'not json');
  assert.deepEqual(Object.keys(state.read()), []);
});

test('writeState adds and removes class lines only for toggle nodes, and is idempotent', () => {
  const md = [
    '# Doc',
    '',
    '```mermaid',
    'flowchart LR',
    '  a --> smoke --> b --> c',
    '  class b,c checked',
    '  click smoke href "action:toggle?class=checked" "Mark as done"',
    '  click b href "action:toggle?class=checked"',
    '  click a href "action:copy?text=x"',
    '```',
    '',
    'class smoke checked is prose, not a diagram line',
  ].join('\n');
  const state = { smoke: { checked: true }, b: { checked: false }, a: { checked: true }, c: { checked: false } };
  const { text, changes } = writeState(md, state);
  const out = text.split('\n');
  assert.equal(out[5], '  class c checked');                        // b removed from the shared line; c has no toggle
  assert.equal(out[6], '  class smoke checked');                    // inserted before smoke's click line
  assert.equal(out[7], '  click smoke href "action:toggle?class=checked" "Mark as done"');
  assert.equal(out.at(-1), 'class smoke checked is prose, not a diagram line');
  assert.deepEqual(changes, [
    { op: '+', line: 'class smoke checked' },
    { op: '-', line: 'class b,c checked' },
    { op: '+', line: 'class c checked' },
  ]);
  assert.deepEqual(writeState(text, state).changes, []);           // already written: nothing to do
  assert.equal(writeState(md, {}).text, md);
});

test('writeState removes a lone class line and keeps CRLF line endings', () => {
  const md = '```mermaid\r\nflowchart LR\r\n  x\r\n  class x checked\r\n  click x "action:toggle?class=checked"\r\n```\r\n';
  const { text, changes } = writeState(md, { x: { checked: false } });
  assert.equal(text, '```mermaid\r\nflowchart LR\r\n  x\r\n  click x "action:toggle?class=checked"\r\n```\r\n');
  assert.deepEqual(changes, [{ op: '-', line: 'class x checked' }]);
});
