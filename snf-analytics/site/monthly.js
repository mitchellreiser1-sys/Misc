/* Monthly Changes: what changed between two CMS releases, computed from the release history
   (data/timeline.json, built by pipeline/ledger.py). Pure functions, tested in tests/monthly.test.js.

   Two kinds of change are kept apart:
     net      the published value at the start release against the value at the end release
     interim  moves between the two that the net figure hides (3 stars to 1 and back to 3)
   Events (citations, fines, payment denials, ownership transactions) are each counted once, in the
   release where CMS first published them. Nothing published after the end release is used. */
(function (root) {
  'use strict';

  var RATING = ['overall', 'health', 'staffing', 'qm'];
  var SFF_LABEL = ['None', 'SFF Candidate', 'SFF'];
  var DEFAULTS = { fineRevision: 5000, occupancyPts: 5, hprdPct: 10, beds: 5 };
  var ORIGINAL = ['overall', 'health', 'staffing', 'qm', 'sff', 'abuse', 'ij', 'harm', 'fines', 'fine_rev', 'denials', 'denial_rev', 'chow', 'added', 'dropped'];
  var ADDITIONAL = ['tx', 'beds', 'occ', 'hprd'];

  function runAt(runs, i) {
    // runs: [[release position, value], ...] in order; the value in force at position i
    var v;
    for (var k = 0; k < runs.length && runs[k][0] <= i; k++) v = runs[k][1];
    return v;
  }
  function present(s, i) { return !!s && runAt(s[s.length - 1], i) === 1; }

  function Ctx(tl) {
    var f = {};
    tl.fields.forEach(function (name, j) { f[name] = j; });
    return { tl: tl, f: f };
  }
  function val(ctx, ccn, field, i) {
    var s = ctx.tl.s[ccn];
    if (!present(s, i)) return undefined;
    var v = runAt(s[ctx.f[field]], i);
    return v === undefined ? null : v;
  }
  function relDate(tl, i) { return tl.releases[i][0]; }
  function pubDate(tl, i) { return tl.releases[i][1] || null; }

  /* Steps of one field between releases a and b, counting only releases where the facility is listed. */
  function steps(ctx, ccn, field, a, b) {
    var out = [], prev = val(ctx, ccn, field, a);
    for (var i = a + 1; i <= b; i++) {
      var v = val(ctx, ccn, field, i);
      if (v === undefined) continue;
      if (v !== prev) out.push([i, prev, v]);
      prev = v;
    }
    return out;
  }
  function histAt(hist, i) {
    var v;
    for (var k = 0; k < hist.length && hist[k][0] <= i; k++) v = hist[k][1];
    return v;
  }

  function ratingDir(o, n) {
    if (o == null || n == null) return '';
    return n > o ? 'good' : n < o ? 'bad' : '';
  }
  function sffDir(o, n) { return n > o ? 'bad' : n < o ? 'good' : ''; }

  /* All changes between release positions a < b. `opts`:
       thresholds   materiality thresholds (DEFAULTS)
       occ          data/occ.json, with `pos` {ccn: index position} for its arrays
       tx           data/transactions.json rows, with `ccnAt` (index position -> ccn)
       ccns         optional {ccn: 1} to limit the work
     Returns {items, meta}. Each item:
       {ccn, type, old, new, dir ('good'|'bad'|''), material, interim (true when the net value did
        not change), steps, events, note} */
  function compare(tl, a, b, opts) {
    opts = opts || {};
    var T = Object.assign({}, DEFAULTS, opts.thresholds || {});
    var ctx = Ctx(tl), items = [], limit = opts.ccns || null;
    var procA = relDate(tl, a), procB = relDate(tl, b), pubA = pubDate(tl, a) || procA, pubB = pubDate(tl, b) || procB;
    var first = function (i) { return { proc: relDate(tl, i), pub: pubDate(tl, i), src: tl.releases[i][2] || null }; };
    Object.keys(tl.s).forEach(function (ccn) {
      if (limit && !limit[ccn]) return;
      var inA = present(tl.s[ccn], a), inB = present(tl.s[ccn], b);
      if (!inA && inB) { items.push(item(ccn, 'added', null, null, '', true)); return; }
      if (inA && !inB) { items.push(item(ccn, 'dropped', null, null, '', true)); return; }
      if (!inA || !inB) return;
      RATING.forEach(function (k) {
        var o = val(ctx, ccn, k, a), n = val(ctx, ccn, k, b), st = steps(ctx, ccn, k, a, b);
        if (o !== n) items.push(item(ccn, k, o, n, ratingDir(o, n), true, st));
        else if (st.length) {
          var down = st.some(function (x) { return x[1] != null && x[2] != null && x[2] < x[1]; }) || st.some(function (x) { return x[2] == null; });
          items.push(item(ccn, k, o, n, down ? 'bad' : 'good', true, st, true));
        }
      });
      var so = val(ctx, ccn, 'sff', a), sn = val(ctx, ccn, 'sff', b), sst = steps(ctx, ccn, 'sff', a, b);
      if (so !== sn) items.push(item(ccn, 'sff', SFF_LABEL[so], SFF_LABEL[sn], sffDir(so, sn), true, sst.map(function (x) { return [x[0], SFF_LABEL[x[1]], SFF_LABEL[x[2]]]; })));
      else if (sst.length) items.push(item(ccn, 'sff', SFF_LABEL[so], SFF_LABEL[sn], sst.some(function (x) { return x[2] > x[1]; }) ? 'bad' : 'good', true, sst.map(function (x) { return [x[0], SFF_LABEL[x[1]], SFF_LABEL[x[2]]]; }), true));
      var ao = val(ctx, ccn, 'abuse', a), an = val(ctx, ccn, 'abuse', b), ast = steps(ctx, ccn, 'abuse', a, b);
      if (ao !== an) items.push(item(ccn, 'abuse', !!ao, !!an, an ? 'bad' : 'good', true, ast));
      else if (ast.length) items.push(item(ccn, 'abuse', !!ao, !!an, 'bad', true, ast, true));
      var cst = steps(ctx, ccn, 'chow', a, b).filter(function (x) { return x[2] && !x[1]; });
      if (cst.length) items.push(item(ccn, 'chow', false, true, '', true, cst));

      // Serious citations: each counted once, in the release CMS first published it. A citation, fine
      // or denial that left CMS's file and came back is one event: within the period it is listed once
      // (with the release it first appeared in), and one that was on file before the period, left,
      // and came back during it is listed as new with a note that it was published before.
      var ij = [], harm = [];
      var prior = function (rows, id) {
        var p = {};
        rows.forEach(function (r) { var k = id(r); if (k && r[2] <= a && r[3] < a && p[k] == null) p[k] = r[2]; });
        return p;
      };
      var addEv = function (arr, ev) {
        for (var q = 0; q < arr.length; q++) {
          if (ev._id && arr[q]._id === ev._id) {
            arr[q] = Object.assign({}, ev, { first: arr[q].first, firstAmount: arr[q].firstAmount, returned: ev.first, previously: arr[q].previously });
            return;
          }
        }
        arr.push(ev);
      };
      var citeId = function (c) { return c[0] + '|' + c[1]; };
      var citePrior = prior(tl.cites[ccn] || [], citeId);
      (tl.cites[ccn] || []).forEach(function (c) {
        var survey = c[0], tag = c[1], f0 = c[2], hist = c[4];
        var upto = hist.filter(function (h) { return h[0] <= b; });
        if (f0 > a && f0 <= b) {
          var sevs = upto.map(function (h) { return h[1]; });
          var cid = citeId(c), ev = { _id: cid, date: survey, tag: tag, sev: sevs[sevs.length - 1], first: first(f0), before: survey <= procA, gone: c[3] < b,
            previously: citePrior[cid] != null ? first(citePrior[cid]) : null };
          if (sevs.some(function (s) { return 'GHI'.indexOf(s) !== -1; })) addEv(harm, Object.assign({}, ev, { sev: sevs.filter(function (s) { return 'GHI'.indexOf(s) !== -1; })[0] }));
          var jk = sevs.filter(function (s) { return 'JKL'.indexOf(s) !== -1; });
          if (jk.length) addEv(ij, Object.assign({}, ev, { sev: jk[jk.length - 1], raisedFrom: 'JKL'.indexOf(sevs[0]) === -1 ? sevs[0] : null }));
        } else if (f0 <= a && c[3] >= a) {
          var sa = histAt(hist, a), later = upto.filter(function (h) { return h[0] > a && 'JKL'.indexOf(h[1]) !== -1; });
          if (sa && 'JKL'.indexOf(sa) === -1 && later.length) ij.push({ date: survey, tag: tag, sev: later[later.length - 1][1], raisedFrom: sa, first: first(later[0][0]), before: survey <= procA, raised: true });
        }
      });
      if (ij.length) items.push(item(ccn, 'ij', val(ctx, ccn, 'ij', a), val(ctx, ccn, 'ij', b), 'bad', true, null, false, ij));
      if (harm.length) items.push(item(ccn, 'harm', val(ctx, ccn, 'harm', a), val(ctx, ccn, 'harm', b), 'bad', true, null, false, harm));

      // Fines: new ones by the release first published; revisions of fines on file at the start
      var newF = [], revF = [];
      var fineId = function (x) { return x[1] ? 'id:' + x[1] : null; }, finePrior = prior(tl.fines[ccn] || [], fineId);
      (tl.fines[ccn] || []).forEach(function (x) {
        var hist = x[4].filter(function (h) { return h[0] <= b; });
        if (x[2] > a && x[2] <= b) {
          var amounts = hist.map(function (h) { return h[1]; }), fid = fineId(x);
          addEv(newF, { _id: fid, date: x[0], fineId: x[1], amount: amounts[amounts.length - 1], firstAmount: amounts[0], first: first(x[2]), before: x[0] <= procA, gone: x[3] < b,
            previously: fid && finePrior[fid] != null ? first(finePrior[fid]) : null });
        } else if (x[2] <= a && x[3] >= a) {
          var was = histAt(hist, a), moves = [], prev = was;
          hist.forEach(function (h) {
            if (h[0] <= a) return;
            if (prev != null && h[1] != null && Math.abs(prev - h[1]) >= 0.5) moves.push([h[0], prev, h[1]]);
            prev = h[1];
          });
          if (moves.length) revF.push({ date: x[0], fineId: x[1], old: was, amount: prev, moves: moves, first: first(moves[0][0]) });
        }
      });
      if (newF.length) items.push(item(ccn, 'fines', val(ctx, ccn, 'fine_total', a), val(ctx, ccn, 'fine_total', b), 'bad', true, null, false, newF));
      if (revF.length) {
        var big = revF.some(function (r) { return r.moves.some(function (m) { return Math.abs(m[2] - m[1]) >= T.fineRevision; }); });
        var o = revF.reduce(function (s, r) { return s + (r.old || 0); }, 0), n = revF.reduce(function (s, r) { return s + (r.amount || 0); }, 0);
        items.push(item(ccn, 'fine_rev', o, n, n > o ? 'bad' : n < o ? 'good' : '', big, null, false, revF));
      }
      var newD = [], revD = [];
      var denId = function (x) { return x[0] + '|' + x[1]; }, denPrior = prior(tl.den[ccn] || [], denId);
      (tl.den[ccn] || []).forEach(function (x) {
        var hist = x[4].filter(function (h) { return h[0] <= b; });
        if (x[2] > a && x[2] <= b) addEv(newD, { _id: denId(x), date: x[0], start: x[1], length: hist[hist.length - 1][1], first: first(x[2]), before: x[0] <= procA, gone: x[3] < b,
          previously: denPrior[denId(x)] != null ? first(denPrior[denId(x)]) : null });
        else if (x[2] <= a && x[3] >= a) {
          var was = histAt(hist, a), moves = [], prev = was;
          hist.forEach(function (h) { if (h[0] > a) { if (prev != null && h[1] != null && prev !== h[1]) moves.push([h[0], prev, h[1]]); prev = h[1]; } });
          if (moves.length) revD.push({ date: x[0], start: x[1], old: was, length: prev, moves: moves, first: first(moves[0][0]) });
        }
      });
      if (newD.length) items.push(item(ccn, 'denials', val(ctx, ccn, 'denials', a), val(ctx, ccn, 'denials', b), 'bad', true, null, false, newD));
      if (revD.length) items.push(item(ccn, 'denial_rev', revD[0].old, revD[0].length, '', false, null, false, revD));

      // Additional categories, reported separately from the original ones
      var bo = val(ctx, ccn, 'beds', a), bn = val(ctx, ccn, 'beds', b);
      if (bo != null && bn != null && bo !== bn) items.push(Object.assign(item(ccn, 'beds', bo, bn, '', Math.abs(bn - bo) >= T.beds), { additional: true }));
    });
    // Occupancy and staffing: by the quarter CMS reported in each release. The same quarter in both
    // releases means no change, however many monthly releases repeated it.
    var qa = tl.releases[a][3], qb = tl.releases[b][3], occMeta = { from: qa, to: qb, compared: false };
    if (opts.occ && qa && qb && qa[0] !== qb[0]) {
      var P = opts.occ.periods.map(function (p) { return p[0]; }), ia = P.indexOf(qa[0]), ib = P.indexOf(qb[0]);
      if (ia !== -1 && ib !== -1) {
        occMeta.compared = true;
        Object.keys(opts.occ.pos).forEach(function (ccn) {
          if (limit && !limit[ccn]) return;
          if (!present(tl.s[ccn], a) || !present(tl.s[ccn], b)) return;
          var k = opts.occ.pos[ccn], R = opts.occ.r[k] || [], B = opts.occ.b[k] || [], H = opts.occ.h[k] || [];
          var oa = R[ia] != null && B[ia] ? R[ia] / B[ia] : null, ob = R[ib] != null && B[ib] ? R[ib] / B[ib] : null;
          if (oa != null && ob != null && oa <= 1 && ob <= 1 && Math.abs(ob - oa) * 100 >= T.occupancyPts) {
            items.push(Object.assign(item(ccn, 'occ', oa, ob, ob > oa ? 'good' : 'bad', true), { additional: true,
              detail: { residents: [R[ia], R[ib]], beds: [B[ia], B[ib]], quarters: [qa, qb], bedsOnly: R[ia] === R[ib] && B[ia] !== B[ib] } }));
          }
          var ha = H[ia], hb = H[ib];
          if (ha && hb != null && Math.abs(hb - ha) / ha * 100 >= T.hprdPct) {
            items.push(Object.assign(item(ccn, 'hprd', ha, hb, hb > ha ? 'good' : 'bad', true), { additional: true, detail: { quarters: [qa, qb] } }));
          }
        });
      }
    }
    // Ownership transactions: newly reported in a CMS file version published in the period, or
    // effective in the period. A version published after the end release is not used.
    var txMeta = { versions: [] };
    if (opts.tx && tl.tx && tl.chowv) {
      var byCcn = {};
      opts.tx.forEach(function (t, k) {
        var v = tl.tx[k];
        if (v == null) return;
        var ver = tl.chowv[v], ccn = opts.ccnAt(t[0]);
        if (!ccn || (limit && !limit[ccn]) || !ver[2] || ver[2] > pubB) return;
        var newly = ver[2] > pubA, effective = t[1] > procA && t[1] <= procB;
        if (!newly && !effective) return;
        (byCcn[ccn] = byCcn[ccn] || []).push({ date: t[1], buyer: t[2], seller: t[3], type: t[4], filedAs: t[5] || '', evidence: t[6] || '',
          newly: newly, effective: effective, before: t[1] <= procA, version: ver[0], versionFile: ver[1], versionCatalog: ver[2] });
      });
      Object.keys(byCcn).forEach(function (ccn) { items.push(Object.assign(item(ccn, 'tx', null, null, '', true, null, false, byCcn[ccn]), { additional: true })); });
      txMeta.versions = tl.chowv.filter(function (v) { return v[2] && v[2] > pubA && v[2] <= pubB; });
    }
    return { items: items, meta: { from: a, to: b, procA: procA, procB: procB, pubA: pubDate(tl, a), pubB: pubDate(tl, b), gaps: gaps(tl, a, b), occ: occMeta, tx: txMeta } };
  }

  function item(ccn, type, o, n, dir, material, st, interim, events) {
    var it = { ccn: ccn, type: type, old: o === undefined ? null : o, new: n === undefined ? null : n, dir: dir, material: !!material };
    if (st && st.length) it.steps = st;
    if (interim) it.interim = true;
    if (events) it.events = events;
    return it;
  }

  /* Calendar months between the two releases for which CMS published no release. */
  function gaps(tl, a, b) {
    var have = {}, out = [];
    tl.releases.forEach(function (r) { have[r[0].slice(0, 7)] = 1; });
    var y = +relDate(tl, a).slice(0, 4), m = +relDate(tl, a).slice(5, 7), end = relDate(tl, b).slice(0, 7);
    for (;;) {
      m++; if (m > 12) { m = 1; y++; }
      var k = y + '-' + (m < 10 ? '0' : '') + m;
      if (k >= end) break;
      if (!have[k]) out.push(k);
    }
    return out;
  }

  /* The start release for a preset, counted back from the end release by processing date: the latest
     release on or before the target month, so the period covers at least the time asked for. */
  function presetStart(tl, b, preset) {
    if (preset === 'prev') return b > 0 ? b - 1 : null;
    if (preset === 'all') return b > 0 ? 0 : null;
    var end = relDate(tl, b), y = +end.slice(0, 4), m = +end.slice(5, 7), target;
    if (preset === 'ytd') target = y + '-01-00';                         // the last release of the prior year
    else {
      var back = { '3m': 3, '6m': 6, '12m': 12, '24m': 24 }[preset];
      if (!back) return null;
      m -= back; while (m < 1) { m += 12; y--; }
      target = y + '-' + (m < 10 ? '0' : '') + m + '-01';
    }
    var pick = null;
    for (var i = 0; i < b; i++) if (relDate(tl, i) <= target) pick = i;
    return pick == null ? (b > 0 ? 0 : null) : pick;
  }

  /* Direction of a facility from its items: 'adverse', 'positive', 'mixed' or 'neutral'. */
  function facilityDirection(items) {
    var good = items.some(function (i) { return i.dir === 'good'; }), bad = items.some(function (i) { return i.dir === 'bad'; });
    return good && bad ? 'mixed' : bad ? 'adverse' : good ? 'positive' : 'neutral';
  }

  function applyFilter(items, mode) {
    if (mode === 'material') return items.filter(function (i) { return i.material; });
    if (mode === 'adverse') return items.filter(function (i) { return i.dir === 'bad'; });
    return items;
  }

  /* The chain a facility belonged to at a release, from the release history. */
  function chainAt(tl, ccn, i) {
    var rows = (tl.aff || {})[ccn] || [], v = null;
    for (var k = 0; k < rows.length && rows[k][0] <= i; k++) v = rows[k];
    return v ? { id: v[1], name: v[2] } : null;
  }
  function chainChanges(tl, ccn, a, b) {
    return ((tl.aff || {})[ccn] || []).filter(function (r) { return r[0] > a && r[0] <= b; }).map(function (r) {
      var before = chainAt(tl, ccn, r[0] - 1);
      return { at: r[0], from: before ? before.name : '', to: r[2] };
    });
  }

  var api = { compare: compare, presetStart: presetStart, facilityDirection: facilityDirection, applyFilter: applyFilter, chainAt: chainAt, chainChanges: chainChanges,
    gaps: gaps, DEFAULTS: DEFAULTS, ORIGINAL: ORIGINAL, ADDITIONAL: ADDITIONAL, runAt: runAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Monthly = api;
})(this);
