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
  assert.strictEqual(it.dir, '');                                   // net: unchanged
  assert.deepStrictEqual(it.moves, { adverse: 1, favorable: 1 });   // in between: down, then up
  assert.ok(M.isAdverse(it) && M.isFavorable(it));
  assert.strictEqual(M.facilityDirection([it]), 'mixed');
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

test('a change of CMS chain affiliation during the period is identified from the chain history', () => {
  const tl = timeline({ s: { A: fac({}) }, aff: { A: [[0, '101', 'OLD CHAIN'], [3, '202', 'NEW CHAIN']] } });
  assert.deepStrictEqual(M.chainChanges(tl, 'A', 0, 4), [{ at: 3, from: 'OLD CHAIN', to: 'NEW CHAIN', kind: 'changed' }]);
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

/* ---- Audit findings (December 2026) ---- */
const LIVE = require('./fixtures/monthly_live_examples.json');
const at = d => LIVE.timeline.releases.findIndex(r => r[0] === d);
const liveOpts = { occ: LIVE.occ };
const last = LIVE.timeline.releases.length - 1;

test('live 106151: a facility added during a long period is still compared over the part it was listed', () => {
  const tl = LIVE.timeline;
  const r12 = M.compare(tl, M.presetStart(tl, last, '12m'), last, liveOpts).items;
  const all = M.compare(tl, 0, last, liveOpts).items.filter(i => i.ccn === '106151');
  assert.ok(r12.some(i => i.type === 'fines' && i.events.some(e => e.amount === 17345)));
  assert.ok(all.some(i => i.type === 'added'), 'keeps the entry classification');
  const fines = all.find(i => i.type === 'fines');
  assert.ok(fines && fines.events.some(e => e.amount === 17345), 'the $17,345 fine is still shown over all history');
  const hp = all.find(i => i.type === 'hprd');
  assert.ok(hp && hp.dir === 'bad', 'the staffing decline is still shown');
  assert.strictEqual(tl.releases[hp.detail.startRelease][0], '2024-07-01', 'from the first quarter CMS reported a figure for');
  const lo = at('2024-01-01');
  assert.ok(all.filter(i => i.type !== 'added').every(i => i.partial && i.partial.from === lo && i.partial.to === last), 'coverage is identified');
  // nothing already on file when it was first listed is counted as new
  assert.ok(all.filter(i => i.events && i.type !== 'added').every(i => i.events.every(e => !e.first || e.first.proc > tl.releases[lo][0])));
  assert.strictEqual(M.facilityDirection(all), 'mixed');
  assert.ok(M.applyFilter(all, 'adverse').some(i => i.type === 'fines'));
});

test('live 106151: the Fine ID shown is the one CMS had published by the end release', () => {
  const tl = LIVE.timeline;
  const early = M.compare(tl, at('2025-10-01'), at('2026-03-01'), liveOpts).items.find(i => i.type === 'fines');
  assert.deepStrictEqual(early.events.map(e => [e.amount, e.fineId]), [[17345, '']]);
  const late = M.compare(tl, at('2025-10-01'), last, liveOpts).items.find(i => i.type === 'fines');
  assert.deepStrictEqual(late.events.map(e => [e.amount, e.fineId]), [[17345, '135561']]);
});

test('live 495102: an improvement with an intervening downgrade stays under Adverse changes only', () => {
  const tl = LIVE.timeline;
  const items = M.compare(tl, at('2026-03-01'), last, liveOpts).items;
  const ov = items.find(i => i.type === 'overall');
  assert.deepStrictEqual([ov.old, ov.new, ov.dir], [1, 2, 'good']);
  assert.deepStrictEqual(ov.moves, { adverse: 1, favorable: 2 });
  assert.deepStrictEqual(ov.steps.map(s => [tl.releases[s[0]][0], s[1], s[2]]), [['2026-04-01', 1, 2], ['2026-07-01', 2, 1], ['2026-11-01', 1, 2]]);
  assert.ok(M.applyFilter(items, 'adverse').includes(ov));
  assert.strictEqual(M.facilityDirection(items.filter(i => i.type === 'overall')), 'mixed');
});

function opTimeline(r, b, h) {
  // one facility, two releases reporting different quarters, 100 beds
  const tl = timeline({ releases: [['2026-01-01', null, null, ['2025-07-01', '2025-09-30']], ['2026-04-01', null, null, ['2025-10-01', '2025-12-31']]], s: { A: fac({}) } });
  return [tl, { periods: [['2025-07-01'], ['2025-10-01']], pos: { A: 0 }, r: [r], b: [b || [100, 100]], h: [h || [null, null]] }];
}
const op = (r, b, h, th) => { const [tl, occ] = opTimeline(r, b, h); return M.compare(tl, 0, 1, { occ, thresholds: th }).items; };

test('occupancy threshold is inclusive and exact, in both directions', () => {
  const cases = [[[85, 80.1], false], [[85, 80], true], [[85, 79.9], true], [[80, 84.9], false], [[80, 85], true], [[80, 85.1], true]];
  cases.forEach(([r, mat]) => {
    const it = op(r).find(i => i.type === 'occ');
    assert.ok(it, 'listed under All changes: ' + r);
    assert.strictEqual(it.material, mat, r.join(' -> '));
    assert.strictEqual(it.belowThreshold, !mat);
    assert.strictEqual(it.dir, r[1] > r[0] ? 'good' : 'bad');
  });
});

test('nurse staffing threshold is inclusive and exact, in both directions', () => {
  const cases = [[[3.0, 2.73], false], [[3.0, 2.7], true], [[3.0, 2.69], true], [[3.0, 3.27], false], [[3.0, 3.3], true], [[3.0, 3.31], true]];
  cases.forEach(([h, mat]) => {
    const it = op([80, 80], null, h).find(i => i.type === 'hprd');
    assert.strictEqual(it.material, mat, h.join(' -> '));
    assert.strictEqual(it.dir, h[1] > h[0] ? 'good' : 'bad');
  });
});

test('certified beds and fine revision thresholds are inclusive, in both directions', () => {
  [[100, 96, false], [100, 95, true], [100, 94, true], [100, 104, false], [100, 105, true], [100, 106, true]].forEach(([o, n, mat]) => {
    const tl = timeline({ s: { A: fac({ beds: [[0, o], [1, n]] }) } });
    assert.strictEqual(M.compare(tl, 0, 1).items.find(i => i.type === 'beds').material, mat, o + ' -> ' + n);
  });
  [[4999, false], [5000, true], [5001, true], [-4999, false], [-5000, true], [-5001, true]].forEach(([d, mat]) => {
    const tl = timeline({ s: { A: fac({}) }, fines: { A: [['2025-11-01', 'F1', 0, 4, [[0, 20000], [1, 20000 + d]]]] } });
    const it = M.compare(tl, 0, 1).items.find(i => i.type === 'fine_rev');
    assert.strictEqual(it.material, mat, String(d));
    assert.strictEqual(it.dir, d > 0 ? 'bad' : 'good');
  });
});

test('unchanged occupancy and staffing are never listed, even with zero thresholds', () => {
  const items = op([80, 80], null, [3, 3], { occupancyPts: 0, hprdPct: 0 });
  assert.deepStrictEqual(items.filter(i => i.type === 'occ' || i.type === 'hprd'), []);
  // movements below the precision shown (0.1 point, 0.1%) are unchanged
  assert.deepStrictEqual(op([80, 80.04], null, [3, 3.001], { occupancyPts: 0, hprdPct: 0 }).filter(i => i.type === 'occ' || i.type === 'hprd'), []);
  const small = op([80, 80.1], null, [3, 3.003], { occupancyPts: 0, hprdPct: 0 });
  assert.deepStrictEqual(small.map(i => [i.type, i.material]), [['occ', true], ['hprd', true]]);
});

test('below-threshold operating changes are in All changes but not Material changes', () => {
  const items = op([85, 80.1], null, [3.0, 2.8]);
  assert.deepStrictEqual(items.map(i => i.type).sort(), ['hprd', 'occ']);
  assert.strictEqual(M.applyFilter(items, 'material').length, 0);
  assert.strictEqual(M.applyFilter(items, 'adverse').length, 2);
  assert.ok(items.every(i => i.additional));
});

test('a payment denial extended from 10 to 90 days is adverse and material; a reduction is favorable', () => {
  const tl = timeline({ s: { A: fac({}), B: fac({}) }, den: {
    A: [['2025-12-01', '2026-01-01', 0, 4, [[0, 10], [2, 90]]]],
    B: [['2025-12-02', '2026-01-02', 0, 4, [[0, 90], [2, 60]]], ['2026-02-10', '2026-03-01', 2, 4, [[2, 30]]]] } });
  const items = M.compare(tl, 1, 2).items;
  const a = items.find(i => i.ccn === 'A' && i.type === 'denial_rev');
  assert.deepStrictEqual([a.old, a.new, a.dir, a.material], [10, 90, 'bad', true]);
  assert.deepStrictEqual(a.events[0].moves.map(m => [m[1], m[2], m[3].proc]), [[10, 90, '2026-03-01']]);
  assert.deepStrictEqual([a.events[0].date, a.events[0].start], ['2025-12-01', '2026-01-01']);
  assert.ok(M.applyFilter(items, 'material').includes(a) && M.applyFilter(items, 'adverse').includes(a));
  const b = items.find(i => i.ccn === 'B' && i.type === 'denial_rev');
  assert.deepStrictEqual([b.old, b.new, b.dir], [90, 60, 'good']);
  assert.ok(!M.applyFilter(items, 'adverse').includes(b));
  assert.ok(items.some(i => i.ccn === 'B' && i.type === 'denials'), 'a new denial stays separate from a revision');
});

test('chain affiliation: none to none, first release and same-name ID changes are not changes', () => {
  const tl = timeline({ s: { A: fac({}), B: fac({}), C: fac({}), D: fac({}) }, aff: {
    A: [[1, '', ''], [3, '739', 'STATE VETERANS']], B: [[0, '', ''], [2, '9', '']], C: [[0, '5', 'SAME'], [2, '6', 'SAME']], D: [[0, '5', 'OLD'], [2, '', '']] } });
  assert.deepStrictEqual(M.chainChanges(tl, 'A', 0, 4), [{ at: 3, from: '', to: 'STATE VETERANS', kind: 'reported' }]);
  assert.deepStrictEqual(M.chainChanges(tl, 'A', 0, 1), []);
  assert.deepStrictEqual(M.chainChanges(tl, 'B', 0, 4), []);
  assert.deepStrictEqual(M.chainChanges(tl, 'C', 0, 4), []);
  assert.deepStrictEqual(M.chainChanges(tl, 'D', 0, 4), [{ at: 2, from: 'OLD', to: '', kind: 'not_reported' }]);
});

test('a facility added or removed in the period: entry kept, listed part compared, carried-in events not new', () => {
  const tl = timeline({
    s: { A: fac({ from: 1, presence: [[1, 1]], overall: [[1, 4], [3, 2]] }), B: fac({ presence: [[0, 1], [3, 0]], overall: [[0, 3], [2, 1]] }), C: fac({ from: 1, presence: [[1, 1], [3, 0]] }) },
    fines: { A: [['2025-06-01', '', 1, 4, [[1, 5000]]], ['2026-03-20', 'F5', 3, 4, [[3, 8000]]]] }
  });
  const items = M.compare(tl, 0, 4).items;
  const A = items.filter(i => i.ccn === 'A');
  assert.deepStrictEqual(A.map(i => i.type).sort(), ['added', 'fines', 'overall']);
  assert.deepStrictEqual(A.find(i => i.type === 'fines').events.map(e => e.amount), [8000]);
  assert.deepStrictEqual(A.find(i => i.type === 'overall').partial, { from: 1, to: 4, added: true, dropped: false });
  const B = items.filter(i => i.ccn === 'B');
  assert.deepStrictEqual(B.map(i => [i.type, i.old, i.new]).sort(), [['dropped', null, null], ['overall', 3, 1]]);
  assert.strictEqual(B.find(i => i.type === 'dropped').events[0].at.proc, '2026-05-01');
  assert.deepStrictEqual(items.filter(i => i.ccn === 'C').map(i => i.type).sort(), ['added', 'dropped']);
  // release to release, a facility added at the end release has only its entry
  assert.deepStrictEqual(M.compare(tl, 0, 1).items.filter(i => i.ccn === 'A').map(i => i.type), ['added']);
});

test('a suppressed rating is not a downgrade, even when it returns', () => {
  const tl = timeline({ s: { A: fac({ overall: [[0, 3], [1, null], [3, 3]] }) } });
  const it = M.compare(tl, 0, 4).items[0];
  assert.deepStrictEqual([it.dir, it.moves, it.suppressed, M.isAdverse(it)], ['', { adverse: 0, favorable: 0 }, true, false]);
});

test('Special Focus and abuse icon moves in between are tracked like ratings', () => {
  const tl = timeline({ s: { A: fac({ sff: [[0, 0], [1, 2], [3, 1]], abuse: [[0, 0], [1, 1], [2, 0]] }) } });
  const items = M.compare(tl, 0, 4).items;
  const sff = items.find(i => i.type === 'sff'), ab = items.find(i => i.type === 'abuse');
  assert.deepStrictEqual([sff.dir, sff.moves], ['bad', { adverse: 1, favorable: 1 }]);
  assert.deepStrictEqual([ab.dir, ab.moves, ab.interim], ['', { adverse: 1, favorable: 1 }, true]);
  assert.ok(M.applyFilter(items, 'adverse').length === 2);
});

/* ---- Revisions after first publication in the same period (December 2026 audit) ---- */
test('a denial first published and extended within the period: counted once as new, extension kept separately', () => {
  const tl = timeline({ s: { A: fac({}) }, den: { A: [['2025-12-01', '2026-01-01', 1, 4, [[1, 10], [3, 90]]]] } });
  [[0, 4, true], [2, 4, false]].forEach(([a, b, inside]) => {
    const items = M.compare(tl, a, b).items;
    const nd = items.filter(i => i.type === 'denials'), rv = items.find(i => i.type === 'denial_rev');
    assert.strictEqual(nd.length, inside ? 1 : 0, 'new denial only when first published inside the period');
    if (inside) {
      assert.strictEqual(nd[0].events.length, 1, 'the underlying denial is counted once');
      assert.deepStrictEqual([nd[0].events[0].firstLength, nd[0].events[0].length], [10, 90]);
    }
    assert.ok(rv, 'the extension is kept whether the original denial is inside or before the period');
    assert.strictEqual(rv.events.length, 1);
    const e = rv.events[0];
    assert.deepStrictEqual([e.old, e.length, rv.dir, rv.material], [10, 90, 'bad', true]);
    assert.deepStrictEqual(e.moves.map(m => [m[0], m[1], m[2], m[3].proc, m[3].pub]), [[3, 10, 90, '2026-05-01', '2026-05-27']]);
    assert.strictEqual(e.newInPeriod ? e.newInPeriod.proc : null, inside ? '2026-02-01' : null);
    assert.ok(M.applyFilter(items, 'material').includes(rv) && M.applyFilter(items, 'adverse').includes(rv));
  });
});

test('a denial revised twice after first publication keeps every revision', () => {
  const tl = timeline({ s: { A: fac({}) }, den: { A: [['2025-12-01', '2026-01-01', 1, 4, [[1, 10], [2, 40], [4, 30]]]] } });
  const rv = M.compare(tl, 0, 4).items.find(i => i.type === 'denial_rev');
  assert.deepStrictEqual(rv.events[0].moves.map(m => [m[1], m[2]]), [[10, 40], [40, 30]]);
  assert.deepStrictEqual([rv.old, rv.new, rv.dir], [10, 30, 'bad']);
  assert.deepStrictEqual(rv.moves, { adverse: 1, favorable: 1 });
});

test('a fine first published and revised within the period: one new fine, revisions kept, no double count', () => {
  const tl = timeline({ s: { A: fac({}) }, fines: { A: [['2026-01-10', 'F1', 1, 4, [[1, 20000], [3, 30000], [4, 26000]]]] } });
  const items = M.compare(tl, 0, 4).items;
  const nf = items.filter(i => i.type === 'fines'), rv = items.find(i => i.type === 'fine_rev');
  assert.strictEqual(nf.length, 1);
  assert.strictEqual(nf[0].events.length, 1, 'the penalty is counted once');
  assert.deepStrictEqual([nf[0].events[0].firstAmount, nf[0].events[0].amount], [20000, 26000]);
  assert.strictEqual(rv.events.length, 1);
  const e = rv.events[0];
  assert.deepStrictEqual(e.moves.map(m => [m[1], m[2], m[3].proc]), [[20000, 30000, '2026-05-01'], [30000, 26000, '2026-06-01']]);
  assert.strictEqual(e.newInPeriod.proc, '2026-02-01');
  assert.deepStrictEqual(rv.moves, { adverse: 1, favorable: 1 });
  assert.ok(M.applyFilter(items, 'adverse').includes(rv));
  // over the release of the revision only, it is an ordinary revision of an existing fine
  const one = M.compare(tl, 2, 3).items;
  assert.deepStrictEqual(one.map(i => i.type), ['fine_rev']);
  assert.ok(!one[0].events[0].newInPeriod);
});

test('a fine published once and never revised has no revision entry', () => {
  const tl = timeline({ s: { A: fac({}) }, fines: { A: [['2026-01-10', 'F1', 1, 4, [[1, 20000]]]] } });
  assert.deepStrictEqual(M.compare(tl, 0, 4).items.map(i => i.type), ['fines']);
});

test('live 245596: the 4 to 28 day denial extension is shown over 6 months, 12 months and all history', () => {
  const tl = LIVE.timeline, rel = i => tl.releases[i][0];
  const may = at('2026-05-01'), jun = at('2026-06-01');
  ['6m', '12m', 'all'].forEach(p => {
    const a = p === 'all' ? 0 : M.presetStart(tl, last, p);
    const items = M.compare(tl, a, last, liveOpts).items.filter(i => i.ccn === '245596');
    const rv = items.find(i => i.type === 'denial_rev');
    assert.ok(rv, p + ': extension present');
    assert.deepStrictEqual(rv.events.map(e => [e.date, e.start, e.old, e.length]), [['2024-12-12', '2025-01-10', 4, 28]], p);
    const m = rv.events[0].moves;
    assert.deepStrictEqual(m.map(x => [rel(x[0]), x[1], x[2], x[2] - x[1], x[3].pub]), [['2026-06-01', 4, 28, 24, '2026-06-24']], p);
    assert.deepStrictEqual([rv.dir, rv.material], ['bad', true]);
    assert.ok(M.applyFilter(items, 'material').includes(rv) && M.applyFilter(items, 'adverse').includes(rv), p);
    const nd = items.filter(i => i.type === 'denials');
    if (a < may) {
      assert.strictEqual(nd.length, 1, p + ': one new denial');
      const ev = nd[0].events.filter(e => e.date === '2024-12-12');
      assert.deepStrictEqual(ev.map(e => [e.firstLength, e.length, e.first.proc]), [[4, 28, '2026-05-01']], p + ': counted once');
      assert.strictEqual(rv.events[0].newInPeriod.proc, '2026-05-01');
    } else {
      assert.strictEqual(nd.length, 0, p + ': on file at the start, so not new');
      assert.ok(!rv.events[0].newInPeriod);
    }
  });
  assert.ok(jun > may);
});

test('live 245596: fines first published in May 2026 and revised later keep their revision history once', () => {
  const tl = LIVE.timeline, rel = i => tl.releases[i][0];
  const items = M.compare(tl, 0, last, liveOpts).items.filter(i => i.ccn === '245596');
  const nf = items.find(i => i.type === 'fines'), rv = items.find(i => i.type === 'fine_rev');
  const ids = nf.events.map(e => e.fineId);
  assert.strictEqual(new Set(ids).size, ids.length, 'each penalty counted once');
  const byId = id => rv.events.find(e => e.fineId === id);
  assert.deepStrictEqual(byId('138414').moves.map(m => [rel(m[0]), m[1], m[2]]), [['2026-06-01', 216000, 107550]]);
  assert.deepStrictEqual(byId('138237').moves.map(m => [rel(m[0]), m[1], m[2]]), [['2026-10-01', 15940, 10361]]);
  assert.strictEqual(byId('138414').newInPeriod.proc, '2026-05-01');
  assert.deepStrictEqual(nf.events.filter(e => e.fineId === '138414').map(e => [e.firstAmount, e.amount]), [[216000, 107550]]);
});

/* ---- Portfolio rating history ---- */
test('rating history: one value per facility and release; suppressed and unlisted are blank, never zero', () => {
  const tl = timeline({ s: {
    A: fac({ overall: [[0, 3], [2, 1], [4, 2]], health: [[0, 2]], staffing: [[0, 4], [3, null]], qm: [[0, 5]] }),
    B: fac({ from: 2, overall: [[2, 5]], health: [[2, 4]], staffing: [[2, 4]], qm: [[2, 4]], presence: [[2, 1]] }),
    C: fac({ overall: [[0, 4]], presence: [[0, 1], [3, 0]] }) } });
  const h = M.ratingHistory(tl, ['A', 'B', 'C', 'ZZZ', 'A']);
  assert.deepStrictEqual(h.dates, ['2026-01-01', '2026-02-01', '2026-03-01', '2026-05-01', '2026-06-01']);
  assert.deepStrictEqual(Object.keys(h.facilities), ['A', 'B', 'C'], 'unknown CCNs are left out and a repeat is counted once');
  assert.deepStrictEqual(h.facilities.A.overall, [3, 3, 1, 1, 2]);
  assert.deepStrictEqual(h.facilities.A.staffing, [4, 4, 4, null, null], 'suppressed is blank');
  assert.deepStrictEqual(h.facilities.B.overall, [null, null, 5, 5, 5], 'blank before CMS first listed it');
  assert.deepStrictEqual(h.facilities.C.overall, [4, 4, 4, null, null], 'blank after it left the CMS list');
  assert.deepStrictEqual(h.average.overall, [3.5, 3.5, 3.33, 3, 3.5]);
  assert.deepStrictEqual(h.rated.overall, [2, 2, 3, 2, 2]);
  assert.deepStrictEqual(h.rated.staffing, [2, 2, 3, 1, 1]);
  assert.deepStrictEqual(h.listed, [2, 2, 3, 2, 2]);
});

test('rating history: live 495102 matches the facility page history for every release', () => {
  const tl = LIVE.timeline, h = M.ratingHistory(tl, ['495102']);
  assert.strictEqual(h.dates.length, 33);
  assert.deepStrictEqual(h.facilities['495102'].overall, [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 2, 2, 1, 1, 1, 1, 1, 2, 2, 2, 1, 1, 2, 2, 2, 1, 1, 1, 1, 2]);
  assert.deepStrictEqual(h.average.overall, h.facilities['495102'].overall);
  assert.deepStrictEqual(M.ratingHistory(tl, []).average.overall.every(v => v === null), true);
});
