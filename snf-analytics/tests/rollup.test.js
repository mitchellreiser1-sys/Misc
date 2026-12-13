const test = require('node:test');
const assert = require('node:assert');
const { summarize, parseCcns, IX, scoreAtPercentile, countAtOrAbove, countTopTier, tierOf, tierCounts, ratingMove, sffMove, occupancyUsable, marketOccupancy } = require('../site/rollup.js');

function row(o) {
  const r = new Array(32).fill(null);
  Object.keys(o).forEach(k => { r[IX[k]] = o[k]; });
  return r;
}

test('ratings use a simple average of rated facilities only', () => {
  const s = summarize([row({ overall: 2 }), row({ overall: 5 }), row({ overall: null })]);
  assert.strictEqual(s.ratings.overall.avg, 3.5);
  assert.strictEqual(s.ratings.overall.n, 2);
  assert.deepStrictEqual(s.distribution.overall, { 1: 0, 2: 1, 3: 0, 4: 0, 5: 1, unrated: 1 });
});

test('no rated facilities gives not available, never zero', () => {
  const s = summarize([row({ overall: null })]);
  assert.strictEqual(s.ratings.overall.avg, null);
  assert.strictEqual(s.occupancy, null);
});

test('occupancy matches numerator and denominator facilities', () => {
  const s = summarize([row({ beds: 100, residents: 80 }), row({ beds: 50, residents: null }), row({ beds: 100, residents: 90 })]);
  assert.strictEqual(s.beds, 250);
  assert.strictEqual(s.residents, 170);
  assert.strictEqual(s.occupancy, 170 / 200);
  assert.strictEqual(s.occupancyFacilities, 2);
});

test('counts and sums', () => {
  const s = summarize([
    row({ sff: 'SFF', abuse: 1, chow: 1, fines: 2, fineTotal: 1000.5, denials: 1, harm: 1, jeopardy: 2, overall: 1 }),
    row({ sff: 'SFF Candidate', abuse: 0, chow: 0, fines: 1, fineTotal: 500, denials: 0, harm: 0, jeopardy: 0 }),
    row({ sff: '', abuse: 0 })
  ]);
  assert.strictEqual(s.facilities, 3);
  assert.strictEqual(s.sff, 1);
  assert.strictEqual(s.sffCandidates, 1);
  assert.strictEqual(s.abuse, 1);
  assert.strictEqual(s.chow, 1);
  assert.strictEqual(s.fines, 3);
  assert.strictEqual(s.fineTotal, 1500.5);
  assert.strictEqual(s.denials, 1);
  assert.strictEqual(s.jeopardy, 2);
  assert.strictEqual(s.facilitiesWithJeopardy, 1);
  assert.strictEqual(s.oneStar, 1);
});

test('parseCcns pads Excel-stripped zeros, dedupes, ignores junk', () => {
  assert.deepStrictEqual(parseCcns('15009, 015009\n335757; 01A193 abc 1234567'), ['015009', '335757', '01A193']);
  assert.deepStrictEqual(parseCcns(''), []);
});

test('risk rollup and percentile threshold', () => {
  const rows = [row({ risk: 10, repeats: 1 }), row({ risk: 50, repeats: 2 }), row({ risk: null })];
  const s = summarize(rows);
  assert.strictEqual(s.risk.avg, 30);
  assert.strictEqual(s.risk.n, 2);
  assert.strictEqual(s.repeats, 3);
  const table = { 0: 0, 10: 40, 50: 90, 60: 95 };
  assert.strictEqual(scoreAtPercentile(table, 90), 50);
  assert.strictEqual(scoreAtPercentile(table, 99), null);
  assert.strictEqual(countAtOrAbove(rows, 50), 1);
  assert.strictEqual(countAtOrAbove(rows, null), 0);
});

test('top tier counts high scores and any special focus status', () => {
  const rows = [row({ risk: 50 }), row({ risk: 28, sff: 'SFF Candidate' }), row({ risk: 10, sff: 'SFF' }), row({ risk: 44, sff: '' }), row({ risk: null })];
  assert.strictEqual(countTopTier(rows, 45), 3);
});

test('tier counts follow score ranges and the special focus rule', () => {
  const tiers = [[0, 14, 'Low Risk'], [15, 29, 'Moderate Risk'], [30, 44, 'Elevated Risk'], [45, 100, 'Very High Risk']];
  const rows = [row({ risk: 0 }), row({ risk: 14 }), row({ risk: 15 }), row({ risk: 44 }), row({ risk: 45 }),
    row({ risk: 28, sff: 'SFF Candidate' }), row({ risk: 5, sff: 'SFF' }), row({ risk: null })];
  assert.deepStrictEqual(tierCounts(rows, tiers), [2, 1, 1, 3]);
  assert.strictEqual(tierOf(row({ risk: 28, sff: 'SFF Candidate' }), tiers), 3);
  assert.strictEqual(tierOf(row({ risk: null }), tiers), null);
  assert.strictEqual(tierCounts(rows, tiers).reduce((a, b) => a + b, 0), 7);   // the unscored facility is not counted
});

// Regression cases from the December 2026 outside audit
test('a newly published rating is not a downgrade (Eaton Creek 445262, Waterview Heights 335082)', () => {
  assert.strictEqual(ratingMove(null, 1), 'published');   // not rated to 1 star
  assert.strictEqual(ratingMove(3, 1), 'down');
  assert.strictEqual(ratingMove(1, 3), 'up');
  assert.strictEqual(ratingMove(1, null), 'withheld');    // Arcadia Care Havana: 1 star to not rated
  assert.strictEqual(ratingMove(2, 2), 'same');
  assert.strictEqual(ratingMove(null, null), 'none');
});

test('Special Focus transitions are named for what happened', () => {
  assert.strictEqual(sffMove('SFF', 'SFF Candidate'), 'stepped_down');   // Eaton Creek, Waterview Heights
  assert.strictEqual(sffMove('SFF Candidate', 'SFF'), 'escalated');      // Arcadia Care Havana
  assert.strictEqual(sffMove('None', 'SFF Candidate'), 'new_candidate');
  assert.strictEqual(sffMove('None', 'SFF'), 'new_sff');
  assert.strictEqual(sffMove('SFF', 'None'), 'removed');
  assert.strictEqual(sffMove('SFF Candidate', 'None'), 'removed');
  assert.strictEqual(sffMove('SFF', 'SFF'), 'same');
});

test('occupancy above 100% is shown but never ranked or averaged (Meadow Lake 676286: 29.8 residents, 20 beds)', () => {
  assert.strictEqual(occupancyUsable(29.8 / 20), false);
  assert.strictEqual(occupancyUsable(1), true);
  assert.strictEqual(occupancyUsable(null), false);
  const pairs = [[29.8, 20], [80, 100], [60, 100], [null, 50], [10, 0]];
  const raw = marketOccupancy(pairs, false), adj = marketOccupancy(pairs, true);
  assert.strictEqual(raw.n, 3);
  assert.ok(Math.abs(raw.occ - 169.8 / 220) < 1e-9);       // the raw CMS figure is preserved, not capped
  assert.strictEqual(adj.n, 2);
  assert.ok(Math.abs(adj.occ - 0.7) < 1e-9);
  assert.strictEqual(adj.leftOut, 1);
  assert.strictEqual(adj.leftBeds, 20);                    // what was left out is disclosed
});
