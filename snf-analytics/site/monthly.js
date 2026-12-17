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

  /* Threshold test that is inclusive and safe from floating point error: a movement exactly equal to
     the threshold qualifies. Values are rounded to 6 decimals before comparing. */
  function round6(x) { return Math.round(x * 1e6) / 1e6; }
  function meets(x, t) { return Math.abs(round6(x)) >= round6(t || 0); }
  /* Occupancy (percentage points) and staffing (percent) movements are measured at the precision shown,
     one decimal, so a movement shown as 0.0 is unchanged and one shown as 5.0 meets a 5 threshold. */
  function round1(x) { return Math.round(round6(x) * 10) / 10; }

  /* Moves between releases: counts of adverse and favorable steps. `worse(x, y)` says whether a step
     from x to y is adverse. Steps to or from a suppressed (null) value are neither. */
  function moveCounts(st, worse) {
    var m = { adverse: 0, favorable: 0 };
    st.forEach(function (x) {
      if (x[1] == null || x[2] == null || x[1] === x[2]) return;
      if (worse(x[1], x[2])) m.adverse++; else m.favorable++;
    });
    return m;
  }
  function firstListed(s, from, to) { for (var i = from; i <= to; i++) if (present(s, i)) return i; return null; }
  function lastListed(s, from, to) { for (var i = to; i >= from; i--) if (present(s, i)) return i; return null; }

  /* All changes between release positions a < b. `opts`:
       thresholds   materiality thresholds (DEFAULTS)
       occ          data/occ.json, with `pos` {ccn: index position} for its arrays
       tx           data/transactions.json rows, with `ccnAt` (index position -> ccn)
       ccns         optional {ccn: 1} to limit the work
     Returns {items, meta}. Each item:
       {ccn, type, old, new, dir (net direction: 'good'|'bad'|''), material, interim (true when the net
        value did not change), moves {adverse, favorable} (steps in between), suppressed, steps, events,
        partial {from, to} (the part of the period the facility was listed, when shorter), additional}
     A facility added to or removed from CMS's list during the period keeps its "added" or "removed"
     item, and is also compared over the part of the period it was listed. */
  function compare(tl, a0, b0, opts) {
    opts = opts || {};
    var T = Object.assign({}, DEFAULTS, opts.thresholds || {});
    var ctx = Ctx(tl), items = [], limit = opts.ccns || null;
    var first = function (i) { return { proc: relDate(tl, i), pub: pubDate(tl, i), src: tl.releases[i][2] || null }; };
    var opCount = { occ: { changed: 0, below: 0, unchanged: 0, unavailable: 0 }, hprd: { changed: 0, below: 0, unchanged: 0, unavailable: 0 } };
    var partialN = 0;

    function evalFacility(ccn, a, b, partial) {
      var start = items.length, procA = relDate(tl, a);
      RATING.forEach(function (k) {
        var o = val(ctx, ccn, k, a), n = val(ctx, ccn, k, b), st = steps(ctx, ccn, k, a, b);
        if (o === n && !st.length) return;
        var mv = moveCounts(st, function (x, y) { return y < x; });
        var it = item(ccn, k, o, n, ratingDir(o, n), true, st, o === n);
        it.moves = mv;
        if (st.some(function (x) { return x[1] != null && x[2] == null; })) it.suppressed = true;   // published, then withheld
        items.push(it);
      });
      var so = val(ctx, ccn, 'sff', a), sn = val(ctx, ccn, 'sff', b), sst = steps(ctx, ccn, 'sff', a, b);
      if (so !== sn || sst.length) {
        var sit = item(ccn, 'sff', SFF_LABEL[so], SFF_LABEL[sn], so === sn ? '' : sffDir(so, sn), true, sst.map(function (x) { return [x[0], SFF_LABEL[x[1]], SFF_LABEL[x[2]]]; }), so === sn);
        sit.moves = moveCounts(sst, function (x, y) { return y > x; });
        items.push(sit);
      }
      var ao = val(ctx, ccn, 'abuse', a), an = val(ctx, ccn, 'abuse', b), ast = steps(ctx, ccn, 'abuse', a, b);
      if (ao !== an || ast.length) {
        var ait = item(ccn, 'abuse', !!ao, !!an, ao === an ? '' : an ? 'bad' : 'good', true, ast, ao === an);
        ait.moves = moveCounts(ast, function (x, y) { return !!y && !x; });
        items.push(ait);
      }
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

      // Fines: new ones by the release first published; revisions of fines on file at the start. The
      // Fine ID shown is the one CMS had published by the end release (CMS added Fine IDs in June 2026).
      // Revisions of an amount or length after release position `from`: [[release, old, new, release info]]
      var revisions = function (hist, from, changed) {
        var out = [], prev = histAt(hist, from);
        hist.forEach(function (h) {
          if (h[0] <= from) return;
          if (prev != null && h[1] != null && changed(prev, h[1])) out.push([h[0], prev, h[1], first(h[0])]);
          prev = h[1];
        });
        return out;
      };
      var fineMoves = function (hist, from) { return revisions(hist, from, function (x, y) { return Math.abs(x - y) >= 0.5; }); };
      var denialMoves = function (hist, from) { return revisions(hist, from, function (x, y) { return x !== y; }); };
      var newF = [], revF = [];
      var fineIdOf = function (x) { return fineIdAt(x, b); };
      var fineKey = function (x) { var f = fineIdOf(x); return f ? 'id:' + f : null; }, finePrior = prior(tl.fines[ccn] || [], fineKey);
      (tl.fines[ccn] || []).forEach(function (x) {
        var hist = x[4].filter(function (h) { return h[0] <= b; });
        if (x[2] > a && x[2] <= b) {
          var amounts = hist.map(function (h) { return h[1]; }), fid = fineKey(x);
          addEv(newF, { _id: fid, date: x[0], fineId: fineIdOf(x), amount: amounts[amounts.length - 1], firstAmount: amounts[0], first: first(x[2]), before: x[0] <= procA, gone: x[3] < b,
            previously: fid && finePrior[fid] != null ? first(finePrior[fid]) : null });
          // Revised after it was first published, within the period: the fine is counted once, as new,
          // and its revisions are kept as a revision entry.
          var fm = fineMoves(hist, x[2]);
          if (fm.length) revF.push({ date: x[0], fineId: fineIdOf(x), old: amounts[0], amount: amounts[amounts.length - 1], moves: fm, first: fm[0][3], newInPeriod: first(x[2]) });
        } else if (x[2] <= a && x[3] >= a) {
          var was = histAt(hist, a), moves = fineMoves(hist, a);
          if (moves.length) revF.push({ date: x[0], fineId: fineIdOf(x), old: was, amount: moves[moves.length - 1][2], moves: moves, first: moves[0][3] });
        }
      });
      if (newF.length) items.push(item(ccn, 'fines', val(ctx, ccn, 'fine_total', a), val(ctx, ccn, 'fine_total', b), 'bad', true, null, false, newF));
      if (revF.length) {
        var big = revF.some(function (r) { return r.moves.some(function (m) { return meets(m[2] - m[1], T.fineRevision); }); });
        var o = revF.reduce(function (s, r) { return s + (r.old || 0); }, 0), n = revF.reduce(function (s, r) { return s + (r.amount || 0); }, 0);
        var fit = item(ccn, 'fine_rev', o, n, n > o ? 'bad' : n < o ? 'good' : '', big, null, false, revF);
        fit.moves = { adverse: 0, favorable: 0 };
        revF.forEach(function (r) { r.moves.forEach(function (m) { if (m[2] > m[1]) fit.moves.adverse++; else fit.moves.favorable++; }); });
        items.push(fit);
      }
      // Payment denials: new ones, and revisions of the length of denials on file at the start. An
      // extension is adverse and material; a reduction is favorable.
      var newD = [], revD = [];
      var denId = function (x) { return x[0] + '|' + x[1]; }, denPrior = prior(tl.den[ccn] || [], denId);
      (tl.den[ccn] || []).forEach(function (x) {
        var hist = x[4].filter(function (h) { return h[0] <= b; });
        if (x[2] > a && x[2] <= b) {
          addEv(newD, { _id: denId(x), date: x[0], start: x[1], length: hist[hist.length - 1][1], firstLength: hist[0][1], first: first(x[2]), before: x[0] <= procA, gone: x[3] < b,
            previously: denPrior[denId(x)] != null ? first(denPrior[denId(x)]) : null });
          // Extended or reduced after it was first published, within the period: the denial is counted
          // once, as new, and its revisions are kept as a revision entry.
          var dmv = denialMoves(hist, x[2]);
          if (dmv.length) revD.push({ date: x[0], start: x[1], old: hist[0][1], length: dmv[dmv.length - 1][2], moves: dmv, first: dmv[0][3], newInPeriod: first(x[2]) });
        } else if (x[2] <= a && x[3] >= a) {
          var was = histAt(hist, a), moves = denialMoves(hist, a);
          if (moves.length) revD.push({ date: x[0], start: x[1], old: was, length: moves[moves.length - 1][2], moves: moves, first: moves[0][3] });
        }
      });
      if (newD.length) items.push(item(ccn, 'denials', val(ctx, ccn, 'denials', a), val(ctx, ccn, 'denials', b), 'bad', true, null, false, newD));
      if (revD.length) {
        var dm = { adverse: 0, favorable: 0 };
        revD.forEach(function (r) { r.moves.forEach(function (m) { if (m[2] > m[1]) dm.adverse++; else dm.favorable++; }); });
        var od = revD.reduce(function (s, r) { return s + (r.old || 0); }, 0), nd = revD.reduce(function (s, r) { return s + (r.length || 0); }, 0);
        var dit = item(ccn, 'denial_rev', od, nd, nd > od ? 'bad' : nd < od ? 'good' : '', true, null, false, revD);
        dit.moves = dm;
        items.push(dit);
      }

      // Additional categories, reported separately from the original ones
      var bo = val(ctx, ccn, 'beds', a), bn = val(ctx, ccn, 'beds', b);
      if (bo != null && bn != null && bo !== bn) items.push(Object.assign(item(ccn, 'beds', bo, bn, '', meets(bn - bo, T.beds)), { additional: true }));
      operating(ccn, a, b, !!(partial && partial.added));
      if (partial) for (var q = start; q < items.length; q++) items[q].partial = partial;
    }

    // Occupancy and staffing: by the quarter CMS reported in each release. The same quarter at both
    // ends means no new figure, however many monthly releases repeated it. Every actual movement is
    // listed; the thresholds decide only which are material.
    var P = opts.occ ? opts.occ.periods.map(function (p) { return p[0]; }) : [];
    function operating(ccn, a, b, shift) {
      var qb = tl.releases[b][3];
      if (!opts.occ || !qb) return;
      var ib = P.indexOf(qb[0]), k = opts.occ.pos[ccn];
      if (ib === -1) return;
      var R = k != null ? opts.occ.r[k] || [] : [], B = k != null ? opts.occ.b[k] || [] : [], H = k != null ? opts.occ.h[k] || [] : [];
      var occAt = function (q) { return R[q] != null && B[q] ? R[q] / B[q] : null; };
      // The start quarter: the one reported in the start release. For a facility added during the
      // period with no figure yet in that quarter, the first quarter with a figure reported by a
      // later release in the listed part of the period (stated on the item).
      function startQuarter(has) {
        for (var i = a; i < b; i++) {
          var q = tl.releases[i][3];
          if (!q) { if (!shift) return null; continue; }
          if (q[0] === qb[0]) return null;
          var ix = P.indexOf(q[0]);
          if (ix !== -1 && has(ix)) return { ix: ix, q: q, rel: i };
          if (!shift) return { ix: ix, q: q, rel: i, missing: true };
        }
        return null;
      }
      var qa = tl.releases[a][3];
      if (!qa || qa[0] === qb[0]) return;
      var so = startQuarter(function (ix) { var v = occAt(ix); return v != null && v <= 1; });
      var ob = occAt(ib);
      if (!so || so.missing || so.ix === -1 || ob == null || ob > 1) opCount.occ.unavailable++;
      else {
        var oa = occAt(so.ix), pts = round1((ob - oa) * 100);
        if (pts === 0) opCount.occ.unchanged++;
        else {
          var mat = meets(pts, T.occupancyPts);
          opCount.occ[mat ? 'changed' : 'below']++;
          items.push(Object.assign(item(ccn, 'occ', oa, ob, pts > 0 ? 'good' : 'bad', mat), { additional: true, belowThreshold: !mat,
            detail: { points: pts, residents: [R[so.ix], R[ib]], beds: [B[so.ix], B[ib]], quarters: [so.q, qb], startRelease: so.rel !== a ? so.rel : null, bedsOnly: R[so.ix] === R[ib] && B[so.ix] !== B[ib] } }));
        }
      }
      var sh = startQuarter(function (ix) { return !!H[ix]; }), hb = H[ib];
      if (!sh || sh.missing || sh.ix === -1 || hb == null) opCount.hprd.unavailable++;
      else {
        var ha = H[sh.ix], pct = round1((hb - ha) / ha * 100);
        if (pct === 0) opCount.hprd.unchanged++;
        else {
          var hm = meets(pct, T.hprdPct);
          opCount.hprd[hm ? 'changed' : 'below']++;
          items.push(Object.assign(item(ccn, 'hprd', ha, hb, pct > 0 ? 'good' : 'bad', hm), { additional: true, belowThreshold: !hm, detail: { pct: pct, quarters: [sh.q, qb], startRelease: sh.rel !== a ? sh.rel : null } }));
        }
      }
    }

    Object.keys(tl.s).forEach(function (ccn) {
      if (limit && !limit[ccn]) return;
      var s = tl.s[ccn], inA = present(s, a0), inB = present(s, b0);
      if (inA && inB) { evalFacility(ccn, a0, b0, null); return; }
      var lo = inA ? a0 : firstListed(s, a0 + 1, b0), hi = inB ? b0 : lastListed(s, a0, b0 - 1);
      if (lo == null || hi == null) return;
      if (!inA) items.push(item(ccn, 'added', null, null, '', true, null, false, [{ at: first(lo) }]));
      if (!inB) items.push(item(ccn, 'dropped', null, null, '', true, null, false, [{ at: first(nextAfter(s, hi, b0)) }]));
      // Compare over the part of the period the facility was listed. Events it brought with it into
      // its first listed release are not new: only events first published after that release count.
      if (lo < hi) { partialN++; evalFacility(ccn, lo, hi, { from: lo, to: hi, added: !inA, dropped: !inB }); }
    });
    function nextAfter(s, i, to) { for (var k = i + 1; k <= to; k++) if (!present(s, k)) return k; return to; }

    // Ownership transactions: newly reported in a CMS file version published in the period, or
    // effective in the period. A version published after the end release is not used.
    var procA0 = relDate(tl, a0), procB0 = relDate(tl, b0), pubA0 = pubDate(tl, a0) || procA0, pubB0 = pubDate(tl, b0) || procB0;
    var txMeta = { versions: [] };
    if (opts.tx && tl.tx && tl.chowv) {
      var byCcn = {};
      opts.tx.forEach(function (t, k) {
        var v = tl.tx[k];
        if (v == null) return;
        var ver = tl.chowv[v], ccn = opts.ccnAt(t[0]);
        if (!ccn || (limit && !limit[ccn]) || !ver[2] || ver[2] > pubB0) return;
        var newly = ver[2] > pubA0, effective = t[1] > procA0 && t[1] <= procB0;
        if (!newly && !effective) return;
        (byCcn[ccn] = byCcn[ccn] || []).push({ date: t[1], buyer: t[2], seller: t[3], type: t[4], filedAs: t[5] || '', evidence: t[6] || '',
          newly: newly, effective: effective, before: t[1] <= procA0, version: ver[0], versionFile: ver[1], versionCatalog: ver[2] });
      });
      Object.keys(byCcn).forEach(function (ccn) { items.push(Object.assign(item(ccn, 'tx', null, null, '', true, null, false, byCcn[ccn]), { additional: true })); });
      txMeta.versions = tl.chowv.filter(function (v) { return v[2] && v[2] > pubA0 && v[2] <= pubB0; });
    }
    var qa0 = tl.releases[a0][3], qb0 = tl.releases[b0][3];
    var occMeta = { from: qa0, to: qb0, compared: !!(opts.occ && qa0 && qb0 && qa0[0] !== qb0[0] && P.indexOf(qa0[0]) !== -1 && P.indexOf(qb0[0]) !== -1), counts: opCount };
    return { items: items, meta: { from: a0, to: b0, procA: procA0, procB: procB0, pubA: pubDate(tl, a0), pubB: pubDate(tl, b0), gaps: gaps(tl, a0, b0), occ: occMeta, tx: txMeta, partial: partialN } };
  }

  /* The Fine ID CMS had published for a fine by release position i ('' before CMS added Fine IDs). */
  function fineIdAt(x, i) {
    if (!x[5]) return x[1];
    var v = '';
    x[5].forEach(function (h) { if (h[0] <= i) v = h[1]; });
    return v;
  }

  /* Whether an item shows an adverse or a favorable development: its net direction, or a move in
     between (a rating that fell and recovered is adverse and favorable). */
  function isAdverse(i) { return i.dir === 'bad' || !!(i.moves && i.moves.adverse); }
  function isFavorable(i) { return i.dir === 'good' || !!(i.moves && i.moves.favorable); }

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
    var good = items.some(isFavorable), bad = items.some(isAdverse);
    return good && bad ? 'mixed' : bad ? 'adverse' : good ? 'positive' : 'neutral';
  }

  function applyFilter(items, mode) {
    if (mode === 'material') return items.filter(function (i) { return i.material; });
    if (mode === 'adverse') return items.filter(isAdverse);
    return items;
  }

  /* The chain a facility belonged to at a release, from the release history. */
  function chainAt(tl, ccn, i) {
    var rows = (tl.aff || {})[ccn] || [], v = null;
    for (var k = 0; k < rows.length && rows[k][0] <= i; k++) v = rows[k];
    return v ? { id: v[1], name: v[2] } : null;
  }
  /* Changes in the CMS chain affiliation a facility reported during the period. `kind`:
       changed       from one named chain to another
       reported      CMS began reporting an affiliation where it had reported none
       not_reported  CMS stopped reporting an affiliation
     A facility's first release, a change of chain ID with the same name, and none to none are not
     changes. An affiliation change alone does not establish a change of owner or operator. */
  function chainChanges(tl, ccn, a, b) {
    var out = [];
    ((tl.aff || {})[ccn] || []).forEach(function (r) {
      if (r[0] <= a || r[0] > b) return;
      var before = chainAt(tl, ccn, r[0] - 1);
      if (!before) return;
      var from = before.name || '', to = r[2] || '';
      if (from === to) return;
      out.push({ at: r[0], from: from, to: to, kind: !from ? 'reported' : !to ? 'not_reported' : 'changed' });
    });
    return out;
  }

  /* Published star ratings of a set of facilities at every release on hand.
     A value is null when CMS did not publish the rating or the facility was not in that release.
     The average is the simple average of the facilities rated in that release; the membership is
     the list passed in, applied to every release. */
  function ratingHistory(tl, ccns) {
    var c = Ctx(tl), n = tl.releases.length, fac = {}, avg = {};
    RATING.forEach(function (k) { avg[k] = []; for (var i = 0; i < n; i++) avg[k].push({ sum: 0, n: 0 }); });
    ccns.forEach(function (ccn) {
      var s = tl.s[ccn];
      if (!s || fac[ccn]) return;
      var o = { listed: [] };
      for (var i = 0; i < n; i++) o.listed.push(present(s, i));
      RATING.forEach(function (k) {
        o[k] = o.listed.map(function (on, i) {
          var v = on ? runAt(s[c.f[k]], i) : null;
          if (v == null) return null;
          avg[k][i].sum += v; avg[k][i].n++;
          return v;
        });
      });
      fac[ccn] = o;
    });
    var out = { dates: tl.releases.map(function (r) { return r[0]; }), facilities: fac, average: {}, rated: {}, listed: [] };
    for (var i = 0; i < n; i++) out.listed.push(Object.keys(fac).filter(function (k) { return fac[k].listed[i]; }).length);
    RATING.forEach(function (k) {
      out.average[k] = avg[k].map(function (x) { return x.n ? Math.round(x.sum / x.n * 100) / 100 : null; });
      out.rated[k] = avg[k].map(function (x) { return x.n; });
    });
    return out;
  }

  var api = { ratingHistory: ratingHistory, RATING: RATING, compare: compare, isAdverse: isAdverse, isFavorable: isFavorable, fineIdAt: fineIdAt, meets: meets, presetStart: presetStart, facilityDirection: facilityDirection, applyFilter: applyFilter, chainAt: chainAt, chainChanges: chainChanges,
    gaps: gaps, DEFAULTS: DEFAULTS, ORIGINAL: ORIGINAL, ADDITIONAL: ADDITIONAL, runAt: runAt };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.Monthly = api;
})(this);
