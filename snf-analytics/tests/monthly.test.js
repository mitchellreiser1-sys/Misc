const test = require('node:test');
const assert = require('node:assert');
const M = require('../site/monthly.js');

// A small release history. Positions: 0 Jan, 1 Feb, 2 Mar, 3 May (no April release), 4 Jun.
const FIELDS = ['overall', 'health', 'staffing', 'qm', 'sff', 'abuse', 'chow', 'beds', 'ij', 'harm', 'fine_total', 'denials'];
function fac(o) {
  // o: {field: [[i, v], ...]}, presence: [[i, 1|0], ...]
  return FIELDS.map(f => o[f] || [[o.from || 0, f === 'beds' ? 100 : f === 'sff' || f === 'abuse' || f === 'chow' || f === 'ij' || f === 'harm' || f === 'fine_total' || f === 'denials' ? 0 : 3]]).concat([o.presence || [[o.from || 0, 1]]]);
}
function timeline(extra) {
  return Object.assign({
    releases: [['2026-01-01', '2026-01-28', 'CMS archive date', ['2025-07-01', '2025-09-30']],
      ['2026-02-01', '2026-02-25', 'CMS archive date', ['2025-07-01', '2025-09-30']],
      ['2026-03-01', '2026-03-25', 'CMS archive date', ['2025-10-01', '2025-12-31']],
      ['2026-05-01', '2026-05-27', 'CMS archive date', ['2025-10-01', '2025-12-31']],
      ['2026-06-01', '2026-07-02', 'CMS catalog release date', ['2026-01-01', '2026-03-31']]],
    fields: FIELDS, s: {}, cites: {}, fines: {}, den: {}, aff: {}, tx: [], chowv: []
  }, extra);
}
const types = (r, ccn) => r.items.filter(i => !ccn || i.ccn === ccn).map(i => i.type).sort();

test('a downgrade and recovery inside the period is shown, though the net rating did not change', () => {
  const tl = timeline({ s: { A: fac({ overall: [[0, 3], [2, 1], [4, 3]] }) } });
  const r = M.compare(tl, 0, 4);
  const it = r.items.find(i => i.type === 'overall');
  assert.strictEqual(it.interim, true);
  assert.strictEqual(it.dir, 'bad');
  assert.deepStrictEqual(it.steps, [[2, 3, 1], [4, 1, 3]]);
  // over one release the same facility shows only that step
  assert.deepStrictEqual(M.compare(tl, 1, 2).items.map(i => [i.type, i.old, i.new, !!i.interim]), [['overall', 3, 1, false]]);
});

test('a suppressed rating is never zero stars and has no direction', () => {
  const tl = timeline({ s: { A: fac({ overall: [[0, 3], [1, null]] }) } });
  const it = M.compare(tl, 0, 1).items[0];
  assert.deepStrictEqual([it.type, it.old, it.new, it.dir], ['overall', 3, null, '']);
  assert.strictEqual(it.material, true);
});

test('a new fine is found even when an older fine aged out in the same release', () => {
  const tl = timeline({
    s: { A: fac({ fine_total: [[0, 10000], [1, 7000]] }) },
    fines: { A: [['2023-01-05', '', 0, 0, [[0, 10000]]], ['2026-01-20', 'F9', 1, 4, [[1, 7000]]]] }
  });
  const it = M.compare(tl, 0, 1).items.find(i => i.type === 'fines');
  assert.strictEqual(it.events.length, 1);
  assert.strictEqual(it.events[0].amount, 7000);
  assert.deepStrictEqual([it.old, it.new], [10000, 7000]);
});

test('a revised fine with the same Fine ID is a revision, material only at $5,000 or more', () => {
  const tl = timeline({
    s: { A: fac({}), B: fac({}) },
    fines: { A: [['2025-11-01', 'F1', 0, 4, [[0, 20000], [2, 20239]]]], B: [['2025-11-02', 'F2', 0, 4, [[0, 20000], [2, 26000]]]] }
  });
  const r = M.compare(tl, 1, 2);
  const a = r.items.find(i => i.ccn === 'A'), b = r.items.find(i => i.ccn === 'B');
  assert.deepStrictEqual([a.type, a.old, a.new, a.material, a.dir], ['fine_rev', 20000, 20239, false, 'bad']);
  assert.deepStrictEqual([b.type, b.material], ['fine_rev', true]);
  assert.deepStrictEqual(M.applyFilter(r.items, 'material').map(i => i.ccn), ['B']);
  assert.deepStrictEqual(M.applyFilter(r.items, 'all').length, 2);
  // a new fine below $5,000 is still material
  const t2 = timeline({ s: { A: fac({}) }, fines: { A: [['2026-02-10', 'F3', 2, 4, [[2, 650]]]] } });
  assert.strictEqual(M.compare(t2, 1, 2).items[0].material, true);
});

test('a fine revised after the end release is shown at the amount published by then (no look-ahead)', () => {
  const tl = timeline({ s: { A: fac({}) }, fines: { A: [['2026-02-10', 'F3', 2, 4, [[2, 8000], [4, 12000]]]] } });
  const ev = M.compare(tl, 1, 3).items[0].events[0];
  assert.deepStrictEqual([ev.amount, ev.firstAmount], [8000, 8000]);
  const ev2 = M.compare(tl, 1, 4).items[0].events[0];
  assert.deepStrictEqual([ev2.amount, ev2.firstAmount], [12000, 8000]);
});

test('an event that occurred before the period but was first published in it is included and labeled', () => {
  const tl = timeline({ s: { A: fac({}) }, cites: { A: [['2025-11-14', 'F0689', 2, 4, [[2, 'G']]]] } });
  const it = M.compare(tl, 1, 4).items.find(i => i.type === 'harm');
  assert.strictEqual(it.events[0].before, true);
  assert.deepStrictEqual([it.events[0].first.proc, it.events[0].first.pub], ['2026-03-01', '2026-03-25']);
  assert.strictEqual(M.compare(tl, 2, 4).items.length, 0);      // already published at the start
});

test('several citations from one survey are separate events of one facility change', () => {
  const tl = timeline({ s: { A: fac({ harm: [[0, 0], [2, 2]] }) }, cites: { A: [['2026-02-03', 'F0689', 2, 4, [[2, 'G']]], ['2026-02-03', 'F0880', 2, 4, [[2, 'G']]]] } });
  const r = M.compare(tl, 1, 2);
  assert.deepStrictEqual(types(r), ['harm']);
  assert.strictEqual(r.items[0].events.length, 2);
});

test('a citation raised to immediate jeopardy counts once as immediate jeopardy', () => {
  const tl = timeline({ s: { A: fac({}) }, cites: { A: [['2025-12-01', 'F0600', 0, 4, [[0, 'G'], [3, 'J']]]] } });
  const it = M.compare(tl, 1, 4).items;
  assert.deepStrictEqual(it.map(i => i.type), ['ij']);
  assert.strictEqual(it[0].events[0].raisedFrom, 'G');
});

test('all available history counts every event once', () => {
  const tl = timeline({ s: { A: fac({}) }, cites: { A: [['2026-01-10', 'F0689', 1, 4, [[1, 'G']]]] }, fines: { A: [['2026-01-10', 'F7', 1, 4, [[1, 900]]]] } });
  const r = M.compare(tl, 0, 4);
  assert.strictEqual(r.items.find(i => i.type === 'harm').events.length, 1);
  assert.strictEqual(r.items.find(i => i.type === 'fines').events.length, 1);
  assert.strictEqual(M.presetStart(tl, 4, 'all'), 0);
});

test('missing monthly releases are listed and presets use the nearest earlier release', () => {
  const tl = timeline({ s: { A: fac({}) } });
  assert.deepStrictEqual(M.compare(tl, 0, 4).meta.gaps, ['2026-04']);
  assert.strictEqual(M.presetStart(tl, 4, 'prev'), 3);
  assert.strictEqual(M.presetStart(tl, 4, '3m'), 2);       // March 2026: no release for April
  assert.strictEqual(M.presetStart(tl, 4, 'ytd'), 0);      // no 2025 release on hand: the earliest
  assert.strictEqual(M.presetStart(tl, 4, '24m'), 0);
});

test('facilities entering and leaving the list, and one with too little history', () => {
  const tl = timeline({ s: { NEW: fac({ from: 2, presence: [[2, 1]] }), GONE: fac({ presence: [[0, 1], [3, 0]] }) },
    cites: { NEW: [['2025-06-01', 'F0689', 2, 4, [[2, 'G']]]] } });
  const r = M.compare(tl, 0, 4);
  assert.deepStrictEqual(r.items.map(i => [i.ccn, i.type]).sort(), [['GONE', 'dropped'], ['NEW', 'added']]);   // its older citation is not new
  assert.deepStrictEqual(types(M.compare(tl, 2, 4), 'NEW'), ['harm'].slice(0, 0));
});

test('a facility with good and bad news is mixed, and a better rating never hides a new citation', () => {
  const tl = timeline({ s: { A: fac({ overall: [[0, 2], [2, 3]] }) }, cites: { A: [['2026-02-20', 'F0689', 2, 4, [[2, 'G']]]] } });
  const r = M.compare(tl, 1, 2);
  assert.deepStrictEqual(types(r), ['harm', 'overall']);
  assert.strictEqual(M.facilityDirection(r.items), 'mixed');
  assert.deepStrictEqual(M.applyFilter(r.items, 'adverse').map(i => i.type), ['harm']);
});

test('repeated quarterly figures are not a change; a new quarter is, and a bed change alone is flagged', () => {
  const occ = { periods: [['2025-07-01', '2025-09-30'], ['2025-10-01', '2025-12-31'], ['2026-01-01', '2026-03-31']], pos: { A: 0, B: 1 },
    r: [[80, 80, 80], [90, 90, 60]], b: [[100, 100, 90], [100, 100, 100]], h: [[3.5, 3.5, 3.5], [4.0, 4.0, 3.0]] };
  const tl = timeline({ s: { A: fac({ beds: [[0, 100], [4, 90]] }), B: fac({}) } });
  assert.strictEqual(M.compare(tl, 0, 1, { occ }).items.length, 0);   // same quarter in both releases
  assert.strictEqual(M.compare(tl, 2, 3, { occ }).items.length, 0);
  const r = M.compare(tl, 3, 4, { occ });
  const a = r.items.filter(i => i.ccn === 'A'), b = r.items.filter(i => i.ccn === 'B');
  assert.deepStrictEqual(a.map(i => i.type).sort(), ['beds', 'occ']);
  const occA = a.find(i => i.type === 'occ');
  assert.strictEqual(occA.detail.bedsOnly, true);                     // census unchanged, beds changed
  assert.strictEqual(a.find(i => i.type === 'beds').material, true);
  assert.deepStrictEqual(b.map(i => [i.type, i.dir]).sort(), [['hprd', 'bad'], ['occ', 'bad']]);
  assert.ok(r.items.every(i => i.additional));
});

test('ownership transactions: newly reported against publication dates, effective in period, never after the end', () => {
  const tl = timeline({ s: { A: fac({}) }, tx: [0, 1, 2],
    chowv: [['2025-12-01', '2026-01-02', '2026-01-20'], ['2026-03-01', '2026-04-01', '2026-04-20'], ['2026-06-01', '2026-07-17', '2026-08-24']] });
  const rows = [[0, '2025-10-01', 'OLD BUYER LLC', 'S', 'Change of ownership', '', ''], [0, '2025-11-15', 'LATE REPORT LLC', 'S', 'Change of ownership', '', ''],
    [0, '2026-05-01', 'FUTURE LLC', 'S', 'Change of ownership', '', '']];
  const opt = { tx: rows, ccnAt: () => 'A' };
  // February (published 2/25) to June (published 7/2): the April version is in; the August version is not
  const ev = M.compare(tl, 1, 4, opt).items.find(i => i.type === 'tx').events;
  assert.deepStrictEqual(ev.map(e => [e.buyer, e.newly, e.effective, e.before]), [['LATE REPORT LLC', true, false, true]]);
  // the January version's catalog date (1/20) falls before January's publication (1/28) though after its processing date
  assert.strictEqual(M.compare(tl, 0, 1, opt).items.length, 0);
});

test('a change of operator during the period is identified from the chain history', () => {
  const tl = timeline({ s: { A: fac({}) }, aff: { A: [[0, '101', 'OLD CHAIN'], [3, '202', 'NEW CHAIN']] } });
  assert.deepStrictEqual(M.chainChanges(tl, 'A', 0, 4), [{ at: 3, from: 'OLD CHAIN', to: 'NEW CHAIN' }]);
  assert.deepStrictEqual(M.chainAt(tl, 'A', 1), { id: '101', name: 'OLD CHAIN' });
  assert.deepStrictEqual(M.chainChanges(tl, 'A', 3, 4), []);
});

test('a citation that left CMS\'s file and came back is one event over a long period, and noted over a short one', () => {
  const tl = timeline({
    s: { A: fac({ harm: [[0, 0], [1, 1], [2, 0], [3, 1]] }) },
    cites: { A: [['2025-12-10', 'F0689', 1, 1, [[1, 'G']]], ['2025-12-10', 'F0689', 3, 4, [[3, 'G']]]] }
  });
  const all = M.compare(tl, 0, 4).items.find(i => i.type === 'harm');
  assert.strictEqual(all.events.length, 1);
  assert.strictEqual(all.events[0].first.proc, '2026-02-01');
  assert.strictEqual(all.events[0].returned.proc, '2026-05-01');
  const late = M.compare(tl, 2, 4).items.find(i => i.type === 'harm');
  assert.strictEqual(late.events.length, 1);
  assert.strictEqual(late.events[0].previously.proc, '2026-02-01');
  // release to release, the return is new, as in the release comparison
  assert.strictEqual(M.compare(tl, 2, 3).items.find(i => i.type === 'harm').events.length, 1);
});

test('a fine with the same Fine ID that returns is not counted twice', () => {
  const tl = timeline({
    s: { A: fac({}) },
    fines: { A: [['2025-12-01', 'F7', 1, 1, [[1, 9000]]], ['2025-12-01', 'F7', 3, 4, [[3, 9000]]]] }
  });
  const it = M.compare(tl, 0, 4).items.find(i => i.type === 'fines');
  assert.strictEqual(it.events.length, 1);
});
