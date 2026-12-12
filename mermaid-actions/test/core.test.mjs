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

// Minimal Storage and DOM stand-ins: a node is a <g data-id> inside a diagram container with data-i.
const memStorage = () => { const m = new Map(); return { m, getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
const gNode = (id, diagram = '0', cls = []) => {
  const set = new Set(cls);
  return {
    nodeType: 1, id: '', parentElement: null, getAttribute: k => (k === 'data-id' ? id : null),
    closest: sel => (sel === '[data-i]' ? { getAttribute: () => diagram } : null),
    classList: { contains: c => set.has(c), toggle: (c, force = !set.has(c)) => (force ? set.add(c) : set.delete(c), force) },
  };
};
const stored = (s, k) => JSON.parse(s.getItem(k));

test('toggle records its change in ctx.state, keyed by diagram and node id', () => {
  const s = memStorage();
  let changes = 0;
  const state = toggleStore(s, 'doc:a.md', { onChange: () => changes++ });
  const smoke = gNode('smoke', '1');
  const c = { ...ctx(), state };
  run('action:toggle?class=checked', smoke, c);
  assert.equal(smoke.classList.contains('checked'), true);
  assert.deepEqual(stored(s, 'doc:a.md'), { 1: { smoke: { checked: true } } });
  run('action:toggle?class=checked', smoke, c);
  assert.deepEqual(stored(s, 'doc:a.md'), { 1: { smoke: { checked: false } } });
  assert.equal(changes, 2);
  assert.equal(state.has(), true);
  run('action:toggle?class=checked', gNode('x'), ctx());   // no state: still toggles, nothing stored
});

test('the same node id in two diagrams keeps two states', () => {
  const s = memStorage();
  const state = toggleStore(s, 'k');
  run('action:toggle?class=checked', gNode('A', '0'), { ...ctx(), state });
  const first = gNode('A', '0'), second = gNode('A', '1');
  state.apply({ querySelectorAll: () => [first, second] });
  assert.equal(first.classList.contains('checked'), true);
  assert.equal(second.classList.contains('checked'), false);
});

test('toggleStore.apply restores on and off, clear forgets, bad data is ignored', () => {
  const s = memStorage();
  let doc = 'a.md';
  const state = toggleStore(s, () => doc);
  state.set(0, 'smoke', 'checked', true);
  state.set(0, 'fix', 'checked', false);
  const smoke = gNode('smoke'), fix = gNode('fix', '0', ['checked']), other = gNode('other');
  const root = { querySelectorAll: () => [smoke, fix, other] };
  state.apply(root);
  assert.equal(smoke.classList.contains('checked'), true);
  assert.equal(fix.classList.contains('checked'), false);   // off overrides a class set by the doc
  doc = 'b.md';
  assert.equal(state.has(), false);                          // another doc has its own state
  doc = 'a.md';
  state.clear();
  assert.equal(s.getItem('a.md'), null);
  s.setItem('a.md', '{"0":{"smoke":{"bad class":true,"checked":"yes"},"__proto__":{"checked":true}},"1":[]}');
  assert.deepEqual(JSON.parse(JSON.stringify(state.read())), { 0: { ['__proto__']: { checked: true } } });
  state.apply(root);                                         // invalid entries are skipped
  s.setItem('a.md', 'not json');
  assert.equal(state.has(), false);
});

test('toggleStore.prune drops nodes and diagrams the doc no longer has', () => {
  const s = memStorage();
  const state = toggleStore(s, 'k');
  state.set(0, 'smoke', 'checked', true);
  state.set(0, 'gone', 'checked', true);                     // no click line any more
  state.set(0, 'copy', 'checked', true);                     // not a toggle node
  state.set(1, 'b', 'done', true);                           // toggles another class
  state.set(5, 'smoke', 'checked', true);                    // no such diagram
  state.prune([
    'flowchart LR\n  click smoke "action:toggle?class=checked"\n  click copy "action:copy?text=x"',
    'flowchart LR\n  click b "action:toggle?class=checked"',
  ]);
  assert.deepEqual(stored(s, 'k'), { 0: { smoke: { checked: true } } });
  state.prune([]);
  assert.equal(s.getItem('k'), null);                        // nothing left: the key goes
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
  const state = { 0: { smoke: { checked: true }, b: { checked: false }, a: { checked: true }, c: { checked: false } } };
  const { text, changes } = writeState(md, state);
  const out = text.split('\n');
  assert.equal(out[5], '  class c checked');                        // b removed from the shared line; c has no toggle
  assert.equal(out[6], '  class smoke checked');                    // inserted before smoke's click line
  assert.equal(out[7], '  click smoke href "action:toggle?class=checked" "Mark as done"');
  assert.equal(out.at(-1), 'class smoke checked is prose, not a diagram line');
  assert.deepEqual(changes, [
    { diagram: 0, op: '+', line: 'class smoke checked' },
    { diagram: 0, op: '-', line: 'class b,c checked' },
    { diagram: 0, op: '+', line: 'class c checked' },
  ]);
  assert.deepEqual(writeState(text, state).changes, []);           // already written: nothing to do
  assert.equal(writeState(md, {}).text, md);
});

test('writeState writes each diagram its own state', () => {
  const block = '```mermaid\nflowchart LR\n  A --> B\n  click A "action:toggle?class=checked"\n```';
  const md = `${block}\n\ntext\n\n${block}\n`;
  const { text, changes } = writeState(md, { 1: { A: { checked: true } } });
  const [first, second] = text.split('\n\ntext\n\n');
  assert.equal(first, block);                                       // diagram 0 untouched
  assert.match(second, /\n {2}class A checked\n {2}click A /);
  assert.deepEqual(changes, [{ diagram: 1, op: '+', line: 'class A checked' }]);
});

test('writeState removes a lone class line and keeps CRLF line endings', () => {
  const md = '```mermaid\r\nflowchart LR\r\n  x\r\n  class x checked\r\n  click x "action:toggle?class=checked"\r\n```\r\n';
  const { text, changes } = writeState(md, { 0: { x: { checked: false } } });
  assert.equal(text, '```mermaid\r\nflowchart LR\r\n  x\r\n  click x "action:toggle?class=checked"\r\n```\r\n');
  assert.deepEqual(changes, [{ diagram: 0, op: '-', line: 'class x checked' }]);
});
