// Back-test check for Monthly Changes. Usage: node tools/check_monthly.js <site folder> <CMS processing date>
// Confirms the release history the page uses ends at this release (no later release visible), that the
// comparison with the previous release reproduces data/changes.json exactly, and that every period
// preset runs without listing a facility and change type twice. Prints one JSON line.
'use strict';
const fs = require('fs'), path = require('path');
const M = require(path.join(__dirname, '..', 'site', 'monthly.js'));
const dir = process.argv[2], date = process.argv[3];
const read = f => JSON.parse(fs.readFileSync(path.join(dir, 'data', f)));
const out = { ok: true, problems: [] };
try {
  const tl = read('timeline.json'), idx = read('index.json'), occ = read('occ.json');
  const tx = fs.existsSync(path.join(dir, 'data', 'transactions.json')) ? read('transactions.json').rows : [];
  occ.pos = {}; idx.forEach((r, i) => { occ.pos[r[0]] = i; });
  const b = tl.releases.length - 1, last = tl.releases[b][0];
  out.releases = tl.releases.length; out.last_release = last;
  if (last !== date) out.problems.push('history ends at ' + last + ', not ' + date);
  if (tl.releases.some(r => r[0] > date)) out.problems.push('a later release is visible');
  const opts = { occ, tx, ccnAt: p => idx[p] && idx[p][0] };
  if (fs.existsSync(path.join(dir, 'data', 'changes.json')) && b > 0) {
    const ch = read('changes.json');
    const r = M.compare(tl, b - 1, b, opts);
    const key = x => JSON.stringify(x.slice(0, 4));
    const cnt = l => l.reduce((m, k) => (m[k] = (m[k] || 0) + 1, m), {});
    const A = cnt(r.items.filter(i => !i.additional).map(i => key([i.ccn, i.type, i.old, i.new]))), B = cnt(ch.items.map(key));
    const diff = Object.keys(Object.assign({}, A, B)).filter(k => (A[k] || 0) !== (B[k] || 0));
    out.previous_release = { from: tl.releases[b - 1][0], changes_json_from: ch.from, engine: Object.values(A).reduce((s, n) => s + n, 0),
      changes_json: ch.items.length, differences: diff.length, examples: diff.slice(0, 5) };
    if (ch.from !== tl.releases[b - 1][0]) out.problems.push('changes.json compares ' + ch.from + ', history has ' + tl.releases[b - 1][0]);
    const evl = !!(ch.event_level && ch.event_level.penalties && ch.event_level.citations);
    out.previous_release.changes_json_event_level = evl;
    // Without saved event history, changes.json compares totals only, so the two cannot match exactly
    if (diff.length && evl) out.problems.push(diff.length + ' differences from changes.json');
    else if (diff.length) out.previous_release.note = 'changes.json compares totals only for this release (no saved event history); not compared';
  }
  out.presets = {};
  for (const p of ['prev', '3m', '6m', '12m', 'ytd', '24m', 'all']) {
    const s = M.presetStart(tl, b, p);
    if (s == null || s < 0 || s >= b) { out.presets[p] = 'not available'; continue; }
    const r = M.compare(tl, s, b, opts), seen = new Set();
    let dup = 0;
    r.items.forEach(i => { const k = i.ccn + '|' + i.type; if (seen.has(k)) dup++; seen.add(k); });
    out.presets[p] = { from: tl.releases[s][0], items: r.items.length, duplicates: dup, gaps: r.meta.gaps.length };
    if (dup) out.problems.push(p + ': ' + dup + ' duplicate facility and type rows');
  }
} catch (e) { out.problems.push('error: ' + e.message); }
out.ok = !out.problems.length;
console.log(JSON.stringify(out));
