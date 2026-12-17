/* SNF Analytics front end. Renders published CMS values prepared by the pipeline.
   No metric is calculated here except display formatting. */
(function () {
  'use strict';
  var app = document.getElementById('app');
  var S = { index: null, lookups: null, manifest: null, q: '', state: '' };
  var IX = Rollup.IX;
  var STORE = 'snf.portfolios.v1';

  /* Saved portfolios live only in this browser's storage. Names never leave the device. */
  function loadPortfolios() {
    try { var v = JSON.parse(localStorage.getItem(STORE) || '[]'); return Array.isArray(v) ? v : []; } catch (e) { return []; }
  }
  function savePortfolios(list) {
    try { localStorage.setItem(STORE, JSON.stringify(list)); return true; } catch (e) { return false; }
  }
  function newId() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  /* Add CCNs to a saved portfolio. Returns how many were new. */
  function addCcns(id, ccns) {
    var list = loadPortfolios(), added = 0, name = null;
    list.forEach(function (p) {
      if (p.id !== id) return;
      name = p.name;
      ccns.forEach(function (c) { if (p.ccns.indexOf(c) === -1) { p.ccns.push(c); added++; } });
    });
    return savePortfolios(list) && name != null ? { added: added, name: name } : null;
  }
  function createPortfolio(name, ccns) {
    var l = loadPortfolios(), p = { id: newId(), name: name, ccns: ccns || [] };
    l.push(p);
    return savePortfolios(l) ? p : null;
  }
  function pfOptions(selected) {
    return loadPortfolios().map(function (p) {
      return '<option value="' + esc(p.id) + '"' + (p.id === selected ? ' selected' : '') + '>' + esc(p.name) + ' (' + p.ccns.length + ')</option>';
    }).join('') + '<option value="__new">New portfolio…</option>';
  }
  /* Resolve the portfolio chosen in a dropdown, creating one if "New portfolio" is selected. */
  function targetPortfolio(sel) {
    if (sel.value !== '__new') return sel.value;
    var name = prompt('Name for the new portfolio');
    if (!name || !name.trim()) return null;
    var p = createPortfolio(name.trim(), []);
    if (!p) { alert('This browser would not save the portfolio.'); return null; }
    S.target = p.id;
    sel.innerHTML = pfOptions(p.id);
    return p.id;
  }
  function matchRows(q, state) {
    var terms = q.toLowerCase().split(/\s+/).filter(Boolean);
    return S.index.filter(function (r) {
      if (state && r[IX.state] !== state) return false;
      if (!terms.length) return true;
      var hay = (r[0] + ' ' + r[1] + ' ' + r[2] + ' ' + r[4] + ' ' + r[5] + ' ' + r[6]).toLowerCase();
      return terms.every(function (t) { return hay.indexOf(t) !== -1; });
    });
  }
  /* ---- Saving for everyone ----
     The site has no server, so a shared change is sent as a pre-filled request
     to the repository. Once submitted, the site rebuilds with the change. */
  var PENDING = 'snf.pending.v1';
  function pslug(name) { return String(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'portfolio'; }
  function sameSet(a, b) { return a.length === b.length && a.slice().sort().join(',') === b.slice().sort().join(','); }
  function sharedByName(name) { return (S.shared || []).filter(function (p) { return pslug(p.name) === pslug(name); })[0]; }
  function canShare() { return !!(S.manifest && S.manifest.repo); }
  function loadPending() {
    try {
      var v = JSON.parse(localStorage.getItem(PENDING) || '[]');
      return (Array.isArray(v) ? v : []).filter(function (x) { return Date.now() - x.at < 30 * 60 * 1000; });
    } catch (e) { return []; }
  }
  function savePending(list) { try { localStorage.setItem(PENDING, JSON.stringify(list)); } catch (e) { /* not essential */ } }
  /* A request is finished once the shared list reflects it. */
  function pendingOpen() {
    var open = loadPending().filter(function (x) {
      var sp = sharedByName(x.name);
      return x.action === 'delete' ? !!sp : !(sp && sameSet(sp.ccns, x.ccns || []));
    });
    savePending(open);
    return open;
  }
  function sendForEveryone(action, name, ccns) {
    var body = 'action: ' + action + '\nname: ' + name + (action === 'save' ? '\nccns: ' + ccns.join(',') : '') +
      '\n\nSubmit this request to apply it. Do not edit the lines above.';
    var url = 'https://github.com/' + S.manifest.repo + '/issues/new?title=' + encodeURIComponent('[portfolio] ' + action + ': ' + name) + '&body=' + encodeURIComponent(body);
    var list = loadPending().filter(function (x) { return pslug(x.name) !== pslug(name); });
    list.push({ action: action, name: name, ccns: ccns || [], at: Date.now() });
    savePending(list);
    window.open(url, '_blank', 'noopener');
    watchPending();
  }
  function pendingBanner() {
    var open = pendingOpen();
    if (!open.length) return '';
    return '<div class="callout">' + open.map(function (x) {
      return '<div><strong>' + (x.action === 'delete' ? 'Deleting' : 'Saving') + ' "' + esc(x.name) + '" for everyone.</strong> Select <b>Submit new issue</b> in the GitHub tab that opened. This page updates by itself about two minutes later.</div>';
    }).join('') + '</div>';
  }
  /* Drop this device's copy of a portfolio once the shared list holds the same thing. */
  function tidyLocal() {
    var list = loadPortfolios(), keep = list.filter(function (p) { var sp = sharedByName(p.name); return !(sp && sameSet(sp.ccns, p.ccns)); });
    if (keep.length !== list.length) savePortfolios(keep);
  }

  function byCcn() {
    if (!S.map) { S.map = {}; S.index.forEach(function (r) { S.map[r[0]] = r; }); }
    return S.map;
  }

  function esc(v) {
    return String(v == null ? '' : v).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function getJSON(url) {
    return fetch(url, { cache: 'no-cache' }).then(function (r) {
      if (!r.ok) throw new Error(url + ' returned ' + r.status);
      return r.json();
    });
  }
  var NA = '<span class="na">Not available</span>';
  function fmt(v, dec) {
    if (v == null) return NA;
    return Number(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  }
  function money(v) { return v == null ? NA : '$' + Number(v).toLocaleString('en-US', { maximumFractionDigits: 0 }); }
  function fdate(s) {
    if (!s) return NA;
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    return m ? m[2] + '/' + m[3] + '/' + m[1] : esc(s);
  }
  function fnText(code) {
    if (!code) return '';
    var t = S.lookups.footnotes[code];
    return t || ('CMS footnote ' + code);
  }
  function fnNote(code) { return code ? '<div class="muted small">' + esc(fnText(code)) + '</div>' : ''; }
  function stars(n) {
    if (n == null) return '<span class="na">Not rated</span>';
    var s = '';
    for (var i = 1; i <= 5; i++) s += i <= n ? '★' : '<span class="off">★</span>';
    return '<span class="stars" role="img" aria-label="' + n + ' of 5 stars">' + s + '</span>';
  }
  function period(p) {
    var m = /^(\d{4})(\d{2})(\d{2})-(\d{4})(\d{2})(\d{2})$/.exec(p || '');
    return m ? m[2] + '/' + m[3] + '/' + m[1] + ' to ' + m[5] + '/' + m[6] + '/' + m[4] : (p || '');
  }

  /* ---------- Search ---------- */
  /* ---------- Shared helpers for names, jargon, and small screens ---------- */
  /* CMS cuts facility names off at 50 characters. Where that happens, the legal
     entity name tells otherwise identical names apart. */
  /* CMS lists Virginia's independent cities, Baltimore City and similar as counties, and Louisiana
     has parishes, so "County" is added only where it reads correctly. */
  function countyLabel(county, state) {
    if (!county) return '';
    if (/ (City|Parish|Borough|Census Area|Municipality|County)$/i.test(county) || /^(AK|DC|PR|GU|VI)$/.test(state || '')) return county;
    return county + (state === 'LA' ? ' Parish' : ' County');
  }
  function legalIf(r) { return r[IX.legal] && r[IX.name].length >= 50 ? r[IX.legal] : ''; }
  function nameCell(r) {
    var legal = legalIf(r);
    return '<a class="fname" href="#/f/' + esc(r[0]) + '">' + esc(r[IX.name]) + (legal ? '…' : '') + '</a>' +
      '<div class="muted small">' + (legal ? esc(legal) + ' · ' : '') + esc(r[0]) + ' · ' + esc(r[IX.city]) + '</div>';
  }
  var GLOSSARY = {
    sff: 'Special Focus Facility: a CMS program for nursing homes with a history of serious quality problems. They are inspected about twice as often.',
    cand: 'SFF candidate: a facility CMS has identified as eligible for the Special Focus program because of its inspection history.',
    abuse: 'Abuse icon: CMS marks a facility cited for abuse that harmed a resident, or cited for potential abuse in two consecutive inspection cycles.',
    ij: 'Immediate jeopardy: the most serious citation level (scope and severity J, K, or L). The situation caused or was likely to cause serious injury, harm, or death.',
    harm: 'Actual harm: a citation where a resident was harmed but not in immediate jeopardy (scope and severity G, H, or I).',
    gplus: 'G or higher: citations at actual harm or immediate jeopardy (scope and severity G through L).',
    sev: 'Scope and severity: CMS grades each deficiency from A (least serious) to L (most serious), based on how many residents were affected and how serious the harm was.',
    cycle: 'Inspection cycle: CMS groups inspections into three cycles. Cycle 1 is the most recent standard survey and the complaint surveys since.',
    weighted: 'Weighted health survey score: CMS points for deficiencies and revisits, with the most recent cycle counting three quarters. Lower is better.',
    hprd: 'Hours per resident day: total nurse staff hours divided by the number of residents, per day.',
    chow: 'Change of ownership: CMS flags a facility whose ownership changed in the last 12 months.',
    qm: 'Quality measures: CMS ratings built from resident assessment and Medicare claims data, such as falls, pressure ulcers, and rehospitalizations.',
    score: 'Regulatory screening score: a Bravo screening aid from 0 to 100 built from published CMS data. Higher means more regulatory risk. It is not a CMS figure.',
    occ: 'Occupancy (Certified Beds): average residents per day divided by certified beds. Certified beds can include beds that are not in service, so operating occupancy may be higher. CMS does not publish this figure directly.',
    repeat: 'Repeat citation: the same deficiency tag cited in more than one of the last three inspection cycles.',
    denial: 'Payment denial: CMS stopped Medicare and Medicaid payment for new admissions for a period as a penalty.',
    vbp: 'Value-based purchasing: a Medicare program that raises or lowers a facility\'s Part A payments based on its performance.'
  };
  function term(text, key) { return '<span class="term" tabindex="0" data-tip="' + esc(GLOSSARY[key]) + '">' + text + '</span>'; }
  /* On phones, wide tables are shown as stacked cards. Each cell needs its column name. */
  function labelCells(root) {
    if (!root) return;
    Array.prototype.forEach.call(root.querySelectorAll('table.cards'), function (t) {
      var heads = Array.prototype.map.call(t.querySelectorAll('thead th'), function (th) { return th.textContent.replace(/[↑↓]/g, '').trim(); });
      Array.prototype.forEach.call(t.querySelectorAll('tbody tr'), function (tr) {
        Array.prototype.forEach.call(tr.children, function (td, i) { if (heads[i]) td.setAttribute('data-label', heads[i]); });
      });
    });
  }
  function allPortfolios() {
    return S.shared.map(function (p) { return { name: p.name, ccns: p.ccns, href: '#/shared/' + p.id }; })
      .concat(loadPortfolios().map(function (p) { return { name: p.name, ccns: p.ccns, href: '#/portfolio/' + p.id, local: true }; }));
  }

  /* ---------- Home ---------- */
  function renderSearch() {
    var states = {};
    S.index.forEach(function (r) { states[r[IX.state]] = 1; });
    var opts = Object.keys(states).sort().map(function (s) {
      return '<option' + (s === S.state ? ' selected' : '') + '>' + esc(s) + '</option>';
    }).join('');
    app.innerHTML =
      '<div class="card hero"><h1>Find a facility</h1>' +
      '<p class="muted">' + S.index.length.toLocaleString() + ' Medicare and Medicaid certified nursing homes · CMS data as of ' + fdate(S.manifest.processing_date) + '</p>' +
      '<div class="controls"><input id="q" type="search" placeholder="Facility name, CCN, city, county, ZIP, or chain" value="' + esc(S.q) + '" autofocus>' +
      '<select id="st" aria-label="State"><option value="">All states</option>' + opts + '</select></div>' +
      '<div id="results"></div></div><div id="dash"></div>';
    var q = document.getElementById('q'), st = document.getElementById('st');
    q.addEventListener('input', function () { S.q = q.value; results(); });
    st.addEventListener('change', function () { S.state = st.value; results(); });
    results();
  }

  function dashboard() {
    var el = document.getElementById('dash');
    if (!el) return;
    var T = S.lookups.risk.tiers, map = byCcn(), ports = allPortfolios();
    var top = T.length - 1;
    var pfHtml = ports.length ? '<table><tbody>' + ports.map(function (p) {
      var rows = p.ccns.map(function (c) { return map[c]; }).filter(Boolean), tc = Rollup.tierCounts(rows, T);
      return '<tr><td><a class="fname" href="' + p.href + '">' + esc(p.name) + '</a><div class="muted small">' + rows.length + (rows.length === 1 ? ' facility' : ' facilities') + (p.local ? ' · on this device only' : '') + '</div></td>' +
        '<td class="n">' + (tc[top] ? '<span class="chip tier t' + top + '">' + tc[top] + ' ' + esc(T[top][2]) + '</span>' : '<span class="chip tier t0">None ' + esc(T[top][2]) + '</span>') + '</td></tr>';
    }).join('') + '</tbody></table>' : '<p class="muted" style="margin:0">No portfolios yet.</p>';
    var tcAll = Rollup.tierCounts(S.index, T), total = tcAll.reduce(function (a, b) { return a + b; }, 0);
    el.innerHTML = '<div class="grid2">' +
      '<div class="card"><h2>Portfolios</h2>' + pfHtml + '<p style="margin:14px 0 0"><a href="#/portfolios">All portfolios and CMS chains</a></p></div>' +
      '<div class="card"><h2>Latest CMS release</h2><div id="dashchg"><p class="muted" style="margin:0">Loading…</p></div></div></div>' +
      '<div class="grid2">' +
      '<div class="card"><h2>All facilities by tier</h2><table class="tiertable"><tbody>' + T.map(function (t, i) {
        var share = total ? tcAll[i] / total : 0;
        return '<tr><td><span class="chip tier t' + i + '">' + esc(t[2]) + '</span></td><td class="n strong">' + tcAll[i].toLocaleString() + '</td><td class="n">' + fmt(share * 100, 1) + '%</td><td style="width:36%"><div class="tbar"><i class="tsw t' + i + '" style="width:' + (share * 100).toFixed(1) + '%"></i></div></td></tr>';
      }).join('') + '</tbody></table><p style="margin:14px 0 0"><a href="#/risk">How the screening score works</a></p></div>' +
      '<div class="card"><h2>Shortcuts</h2><ul class="links"><li><a href="#/owners">Look up an owner or operator</a></li><li><a href="#/alerts">See what needs attention in your portfolios</a></li><li><a href="#/chow">See which facilities changed ownership</a></li><li><a href="#/changes">See Monthly Changes, for any period</a></li><li><a href="#/portfolios">Create a portfolio</a></li><li><a href="#/status">Check when the data was last refreshed</a></li></ul></div></div>';
    getChanges().then(function (ch) {
      var box = document.getElementById('dashchg');
      if (!box) return;
      var head = '<p style="margin-top:0">Released by CMS with a processing date of <strong>' + fdate(S.manifest.processing_date) + '</strong>' +
        (S.manifest.datasets.provider && S.manifest.datasets.provider.next_update ? '. Next update expected ' + fdate(S.manifest.datasets.provider.next_update) : '') + '.</p>';
      if (!ch) { box.innerHTML = head + '<p class="muted" style="margin:0">No earlier release is on hand to compare with.</p>'; return; }
      var mine = {};
      ports.forEach(function (p) { p.ccns.forEach(function (c) { mine[c] = 1; }); });
      var items = ch.items.filter(function (c) { return mine[c[0]]; });
      var order = {};
      CHANGE_TYPES.forEach(function (t, i) { order[t[0]] = i; });
      var rank = function (c) { return ({ sff: 0, ij: 1, abuse: 2, overall: 3, denials: 4, fines: 5 })[c[1]]; };
      items.sort(function (a, b) { return (rank(a) == null ? 9 : rank(a)) - (rank(b) == null ? 9 : rank(b)); });
      box.innerHTML = head + (ports.length ?
        (items.length ? '<p class="strong" style="margin-bottom:6px">' + items.length + (items.length === 1 ? ' change' : ' changes') + ' in your portfolios since ' + fdate(ch.from) + '</p><ul class="chglist">' +
          items.slice(0, 6).map(function (c) {
            var r = map[c[0]], dir = changeDirection(c);
            return '<li>' + (dir ? '<span class="dir ' + dir + '">' + (dir === 'good' ? '▲' : '▼') + '</span> ' : '') + '<a href="#/f/' + esc(c[0]) + '">' + esc(r ? r[IX.city] : c[0]) + '</a> <span class="muted">' + esc(CHANGE_LABEL[c[1]]) + ':</span> ' + esc(describeChange(c)) + '</li>';
          }).join('') + '</ul>' + (items.length > 6 ? '<p class="muted small" style="margin:6px 0 0">and ' + (items.length - 6) + ' more</p>' : '') :
          '<p style="margin:0">No changes in your portfolios since ' + fdate(ch.from) + '.</p>') :
        '<p class="muted" style="margin:0">Create a portfolio to see what changed for the facilities you follow.</p>') +
        '<p style="margin:14px 0 0"><a href="#/changes">See all changes</a></p>';
    }).catch(function () { var box = document.getElementById('dashchg'); if (box) box.innerHTML = '<p class="muted" style="margin:0">Change information is not available right now.</p>'; });
  }

  function results() {
    var el = document.getElementById('results'), dash = document.getElementById('dash');
    if (!S.q.trim() && !S.state) { el.innerHTML = ''; dashboard(); return; }
    if (dash) dash.innerHTML = '';
    var hits = matchRows(S.q, S.state);
    var shown = hits.slice(0, 200);
    el.innerHTML = '<p class="muted small">' + hits.length.toLocaleString() + ' matching facilities' +
      (hits.length > shown.length ? ', showing the first ' + shown.length : '') + '.' +
      (hits.length && hits.length <= 1000 ? ' <a href="#/p/' + hits.map(function (r) { return r[0]; }).join(',') + '">View these as a portfolio</a>' : '') + '</p>' +
      (hits.length ? '<div class="controls"><label class="cb">Add facilities to <select id="searchsel" aria-label="Portfolio to add to">' + pfOptions(S.target) + '</select></label><span id="searchmsg" class="muted small"></span></div>' : '') +
      '<div class="scroll"><table class="cards"><thead><tr><th>Facility</th><th>City</th><th>State</th><th>Chain</th><th class="n">Beds</th><th>Overall rating</th><th>Tier</th><th>Flags</th><th></th></tr></thead><tbody>' +
      shown.map(function (r) {
        var flags = (r[IX.sff] ? '<span class="chip ' + (r[IX.sff] === 'SFF' ? 'bad' : 'warn') + '">' + esc(r[IX.sff]) + '</span> ' : '') +
          (r[IX.abuse] ? '<span class="chip bad">Abuse icon</span>' : '');
        var ti = Rollup.tierOf(r, S.lookups.risk.tiers);
        return '<tr class="hit" data-ccn="' + esc(r[0]) + '"><td>' + nameCell(r) + '</td><td>' + esc(r[2]) + '</td><td>' + esc(r[3]) + '</td><td>' + esc(r[6]) + '</td><td class="n">' + fmt(r[IX.beds], 0) +
          '</td><td>' + stars(r[IX.overall]) + '</td><td>' + (ti == null ? '' : '<span class="chip tier t' + ti + '">' + esc(S.lookups.risk.tiers[ti][2]) + '</span>') + '</td><td>' + flags + '</td><td><button class="addrow" data-ccn="' + esc(r[0]) + '">+ Add</button></td></tr>';
      }).join('') + '</tbody></table></div>';
    labelCells(el);
    Array.prototype.forEach.call(el.querySelectorAll('tr.hit'), function (tr) {
      tr.addEventListener('click', function (e) { if (e.target.tagName !== 'A' && e.target.tagName !== 'BUTTON') location.hash = '#/f/' + tr.dataset.ccn; });
    });
    var sel = document.getElementById('searchsel');
    if (sel) sel.addEventListener('change', function () { if (sel.value !== '__new') S.target = sel.value; });
    Array.prototype.forEach.call(el.querySelectorAll('button.addrow'), function (b) {
      b.addEventListener('click', function () {
        var id = targetPortfolio(sel);
        if (!id) return;
        var r = addCcns(id, [b.dataset.ccn]), msg = document.getElementById('searchmsg');
        if (!r) { msg.textContent = 'Could not save.'; return; }
        b.textContent = r.added ? 'Added' : 'Already in';
        b.disabled = true;
        msg.textContent = (r.added ? 'Added to ' : 'Already in ') + r.name + '.';
        sel.innerHTML = pfOptions(id);
      });
    });
  }

  /* ---------- Top bar: search from any page, and light or dark ---------- */
  function themeLabel() {
    var dark = (document.documentElement.getAttribute('data-theme') || (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light')) === 'dark';
    document.getElementById('themebtn').textContent = dark ? '☀ Light' : '☾ Dark';
  }
  function initTopBar() {
    var gq = document.getElementById('gq'), drop = document.getElementById('gdrop'), sel = -1, hits = [];
    function close() { drop.hidden = true; sel = -1; }
    function draw() {
      var v = gq.value.trim();
      if (!v) { close(); return; }
      hits = matchRows(v, '').slice(0, 8);
      drop.innerHTML = hits.length ? hits.map(function (r, i) {
        var legal = legalIf(r);
        return '<a href="#/f/' + esc(r[0]) + '" class="' + (i === sel ? 'sel' : '') + '">' + esc(r[IX.name]) + '<div class="gsub">' + (legal ? esc(legal) + ' · ' : '') + esc(r[IX.city]) + ', ' + esc(r[IX.state]) + ' · ' + esc(r[0]) + '</div></a>';
      }).join('') + '<a href="#/" data-all="1" class="' + (sel === hits.length ? 'sel' : '') + '"><span class="muted">See all matches</span></a>' : '<a href="#/" data-all="1"><span class="muted">No matches. Open full search</span></a>';
      drop.hidden = false;
    }
    function go(i) {
      if (i >= 0 && i < hits.length) location.hash = '#/f/' + hits[i][0];
      else { S.q = gq.value.trim(); S.state = ''; if (location.hash.replace(/^#\/?/, '') === '') renderSearch(); else location.hash = '#/'; }
      gq.value = ''; close(); gq.blur();
    }
    gq.addEventListener('input', function () { sel = -1; draw(); });
    gq.addEventListener('focus', draw);
    gq.addEventListener('keydown', function (e) {
      if (e.key === 'ArrowDown') { sel = Math.min(sel + 1, hits.length); draw(); e.preventDefault(); }
      else if (e.key === 'ArrowUp') { sel = Math.max(sel - 1, -1); draw(); e.preventDefault(); }
      else if (e.key === 'Enter') { go(sel === -1 && hits.length === 1 ? 0 : sel); e.preventDefault(); }
      else if (e.key === 'Escape') { close(); gq.blur(); }
    });
    drop.addEventListener('click', function (e) {
      var a = e.target.closest('a');
      if (!a) return;
      if (a.dataset.all) { e.preventDefault(); go(-1); } else { gq.value = ''; close(); }
    });
    document.addEventListener('click', function (e) { if (!e.target.closest('.gsearch')) close(); });
    document.addEventListener('keydown', function (e) {
      if (e.key === '/' && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName)) { gq.focus(); e.preventDefault(); }
    });
    document.getElementById('themebtn').addEventListener('click', function () {
      var root = document.documentElement, cur = root.getAttribute('data-theme') || (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
      var next = cur === 'dark' ? 'light' : 'dark';
      root.setAttribute('data-theme', next);
      try { localStorage.setItem('snf.theme', next); } catch (e) { /* the choice simply will not persist */ }
      themeLabel();
    });
    themeLabel();
  }

  /* While a portfolio change is on its way, check for it and refresh when it lands. */
  var pollTimer = null;
  function watchPending() {
    if (pollTimer || !pendingOpen().length) return;
    pollTimer = setInterval(function () {
      getJSON('data/portfolios.json').then(function (list) {
        var before = pendingOpen().length;
        S.shared = list || [];
        var after = pendingOpen().length;
        if (after < before) { tidyLocal(); if (/^#\/?(portfolios|shared\/|portfolio\/)?$/.test(location.hash) || /^#\/(shared|portfolio)\//.test(location.hash)) route(); }
        if (!after) { clearInterval(pollTimer); pollTimer = null; }
      }).catch(function () { /* try again on the next tick */ });
    }, 20000);
  }

  /* ---------- Facility report ---------- */
  var SEV_BANDS = [
    ['ABC', 'No actual harm, potential for minimal harm', ''],
    ['DEF', 'No actual harm, potential for more than minimal harm', ''],
    ['GHI', 'Actual harm', 'h'],
    ['JKL', 'Immediate jeopardy', 'ij']
  ];
  function sevClass(code) { return 'JKL'.indexOf(code) !== -1 ? 'ij' : 'GHI'.indexOf(code) !== -1 ? 'h' : ''; }

  function renderFacility(ccn) {
    app.innerHTML = '<p class="muted">Loading facility ' + esc(ccn) + '…</p>';
    getJSON('data/f/' + encodeURIComponent(ccn) + '.json').then(function (f) { drawFacility(f); })
      .catch(function () {
        app.innerHTML = '<a class="back" href="#/">← Back to search</a><div class="card"><h1>Facility not found</h1><p>No facility with CCN ' + esc(ccn) + ' is in the current CMS release.</p></div>';
      });
  }

  function drawFacility(f) {
    S.curFac = f;
    var L = S.lookups, bs = L.benchmarks[f.state] || { staffing: {}, qm: {}, ratings: {} }, bn = L.benchmarks.NATION;
    var asof = fdate(S.manifest.processing_date);
    var src = function (file) { return '<p class="src">Source: CMS ' + esc(file) + ', processing date ' + asof + '.</p>'; };
    var R = f.ratings, D = f.deficiencies, P = f.penalties, sv = f.survey;

    /* header */
    var chips = [];
    if (f.sff === 'SFF') chips.push(['bad', 'Special Focus Facility', 'sff']);
    if (f.sff === 'SFF Candidate') chips.push(['warn', 'SFF candidate', 'cand']);
    if (f.abuse) chips.push(['bad', 'Abuse icon', 'abuse']);
    if (f.chow_12m) chips.push(['warn', 'Changed ownership in last 12 months', 'chow']);
    if (f.insp_over_2y) chips.push(['warn', 'Most recent health inspection more than 2 years ago']);
    if (f.sprinklers && f.sprinklers !== 'Yes') chips.push(['warn', 'Sprinklers in all required areas: ' + f.sprinklers]);
    if (f.high_performing) chips.push(['good', 'High performing icon']);
    if (f.in_hospital) chips.push(['', 'Resides in hospital']);
    if (f.ccrc) chips.push(['', 'Continuing care retirement community']);
    var facts = [
      ['Ownership type', f.ownership_type], ['Participation', f.provider_type],
      ['Setting', f.urban == null ? null : (f.urban ? 'Urban' : 'Rural')],
      ['Certified since', f.certified ? fdate(f.certified) : null],
      ['Legal name', f.legal_name && f.legal_name !== f.name ? f.legal_name : null]
    ].filter(function (x) { return x[1]; }).map(function (x) { return '<div><dt>' + x[0] + '</dt><dd>' + esc(x[1]) + '</dd></div>'; }).join('') +
      '<div><dt>Chain</dt><dd>' + (f.chain ? '<a href="#/chain/' + esc(f.chain.id) + '">' + esc(f.chain.name) + '</a>' + (f.chain.count ? ' <span class="muted">(' + esc(f.chain.count) + ' facilities)</span>' : '') : '<span class="muted">None reported</span>') + '</dd></div>';

    var h = printHead('Facility report') + '<a class="back" href="#/">← Back to search</a>' +
      '<div class="phead"><div><h1>' + esc(f.name) + (f.name.length >= 50 && f.legal_name ? '…' : '') + '</h1>' +
      (f.name.length >= 50 && f.legal_name ? '<div class="sub strong">' + esc(f.legal_name) + ' <span class="muted" style="font-weight:400">· legal name, shown because CMS shortens the facility name</span></div>' : '') +
      '<div class="sub">CCN ' + esc(f.ccn) + ' · ' + esc(f.address) + ', ' + esc(f.city) + ', ' + esc(f.state) + ' ' + esc(f.zip) + (f.county ? ' · ' + esc(countyLabel(f.county, f.state)) : '') + '</div>' +
      (chips.length ? '<div class="chips">' + chips.map(function (c) { return '<span class="chip ' + c[0] + '">' + (c[2] ? term(esc(c[1]), c[2]) : esc(c[1])) + '</span>'; }).join('') + '</div>' : '') + '</div>' +
      '<div class="controls"><span id="addmsg" class="muted small"></span><select id="addsel" aria-label="Portfolio to add to">' + pfOptions(S.target) + '</select><button id="addbtn" class="primary">Add to portfolio</button>' +
      '<a class="btn" href="#/f/' + esc(f.ccn) + '/summary">1-page summary</a><a class="btn" href="#/compare/' + esc(f.ccn) + '">Compare</a><button id="fxlsx">Download Excel</button><button onclick="window.print()">Print / PDF</button></div></div>' +
      '<div id="sincelast" class="sincelast noprint"></div>';

    /* section navigation */
    var SECTIONS = [['risk', 'Risk'], ['ratings', 'Ratings'], ['inspections', 'Inspections'], ['deficiencies', 'Deficiencies'], ['staffing', 'Staffing'], ['quality', 'Quality measures'], ['penalties', 'Penalties'], ['peers', 'Nearby'], ['ownership', 'Ownership'], ['narrative', 'Narrative draft']];
    h += '<div class="secnav" role="navigation" aria-label="Report sections">' + SECTIONS.map(function (x) { return '<button data-go="sec-' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>';

    /* overview */
    h += '<div class="card strip">' +
      '<div class="stat"><div class="k">Overall rating</div><div class="v">' + stars(R.overall[0]) + '</div><div class="s">' + (R.overall[1] ? esc(fnText(R.overall[1])) : esc(f.state) + ' average ' + fmt(bs.ratings['Overall Rating'], 1) + ' · US ' + fmt(bn.ratings['Overall Rating'], 1)) + '</div></div>' +
      '<div class="stat"><div class="k">Certified beds</div><div class="v">' + fmt(f.beds, 0) + '</div></div>' +
      '<div class="stat"><div class="k">Average residents per day</div><div class="v">' + fmt(f.residents, 1) + '</div>' + (f.residents_fn ? '<div class="s">' + esc(fnText(f.residents_fn)) + '</div>' : '<div class="s">' + esc(f.state) + ' average ' + fmt(bs['Average Number of Residents per Day'], 1) + '</div>') + '</div>' +
      '<div class="stat"><div class="k">' + term('Occupancy (Certified Beds)', 'occ') + '</div><div class="v">' + (f.occupancy == null ? NA : fmt(f.occupancy * 100, 1) + '%') + (f.occupancy > 1 ? ' <span class="chip warn" style="font-size:12px;vertical-align:middle" data-tip="CMS reports more residents than certified beds. This is not a usable occupancy: the facility may have residents in beds that are not federally certified, or the bed count may be out of date. It is shown as reported, and is not ranked or averaged.">Above 100%</span>' : '') + '</div>' +
      (f.occupancy == null ? '' : '<div class="meter" role="img" aria-label="Occupancy ' + fmt(f.occupancy * 100, 1) + ' percent"><i style="width:' + Math.min(100, f.occupancy * 100).toFixed(1) + '%"></i></div>') +
      '<div class="s">Average residents ÷ certified beds</div></div></div>';

    h += '<div class="card"><dl class="facts">' + facts + '</dl></div>';

    /* risk snapshot */
    var ij = D.filter(function (d) { return d[1] === 'H' && 'JKL'.indexOf(d[3]) !== -1; }).length;
    var harm = D.filter(function (d) { return d[1] === 'H' && 'GHI'.indexOf(d[3]) !== -1; }).length;
    function onDates(letters) {
      var ds = {};
      D.forEach(function (d) { if (d[1] === 'H' && letters.indexOf(d[3]) !== -1) ds[d[0]] = 1; });
      var n = Object.keys(ds).length;
      return n ? ' · cited on ' + n + (n === 1 ? ' survey date' : ' survey dates') : '';
    }
    function rstat(label, value, sub) {
      var zero = value === 0 || value === '$0';
      return '<div class="stat"><div class="k">' + label + '</div><div class="v' + (zero ? ' zero' : '') + '">' + value + '</div><div class="s">' + sub + '</div></div>';
    }
    var RK = f.risk, RL = S.lookups.risk;
    var parts = RL.components.filter(function (c) { return RK.parts[c[0]] > 0; });
    var riskCard = '<div class="card riskcard"><div class="rk-score"><div class="stat"><div class="k">Regulatory screening score</div><div class="v">' + RK.score + '<span class="rk-of"> / 100</span> <span class="chip tier t' + tierIndexOf(RK.tier) + '">' + esc(RK.tier) + '</span></div>' +
      '<div class="rk-rank">' + (RK.pct_us >= 100 ? 'Among the <b>worst 1%</b> of facilities nationally' : 'Worse than <b>' + RK.pct_us + '%</b> of facilities nationally') + '</div>' +
      (RK.tier_by_status ? '<div class="s strong" style="color:var(--bad)">Placed in ' + esc(RK.tier) + ' because it is ' + (f.sff === 'SFF' ? 'a Special Focus Facility' : 'an SFF candidate') + '. Its points alone would place it lower.</div>' : '') +
      '<div class="meter risk-meter" role="img" aria-label="Regulatory screening score ' + RK.score + ' of 100"><i style="width:' + RK.score + '%"></i></div>' +
      '<div class="s">' + (RK.pct_state >= 100 ? 'The highest score in ' + esc(f.state) : 'Worse than ' + RK.pct_state + '% of facilities in ' + esc(f.state)) + '. A Bravo screening aid for regulatory risk. Not a CMS figure and not a credit risk measure. <a href="#/risk">How it works</a></div></div></div>' +
      '<div class="rk-parts">' + (parts.length ? '<table><thead><tr><th>What contributes</th><th class="n">Points</th></tr></thead><tbody>' + parts.map(function (c) {
        return '<tr><td>' + esc(c[1]) + ' <span class="muted small">(of ' + c[3] + ')</span><div class="muted small">' + esc(c[2]) + (c[0] === 'survey' && RK.survey_pct != null ? '. This facility\'s score is worse than ' + RK.survey_pct + '% of facilities.' : '') + '</div></td><td class="n strong">' + RK.parts[c[0]] + '</td></tr>';
      }).join('') + '</tbody></table>' : '<p class="muted" style="margin:0">No component of the score applies to this facility.</p>') +
      '</div></div>';
    h += '<div class="sect" id="sec-risk"><span>Risk snapshot</span></div>' + riskCard + '<div class="card strip">' +
      rstat(term('Immediate jeopardy citations', 'ij'), ij, 'Health, scope and severity J to L, last 3 cycles' + onDates('JKL')) +
      rstat(term('Actual harm citations', 'harm'), harm, 'Health, scope and severity G to I, last 3 cycles' + onDates('GHI')) +
      rstat('Fines, last 3 years', money(P.fine_total), fmt(P.fines, 0) + (P.fines === 1 ? ' fine' : ' fines') + ' · ' + esc(f.state) + ' average per facility ' + money(bs['Fine Amount in Dollars'])) +
      rstat(term('Payment denials, last 3 years', 'denial'), P.denials == null ? NA : P.denials, 'Denials of payment for new admissions') + '</div>';

    /* ratings */
    function rcard(label, r, key) {
      return '<div class="card rcard"><div class="stat"><div class="k">' + label + '</div></div><div class="v">' + (r[0] == null ? '<span class="na" style="font-size:18px">Not rated</span>' : r[0] + ' <span class="stars" style="margin-left:6px">' + stars(r[0]).replace(/^<span[^>]*>|<\/span>$/g, '') + '</span>') + '</div>' +
        '<div class="rsub">' + (r[1] ? esc(fnText(r[1])) : key ? esc(f.state) + ' average <b>' + fmt(bs.ratings[key], 1) + '</b> · US average <b>' + fmt(bn.ratings[key], 1) + '</b>' : '&nbsp;') + '</div></div>';
    }
    h += '<div class="sect" id="sec-ratings"><span>Star ratings</span></div><div class="rgrid four">' +
      rcard('Overall', R.overall, 'Overall Rating') + rcard('Health inspection', R.health, 'Health Inspection Rating') + rcard('Staffing', R.staffing, 'Staffing Rating') + rcard('Quality measures', R.qm, 'QM Rating') + '</div>';

    var HS = f.history;
    if (HS && HS.dates.length > 1) {
      h += '<div class="sect"><span>History <span class="muted" style="font-weight:400">· ratings, Special Focus status, abuse icon, and serious citations · ' + HS.dates.length + ' CMS releases, ' + monthLabel(HS.dates[0]) + ' to ' + monthLabel(HS.dates[HS.dates.length - 1]) + '</span></span></div><div class="rgrid four">' +
        historyChart('Overall', HS.dates, HS.overall) + historyChart('Health inspection', HS.dates, HS.health) + historyChart('Staffing', HS.dates, HS.staffing) + historyChart('Quality measures', HS.dates, HS.qm) + '</div>' +
        (HS.sff ? '<div class="rgrid four" style="margin-top:12px">' + levelChart('Special Focus status', HS.dates, HS.sff, ['None', 'Candidate', 'SFF']) + levelChart('Abuse icon', HS.dates, HS.abuse.map(function (v) { return v == null ? null : v ? 1 : 0; }), ['No', 'Yes']) +
          trendChart('Immediate jeopardy citations', HS.dates, HS.ij, 0) + trendChart('Actual harm citations', HS.dates, HS.harm, 0) + '</div>' + (function () {
            var parts = [];
            [['SFF candidate', HS.sff, function (v) { return v === 1; }], ['Special Focus Facility', HS.sff, function (v) { return v === 2; }], ['Abuse icon', HS.abuse, function (v) { return !!v; }]].forEach(function (x) {
              statusRuns(HS.dates, x[1], x[2]).forEach(function (r) { parts.push({ at: r.from, t: '<b>' + x[0] + '</b> ' + esc(runText(HS.dates, r)) }); });
            });
            parts.sort(function (a, b) { return a.at - b.at; });
            return '<p class="small" style="margin:10px 0 0">' + (parts.length ? parts.map(function (p) { return p.t; }).join(' · ') : 'No Special Focus status, SFF candidate status, or abuse icon in any CMS release since ' + monthLabel(HS.dates[0]) + '.') + '</p>';
          })() : '') +
        '<details style="margin-top:10px"><summary class="small">View rating history as a table</summary><div class="card" style="margin-top:10px"><div class="scroll tall"><table><thead><tr><th>CMS release</th><th class="n">Overall</th><th class="n">Health inspection</th><th class="n">Staffing</th><th class="n">Quality measures</th>' + (HS.sff ? '<th>Special Focus status</th><th>Abuse icon</th><th class="n">IJ citations</th><th class="n">Harm citations</th>' : '') + '</tr></thead><tbody>' +
        HS.dates.map(function (d, i) { return [d, i]; }).reverse().map(function (x) {
          var c = function (v) { return '<td class="n">' + (v == null ? '<span class="na">NR</span>' : v) + '</td>'; }, k = x[1];
          return '<tr><td>' + fdate(x[0]) + '</td>' + c(HS.overall[k]) + c(HS.health[k]) + c(HS.staffing[k]) + c(HS.qm[k]) +
            (HS.sff ? '<td>' + (HS.sff[k] == null ? '<span class="na">NR</span>' : ['None', 'SFF candidate', 'SFF'][HS.sff[k]]) + '</td><td>' + (HS.abuse[k] == null ? '<span class="na">NR</span>' : HS.abuse[k] ? 'Yes' : 'No') + '</td>' + c(HS.ij[k]) + c(HS.harm[k]) : '') + '</tr>';
        }).join('') + '</tbody></table></div><p class="src">Published values from each CMS monthly release. NR means not rated or not in that release. Citation counts are CMS\'s totals for the three most recent inspection cycles at each release. Source: CMS Provider Information and Health Deficiencies archives.</p></div></details>';
    }
    h += '<div class="grid2" style="margin-top:12px"><div class="card"><h2>How the overall rating is built</h2>';
    if (f.star_steps) {
      h += '<ul class="steps">' + f.star_steps.map(function (s) {
        var adj = s[1] == null ? '' : s[1] > 0 ? '+1 star' : s[1] < 0 ? '−1 star' : 'No change';
        return '<li><span>' + esc(s[0]) + (adj ? ' <span class="muted">(' + adj + ')</span>' : '') + '</span><span>' + stars(s[2]) + '</span></li>';
      }).join('') + '<li><span>Published overall rating</span><span>' + stars(R.overall[0]) + '</span></li></ul>';
    } else {
      h += '<p>' + (R.overall[1] ? esc(fnText(R.overall[1])) : 'CMS has not published an overall rating for this facility.') + '</p>';
    }
    h += '<p class="src">The build-up follows the CMS Five-Star rules and is checked against the published rating at every refresh.</p></div>' +
      '<div class="card"><h2>Quality measure sub-ratings</h2><ul class="steps plain">' +
      '<li><span>Overall quality measure rating' + fnNote(R.qm[1]) + '</span><span>' + stars(R.qm[0]) + '</span></li>' +
      '<li><span>Long-stay rating' + fnNote(R.qm_long[1]) + '</span><span>' + stars(R.qm_long[0]) + '</span></li>' +
      '<li><span>Short-stay rating' + fnNote(R.qm_short[1]) + '</span><span>' + stars(R.qm_short[0]) + '</span></li>' +
      '</ul>' + src('Provider Information') + '</div></div>';

    /* inspections */
    function cyc(label, c) {
      return '<tr><td>' + label + (c.fn ? fnNote(c.fn) : '') + '</td><td>' + fdate(c.date) + '</td><td class="n">' + fmt(c.total, 0) + '</td><td class="n">' + fmt(c.complaint, 0) +
        '</td><td class="n">' + fmt(c.def_score, 0) + '</td><td class="n">' + fmt(c.revisits, 0) + '</td><td class="n">' + fmt(c.revisit_score, 0) + '</td><td class="n">' + fmt(c.score, 0) + '</td></tr>';
    }
    h += '<div class="sect" id="sec-inspections"><span>Health inspections <span class="muted" style="font-weight:400">· lower scores are better</span></span></div><div class="card"><div class="scroll"><table><thead><tr><th>Rating cycle</th><th>Standard survey date</th><th class="n">Health deficiencies</th><th class="n">From complaints</th><th class="n">Deficiency score</th><th class="n">Revisits</th><th class="n">Revisit score</th><th class="n">Total score</th></tr></thead><tbody>' +
      cyc('Cycle 1 (most recent)', sv.c1) + cyc('Cycles 2 and 3', sv.c23) +
      '<tr class="total"><td colspan="7">Total weighted health survey score <span class="muted" style="font-weight:400">(3/4 cycle 1, 1/4 cycles 2 and 3)</span></td><td class="n">' + fmt(sv.weighted, 3) + '</td></tr>' +
      '</tbody></table></div>' +
      '<p class="small muted" style="margin:12px 0 0">Cycle 1 health deficiencies: ' + esc(f.state) + ' average ' + fmt(bs['Cycle 1 Total Number of Health Deficiencies'], 1) + ' · US average ' + fmt(bn['Cycle 1 Total Number of Health Deficiencies'], 1) +
      ' · Citations from infection control inspections: ' + fmt(sv.infection_citations, 0) + '</p>' +
      (f.cut && sv.weighted != null ? (function () {
        var t = f.cut.thresholds, lab = ['5 stars: ' + fmt(t[0], 1) + ' or lower', '4 stars: up to ' + fmt(t[1], 1), '3 stars: up to ' + fmt(t[2], 1), '2 stars: up to ' + fmt(t[3], 1), '1 star: above ' + fmt(t[3], 1)];
        var implied = f.abuse ? Math.min(f.cut.band, 2) : f.cut.band;
        return '<div class="cutbox"><div class="strong">' + esc(f.state) + ' cut points for the current release</div><div class="cuts">' + lab.map(function (x, i) { return '<span class="' + (5 - i === f.cut.band ? 'on' : '') + '">' + x + '</span>'; }).join('') + '</div>' +
          (function () {
            var ps = f.cut.pos, matches = R.health[0] != null && implied === R.health[0] && !(f.abuse && f.cut.band > 2);
            if (!ps) return '';
            var bits = [];
            if (ps.to_better != null) bits.push('<b>' + fmt(ps.to_better, 1) + '</b> points above the ' + (ps.band + 1) + '-star cut point');
            if (ps.to_worse != null) bits.push('<b>' + fmt(ps.to_worse, 1) + '</b> points below the ' + (ps.band - 1) + '-star cut point');
            return '<div class="bandpos">' + (matches && ps.label ? '<span class="chip">' + ps.label + ' ' + ps.band + '-star</span> ' : '') + 'Weighted score of ' + fmt(sv.weighted, 1) + ' is ' + bits.join(' and ') + '.' +
              (matches && ps.label ? ' <span class="muted">High, Mid, and Low split the band into thirds; High is nearest the next star up.</span>' : '') + '</div>';
          })() +
          '<div class="small muted">This facility\'s weighted score of ' + fmt(sv.weighted, 3) + ' falls in the ' + f.cut.band + '-star band' + (f.abuse && f.cut.band > 2 ? ', and the abuse icon caps the rating at 2 stars' : '') + '. ' +
          (R.health[0] != null && implied !== R.health[0] ? 'The published rating is ' + R.health[0] + (R.health[0] === 1 ? ' star' : ' stars') + '. CMS holds a rating until new survey activity, so the published rating can differ from the current band.' : 'Cut points are recalculated by CMS, and a new survey also changes how earlier surveys are weighted, so this is the current position only and not a forecast.') + '</div></div>';
      })() : '') +
      (f.surveys && f.surveys.length ? '<details class="printopen" style="margin-top:12px"><summary class="small">View all ' + f.surveys.length + ' inspection dates</summary><div class="scroll tall" style="margin-top:8px"><table><thead><tr><th>Survey date</th><th>Type</th><th>Cycle</th></tr></thead><tbody>' +
        f.surveys.map(function (x) { return '<tr><td>' + fdate(x[0]) + '</td><td>' + esc(x[1]) + '</td><td>' + esc(x[2]) + '</td></tr>'; }).join('') + '</tbody></table></div></details>' : '') +
      src('Provider Information, Inspection Dates, State-Level Health Inspection Cut Points, and State US Averages') + '</div>';

    /* deficiencies */
    var bands = SEV_BANDS.map(function (b) {
      var c = { H: 0, F: 0 };
      D.forEach(function (d) { if (b[0].indexOf(d[3]) !== -1) c[d[1]]++; });
      return '<div class="band ' + b[2] + '"><div class="k"><span class="sev ' + b[2] + '">' + b[0][0] + ' to ' + b[0][2] + '</span> ' + b[1] + '</div><div class="nums"><span><b>' + c.H + '</b> health</span><span><b>' + c.F + '</b> fire safety</span></div></div>';
    }).join('');
    var cycles = {};
    D.forEach(function (d) { cycles[d[4]] = 1; });
    h += '<div class="sect" id="sec-deficiencies"><span>Deficiencies cited <span class="muted" style="font-weight:400">· ' + D.length + ' in the three most recent inspection cycles</span></span></div>' +
      '<div class="bands">' + bands + '</div>' + seriousTimeline(f) +
      (f.repeat && f.repeat.length ? '<div class="callout"><strong>' + f.repeat.length + (f.repeat.length === 1 ? ' repeat citation' : ' repeat citations') + ':</strong> ' + esc(f.repeat.join(', ')) + '<div class="small muted" style="margin-top:4px">Health deficiency tags cited in more than one of the last three inspection cycles.</div></div>' : '') +
      '<div class="card"><div class="controls"><label class="cb"><input type="checkbox" id="fH" checked> Health</label><label class="cb"><input type="checkbox" id="fF"> Fire safety</label>' +
      '<label class="cb"><input type="checkbox" id="fG"> Actual harm or immediate jeopardy only</label>' +
      '<label class="cb"><input type="checkbox" id="fR"> Repeat citations only</label>' +
      '<select id="fC" aria-label="Inspection cycle"><option value="">All cycles</option>' + Object.keys(cycles).sort().map(function (c) { return '<option value="' + esc(c) + '">Cycle ' + esc(c) + '</option>'; }).join('') + '</select>' +
      '<span id="defcount" class="muted small"></span></div>' +
      '<div class="scroll tall" id="deftable"></div>' + src('Health Deficiencies and Fire Safety Deficiencies') + '</div>';

    /* staffing */
    h += '<div class="sect" id="sec-staffing"><span>Staffing</span></div><div class="card"><div class="scroll"><table><thead><tr><th>Measure</th><th class="n">Facility</th><th class="n">' + esc(f.state) + ' average</th><th class="n">US average</th><th class="n">Facility vs US</th></tr></thead><tbody>' +
      f.staffing.map(function (r) {
        var sb = bs.staffing[r[0]], nb = bn.staffing[r[0]], has = r[0] in bn.staffing;
        var diff = r[1] != null && nb != null ? r[1] - nb : null;
        return '<tr><td>' + esc(r[0]) + (r[1] == null ? fnNote(r[2]) : '') + '</td><td class="n strong">' + fmt(r[1], r[3]) + '</td><td class="n">' +
          (has ? fmt(sb, r[3]) : '<span class="na">Not published</span>') + '</td><td class="n">' + (has ? fmt(nb, r[3]) : '<span class="na">Not published</span>') + '</td><td class="n muted">' +
          (diff == null ? '' : (diff > 0 ? '+' : diff < 0 ? '−' : '') + fmt(Math.abs(diff), r[3])) + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      (R.staffing[1] ? '<p class="small muted" style="margin:12px 0 0">Staffing rating note: ' + esc(fnText(R.staffing[1])) + '</p>' : '') +
      src('Provider Information (Payroll-Based Journal staffing as published by CMS) and State US Averages') + '</div>';
    if (S.lookups.pbj) {
      var pb = f.pbj, pq = S.lookups.pbj;
      h += '<div class="tiles" style="grid-template-columns:repeat(auto-fit,minmax(260px,1fr))">' +
        '<div class="tile"><div class="k">Contract staff share of nurse hours (derived)</div><div class="v">' + (pb ? fmt(pb.contract_share * 100, 1) + '%' : NA) + '</div><div class="s">Contract hours ÷ total nurse hours, ' + esc(pq.period || pq.quarter) + '</div></div>' +
        '<div class="tile"><div class="k">Days with no RN hours reported (derived)</div><div class="v">' + (pb ? pb.zero_rn_days : NA) + '</div><div class="s">' + (pb ? 'Of ' + pb.days + ' days reported, ' : '') + esc(pq.period || pq.quarter) + '</div></div></div>' +
        '<p class="src" style="margin-top:-6px">Derived from the CMS Payroll Based Journal Daily Nurse Staffing file for ' + esc(pq.quarter) + '. The pipeline confirms that file reproduces the published hours per resident day before these figures are shown.</p>';
    }

    /* quality measures, grouped by stay type */
    function qmTable(type) {
      var rows = f.qm.filter(function (q) { return ((L.measures[q[0]] || {}).type || '') === type; });
      if (!rows.length) return '';
      return '<h2 style="margin-top:' + (type === 'Long Stay' ? '0' : '22px') + '">' + (type === 'Long Stay' ? 'Long-stay residents' : 'Short-stay residents') + '</h2><div class="scroll"><table><thead><tr><th>Measure</th><th class="n">Facility</th><th class="n">' + esc(f.state) + ' average</th><th class="n">US average</th><th>Period</th></tr></thead><tbody>' +
        rows.map(function (q) {
          var m = L.measures[q[0]];
          return '<tr><td>' + esc(m.desc) + (m.five_star ? ' <span class="chip tiny">Five-Star</span>' : '') + (q[1] == null ? fnNote(q[2]) : '') + '</td><td class="n strong">' + fmt(q[1], 2) +
            '</td><td class="n">' + fmt(bs.qm[q[0]], 2) + '</td><td class="n">' + fmt(bn.qm[q[0]], 2) + '</td><td class="small muted" style="white-space:nowrap">' + esc(period(m.period)) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    h += '<div class="sect" id="sec-quality"><span>Quality measures <span class="muted" style="font-weight:400">· measures marked Five-Star count toward the quality measure rating</span></span></div><div class="card">' + qmTable('Long Stay') + qmTable('Short Stay') +
      '<p class="small muted" style="margin:12px 0 0">MDS measures show the four-quarter average. Claims-based measures show the risk-adjusted score.</p>' +
      src('MDS Quality Measures, Medicare Claims Quality Measures, and State US Averages') + '</div>';

    /* value-based purchasing */
    if (S.lookups.vbp_fy) {
      var vb = f.vbp, fy = S.lookups.vbp_fy, VY = f.vbp_years || [], med = S.lookups.vbp_median;
      var pctOff = function (m) { return m > 1 ? ((m - 1) * 100).toFixed(2) + '% above' : m === 1 ? 'equal to' : ((1 - m) * 100).toFixed(2) + '% below'; };
      var prior = null;
      VY.forEach(function (y) { if (y[0] === fy - 1) prior = y[1]; });
      var eff = vb && vb.multiplier != null && prior != null ? (vb.multiplier / prior - 1) * 100 : null;
      var effTxt = function (e) { var r = Math.round(e * 100) / 100; return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(2) + '%'; };
      h += '<div class="sect"><span>Medicare value-based purchasing <span class="muted" style="font-weight:400">· fiscal year ' + fy + ' (October ' + (fy - 1) + ' to September ' + fy + ')</span></span></div>' +
        (vb ? '<div class="tiles" style="grid-template-columns:repeat(auto-fit,minmax(220px,1fr))">' +
          '<div class="tile"><div class="k">Change from FY ' + (fy - 1) + '</div><div class="v"' + (eff == null ? '' : ' style="color:var(--' + (eff > 0 ? 'good' : eff < 0 ? 'bad' : 'ink') + ')"') + '>' + (eff == null ? NA : effTxt(eff)) + '</div><div class="s">' +
            (eff == null ? 'This facility has no FY ' + (fy - 1) + ' multiplier to compare with.' : 'Multiplier went from ' + prior.toFixed(4) + ' to ' + vb.multiplier.toFixed(4) + '. This is the program\'s effect on the Medicare Part A rate compared with last year, before CMS\'s annual rate update.') + '</div></div>' +
          '<div class="tile"><div class="k">Incentive payment multiplier</div><div class="v">' + (vb.multiplier == null ? NA : vb.multiplier.toFixed(4)) + '</div><div class="s">' + (vb.multiplier == null ? '' : 'Part A payments are ' + pctOff(vb.multiplier) + ' the rate with no program.' + (med ? ' The typical facility is ' + pctOff(med) + '.' : '')) + '</div></div>' +
          '<div class="tile"><div class="k">Performance score</div><div class="v">' + fmt(vb.score, 1) + '</div><div class="s">Out of 100</div></div>' +
          '<div class="tile"><div class="k">National ranking</div><div class="v">' + fmt(vb.ranking, 0) + '</div><div class="s">1 is the best performer</div></div></div>' :
          '<div class="card"><p style="margin:0">This facility is not in the CMS value-based purchasing file for fiscal year ' + fy + '.</p></div>') +
        (VY.length > 1 ? '<div class="card" style="padding:6px 8px"><div class="scroll"><table class="cards"><thead><tr><th>Fiscal year</th><th class="n">Incentive payment multiplier</th><th class="n">Against the rate with no program</th><th class="n">Program effect on the rate from the year before</th></tr></thead><tbody>' +
          VY.slice().reverse().map(function (y, k, arr) {
            var before = arr[k + 1] && arr[k + 1][0] === y[0] - 1 ? arr[k + 1][1] : null, e = before == null ? null : (y[1] / before - 1) * 100;
            return '<tr><td>FY ' + y[0] + '</td><td class="n strong">' + y[1].toFixed(4) + '</td><td class="n">' + effTxt((y[1] - 1) * 100) + '</td><td class="n">' + (e == null ? '<span class="na">No prior year</span>' : '<span class="dir ' + (e > 0 ? 'good' : e < 0 ? 'bad' : '') + '">' + effTxt(e) + '</span>') + '</td></tr>';
          }).join('') + '</tbody></table></div></div>' : '') +
        '<p class="src" style="margin-top:-6px">Source: CMS SNF VBP Facility-Level Datasets, FY ' + (VY.length ? VY[0][0] : fy) + ' to FY ' + fy + '. CMS withholds 2% of Medicare Part A payments and pays a portion back based on performance; the multiplier is the net result. The year-over-year figure is this year\'s multiplier divided by last year\'s. It covers traditional Medicare Part A only, not Medicare Advantage or Medicaid, and it does not include the annual rate update CMS applies to every facility.' + (VY.some(function (y) { return y[0] === 2023; }) ? ' In FY 2023 CMS gave every facility the same multiplier.' : '') + '</p>';
    }

    /* penalties */
    h += '<div class="sect" id="sec-penalties"><span>Penalties <span class="muted" style="font-weight:400">· last three years</span></span></div><div class="card">' +
      (P.rows.length ? '<div class="scroll"><table><thead><tr><th>Penalty date</th><th>Type</th><th class="n">Fine amount</th><th>Denial start</th><th class="n">Denial length (days)</th></tr></thead><tbody>' +
        P.rows.map(function (r) {
          var fine = r[1] === 'Fine';
          return '<tr><td>' + fdate(r[0]) + '</td><td>' + esc(r[1]) + '</td><td class="n">' + (fine ? money(r[2]) : '') + '</td><td>' + (fine ? '' : fdate(r[3])) + '</td><td class="n">' + (fine ? '' : fmt(r[4], 0)) + '</td></tr>';
        }).join('') + '<tr class="total"><td colspan="2">Total fines (' + fmt(P.fines, 0) + ')</td><td class="n">' + money(P.fine_total) + '</td><td colspan="2"></td></tr></tbody></table></div>' :
        '<p style="margin:0">No fines or payment denials reported by CMS in the last three years.</p>') +
      '<p class="small muted" style="margin:12px 0 0">Number of fines: ' + esc(f.state) + ' average ' + fmt(bs['Number of Fines'], 1) + ' · US average ' + fmt(bn['Number of Fines'], 1) + '. Fine dollars: ' + esc(f.state) + ' average ' + money(bs['Fine Amount in Dollars']) + ' · US average ' + money(bn['Fine Amount in Dollars']) + '.</p>' +
      src('Penalties, Provider Information, and State US Averages') + '</div>';

    /* ownership */
    h += '<div class="sect" id="sec-peers"><span>Nearby facilities <span class="muted" style="font-weight:400">· how this facility compares with those around it</span></span></div><div class="card" id="peers"></div>';
    var deal = f.chow_deal;
    h += '<div class="sect" id="sec-ownership"><span>Ownership and management <span class="muted" style="font-weight:400">· ' + f.owners.length + ' reported</span></span></div><div class="card">' +
      (deal ? '<div class="callout" style="margin-bottom:14px"><strong>Change of ownership effective ' + fdate(deal[0]) + '.</strong> Buyer: ' + esc(deal[1] || 'not reported') + '. Seller: ' + esc(deal[2] || 'not reported') + '.<div class="small muted" style="margin-top:4px">As reported in CMS\'s Skilled Nursing Facility Change of Ownership file, which records Medicare enrollment transactions. It does not by itself establish a sale of the real estate.</div></div>' :
        f.chow_12m ? '<div class="callout" style="margin-bottom:14px"><strong>CMS flags a change of ownership in the last 12 months.</strong> No transaction for this facility is in CMS\'s change of ownership file yet.</div>' : '') +
      (f.chow_history && f.chow_history.length ? '<h3 class="subh" style="margin-top:0">Changes of ownership on file with CMS</h3><div class="scroll"><table class="cards"><thead><tr><th>Effective date</th><th>Buyer</th><th>Seller</th><th>Type</th></tr></thead><tbody>' +
        f.chow_history.map(function (t) { return '<tr><td style="white-space:nowrap">' + fdate(t[0]) + '</td><td>' + esc(t[1] || 'Not reported') + '</td><td>' + esc(t[2] || 'Not reported') + '</td><td>' + esc(t[3] || '') + (t[5] ? '<div><span class="chip tiny" data-tip="CMS\'s file lists this transaction under ' + esc(t[4]) + ', not ' + esc(f.ccn) + '. It is matched to this facility by: ' + esc(t[5]) + '.">Supported match · filed as ' + esc(t[4]) + '</span></div>' : '') + '</td></tr>'; }).join('') +
        '</tbody></table></div>' + (f.chow_history.some(function (t) { return t[5]; }) ? '<p class="small" style="margin:8px 0 0"><b>Supported match:</b> ' + f.chow_history.filter(function (t) { return t[5]; }).map(function (t) { return 'CMS\'s file lists the ' + fdate(t[0]) + ' transaction under the identifier ' + esc(t[4]) + ' rather than this facility\'s CCN, ' + esc(f.ccn) + '. CMS does not explain the suffix and publishes no crosswalk. The transaction is matched to this facility on this evidence: ' + esc(t[5]) + '.'; }).join(' ') + '</p>' : '') + '<p class="src" style="margin:8px 0 0">CMS\'s file starts in 2016 and records Medicare enrollment changes of ownership. It does not show real estate sales or prices, and a transaction takes months to appear.</p><div id="chowperf"></div><h3 class="subh">Current owners and managers</h3>' :
        '<p class="muted small" style="margin:0 0 12px">CMS\'s change of ownership file, which starts in 2016, has no transaction for this facility.</p>') +
      (f.owners.length ? '<div class="scroll tall"><table><thead><tr><th>Name</th><th>Role</th><th>Type</th><th class="n">Ownership</th><th>Associated since</th></tr></thead><tbody>' +
        f.owners.map(function (o) {
          return '<tr><td class="strong">' + (o[2] ? '<a href="#/owner/' + encodeURIComponent(o[2]) + '">' + esc(o[2]) + '</a>' : NA) + '</td><td>' + esc(o[0]) + '</td><td>' + esc(o[1] || '') + '</td><td class="n">' + esc(o[3] || '') + '</td><td>' + esc((o[4] || '').replace(/^since\s+/i, '')) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p style="margin:0">' + NA + '</p>') + src('Ownership') + '</div>';

    h += notesCard('f:' + f.ccn);
    h += '<div class="sect noprint" id="sec-narrative"><span>Lender narrative draft <span class="muted" style="font-weight:400">· Subject\'s State Surveys section</span></span></div><div class="card noprint">' +
      '<p class="muted small" style="margin-top:0">Filled only from the CMS figures on this page, in the wording of approved Bravo narratives. The POC column shows the correction date CMS publishes for each survey, using the latest date when a survey has more than one, as in approved Bravo narratives. Surveys listed are those with health deficiencies, plus any annual survey with none. Anything CMS does not publish is marked [TBD]. Review against the state survey documents before use.</p>' +
      '<pre id="narr" class="narr"></pre><div class="controls" style="margin:10px 0 0"><button id="narrcopy">Copy text</button><span id="narrmsg" class="muted small"></span></div></div>';
    app.innerHTML = h;
    setPrintFooter('Bravo Capital · SNF Analytics · ' + f.name + ' (CCN ' + f.ccn + ') · CMS data as of ' + fdate(S.manifest.processing_date));
    sinceLast(f.ccn, document.getElementById('sincelast'));
    drawPeers(f.ccn);
    wireNotes();
    document.getElementById('narr').textContent = narrativeDraft(f);
    document.getElementById('narrcopy').addEventListener('click', function () {
      var t = document.getElementById('narr').textContent, msg = document.getElementById('narrmsg');
      if (navigator.clipboard) navigator.clipboard.writeText(t).then(function () { msg.textContent = 'Copied.'; }, function () { msg.textContent = 'Select the text and copy it manually.'; });
      else msg.textContent = 'Select the text and copy it manually.';
    });
    document.getElementById('fxlsx').addEventListener('click', function () { exportXlsx(fileSafe(f.name) + '_' + f.ccn + '_' + S.manifest.processing_date + '.xlsx', facilitySheets(f), this); });

    function drawDefs() {
      var showH = document.getElementById('fH').checked, showF = document.getElementById('fF').checked, gOnly = document.getElementById('fG').checked, cyc = document.getElementById('fC').value, rOnly = document.getElementById('fR').checked;
      var isRepeat = function (d) { return d[1] === 'H' && f.repeat && f.repeat.indexOf(d[2]) !== -1; };
      var rows = D.filter(function (d) {
        return ((d[1] === 'H' && showH) || (d[1] === 'F' && showF)) && (!gOnly || 'GHIJKL'.indexOf(d[3]) !== -1) && (!cyc || d[4] === cyc) && (!rOnly || isRepeat(d));
      });
      document.getElementById('defcount').textContent = rows.length + ' of ' + D.length + ' shown';
      document.getElementById('deftable').innerHTML = rows.length ?
        '<table class="cards"><thead><tr><th>Survey date</th><th>Type</th><th>Tag</th><th>' + term('Severity', 'sev') + '</th><th>Cycle</th><th>Deficiency</th><th>Found during</th><th>Correction</th></tr></thead><tbody>' +
        rows.map(function (d) {
          var ds = L.descs[d[5]] || ['', ''];
          var found = [d[6] ? 'Standard survey' : null, d[7] ? 'Complaint' : null, d[8] ? 'Infection control' : null].filter(Boolean).join(', ');
          return '<tr><td style="white-space:nowrap">' + fdate(d[0]) + (d[12] ? fnNote(d[12]) : '') + '</td><td>' + (d[1] === 'H' ? 'Health' : 'Fire safety') + '</td><td>' + esc(d[2]) + (isRepeat(d) ? '<div><span class="chip tiny warn">Repeat</span></div>' : '') + '</td><td><span class="sev ' + sevClass(d[3]) + '">' + esc(d[3]) +
            '</span></td><td>' + esc(d[4]) + '</td><td>' + esc(ds[0]) + '<div class="muted small">' + esc(ds[1]) + (d[11] ? ' · Under dispute resolution' : '') + '</div></td><td>' + esc(found) +
            '</td><td>' + esc(d[9]) + (d[10] ? '<div class="muted small">' + fdate(d[10]) + '</div>' : '') + '</td></tr>';
        }).join('') + '</tbody></table>' : '<p class="muted">No deficiencies match the selected filters.</p>';
      labelCells(document.getElementById('deftable'));
    }
    ['fH', 'fF', 'fG', 'fC', 'fR'].forEach(function (id) { document.getElementById(id).addEventListener('change', drawDefs); });
    drawDefs();
    Array.prototype.forEach.call(app.querySelectorAll('.secnav [data-go]'), function (b) {
      b.addEventListener('click', function () { document.getElementById(b.dataset.go).scrollIntoView({ behavior: 'smooth', block: 'start' }); });
    });
    var addsel = document.getElementById('addsel');
    addsel.addEventListener('change', function () { if (addsel.value !== '__new') S.target = addsel.value; });
    document.getElementById('addbtn').addEventListener('click', function () {
      var id = targetPortfolio(addsel);
      if (!id) return;
      var r = addCcns(id, [f.ccn]);
      document.getElementById('addmsg').textContent = !r ? 'Could not save.' : (r.added ? 'Added to ' : 'Already in ') + r.name + '.';
      if (r) addsel.innerHTML = pfOptions(id);
    });
    window.scrollTo(0, 0);
  }

  /* ---------- Data status ---------- */
  function when(iso) {
    var d = new Date(iso);
    return isNaN(d) ? String(iso) : d.toLocaleString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric', hour: 'numeric', minute: '2-digit' });
  }
  function ago(iso) {
    var mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (isNaN(mins)) return '';
    if (mins < 1) return 'just now';
    if (mins < 60) return mins + (mins === 1 ? ' minute ago' : ' minutes ago');
    var hrs = Math.round(mins / 60);
    if (hrs < 48) return hrs + (hrs === 1 ? ' hour ago' : ' hours ago');
    return Math.round(hrs / 24) + ' days ago';
  }
  /* Refresh activity comes straight from the repository's public run history,
     so it is current even when a check found nothing new and did not rebuild. */
  function loadRuns() {
    var m = S.manifest, box = document.getElementById('runs'), lc = document.getElementById('lastcheck'), lcs = document.getElementById('lastcheck-s');
    if (!m.repo) { box.innerHTML = '<p class="muted">Run history is not available in this build.</p>'; lc.textContent = 'Not available'; return; }
    fetch('https://api.github.com/repos/' + m.repo + '/actions/workflows/snf-refresh.yml/runs?per_page=15', { headers: { Accept: 'application/vnd.github+json' } })
      .then(function (r) { if (!r.ok) throw new Error('GitHub returned ' + r.status); return r.json(); })
      .then(function (data) {
        if (!document.getElementById('runs')) return;
        var runs = data.workflow_runs || [], built = new Date(m.built_at).getTime();
        var label = function (r) {
          if (r.event === 'schedule') return 'Automatic check';
          if (r.event === 'push') return 'Site update';
          if (r.event === 'workflow_dispatch') return r.triggering_actor && /\[bot\]$/.test(r.triggering_actor.login) ? 'Portfolio change' : 'Manual run';
          return r.event;
        };
        var outcome = function (r) {
          if (r.status !== 'completed') return ['In progress', 'warn'];
          if (r.conclusion !== 'success') return ['Failed; the site kept its last good version', 'fail'];
          var a = new Date(r.run_started_at).getTime(), b = new Date(r.updated_at).getTime();
          if (built >= a && built <= b + 90000) return ['Succeeded; site rebuilt', 'pass'];
          return (b - a < 45000) ? ['Succeeded; no new CMS release, nothing to update', 'pass'] : ['Succeeded; site rebuilt', 'pass'];
        };
        var done = runs.filter(function (r) { return r.status === 'completed'; })[0];
        if (done) {
          lc.textContent = when(done.run_started_at);
          lcs.textContent = ago(done.run_started_at) + ' · ' + label(done) + ' · ' + outcome(done)[0];
        } else { lc.textContent = 'No runs yet'; }
        var lastAuto = runs.filter(function (r) { return r.event === 'schedule' && r.status === 'completed'; })[0];
        box.innerHTML = (lastAuto ? '<p style="margin-top:0">Last automatic check: <strong>' + esc(when(lastAuto.run_started_at)) + '</strong> <span class="muted">(' + esc(ago(lastAuto.run_started_at)) + ')</span></p>' : '<p style="margin-top:0" class="muted">No automatic check appears in the most recent runs.</p>') +
          '<div class="scroll"><table><thead><tr><th>Started</th><th>How long ago</th><th>Type</th><th>Result</th></tr></thead><tbody>' +
          runs.map(function (r) {
            var o = outcome(r);
            return '<tr><td>' + esc(when(r.run_started_at)) + '</td><td class="muted">' + esc(ago(r.run_started_at)) + '</td><td>' + esc(label(r)) + '</td><td class="status-' + o[1] + '">' + esc(o[0]) + '</td></tr>';
          }).join('') + '</tbody></table></div>';
      })
      .catch(function (e) {
        if (!document.getElementById('runs')) return;
        lc.textContent = 'Not available right now';
        box.innerHTML = '<p class="muted">The run history could not be loaded (' + esc(e.message) + '). GitHub limits how often it can be read; try again in a few minutes.</p>';
      });
  }

  function renderStatus() {
    var m = S.manifest, ds = m.datasets;
    app.innerHTML = '<div class="card"><h1>Data status</h1>' +
      '<div class="tiles" style="margin:14px 0 6px">' +
      '<div class="tile"><div class="k">Last checked CMS for new data</div><div class="v" id="lastcheck" style="font-size:18px">Loading…</div><div class="s" id="lastcheck-s"></div></div>' +
      '<div class="tile"><div class="k">Site last rebuilt</div><div class="v" style="font-size:18px">' + esc(when(m.built_at)) + '</div><div class="s">' + esc(ago(m.built_at)) + '</div></div>' +
      '<div class="tile"><div class="k">CMS release on display</div><div class="v" style="font-size:18px">' + fdate(m.processing_date) + '</div><div class="s">' + m.facility_count.toLocaleString() + ' facilities' + (m.datasets.provider && m.datasets.provider.next_update ? ' · CMS lists its next update as ' + fdate(m.datasets.provider.next_update) : '') + '</div></div></div>' +
      '<p class="muted">The pipeline checks CMS twice a day. A new release is published here only if every gate below passes. If a gate fails, this site keeps showing the last release that passed. Pipeline version ' + esc(m.pipeline_version) + '.</p></div>' +
      '<div class="card"><h2>Recent refresh activity</h2><div id="runs"><p class="muted">Loading…</p></div>' +
      '<p class="src">Times are shown in your local time. Automatic checks are scheduled twice a day; GitHub often starts them several hours late. A check that finds no new CMS release finishes without rebuilding the site.</p></div>' +
      '<div class="card"><h2>Reconciliation checks for this release</h2><div class="scroll"><table><thead><tr><th>Check</th><th>Type</th><th>Result</th><th>Detail</th></tr></thead><tbody>' +
      m.checks.map(function (c) {
        return '<tr><td>' + esc(c.name) + '</td><td>' + (c.level === 'gate' ? 'Gate' : 'Informational') + '</td><td class="status-' + c.status + '">' + (c.status === 'pass' ? 'Pass' : c.status === 'warn' ? 'Note' : 'Fail') + '</td><td>' + esc(c.detail) + '</td></tr>';
      }).join('') + '</tbody></table></div></div>' +
      chowRecon() + '<div class="card"><h2>Source files</h2><div class="scroll"><table><thead><tr><th>CMS dataset</th><th>File</th><th class="n">Rows</th><th>CMS modified</th><th>CMS released</th><th>Next CMS update</th><th>SHA-256</th></tr></thead><tbody>' +
      Object.keys(ds).map(function (k) {
        var d = ds[k];
        return '<tr><td>' + esc(d.title) + '</td><td class="small">' + esc(d.file) + '</td><td class="n">' + fmt(d.rows, 0) + '</td><td>' + fdate(d.modified) + '</td><td>' + fdate(d.released) + '</td><td>' + fdate(d.next_update) + '</td><td class="small" title="' + esc(d.sha256) + '">' + esc((d.sha256 || '').slice(0, 12)) + '…</td></tr>';
      }).join('') + '</tbody></table></div></div>';
    loadRuns();
  }

  /* Change of ownership transactions: how each row of CMS's file was matched, tied to the file's row count */
  function chowRecon() {
    var c = S.lookups.chow_recon;
    if (!c) return '';
    var rows = [['Exact CCN match', c.exact, 'The buyer CCN in CMS\'s file is a CCN in this release.'],
      ['Supported match', c.supported, 'Filed under a longer enrollment identifier; matched by exact legal name and the address on the buyer\'s Medicare enrollment.' + (c.kept_from_cache ? ' ' + c.kept_from_cache + ' kept from an earlier release because they could not be re-checked in this one.' : '')],
      ['Possible match, not confirmed', c.possible, 'The identifier starts with a current CCN but the address evidence is missing or incomplete. Not added to a facility\'s history.'],
      ['Unmatched to a current CCN', c.unmatched, 'The identifier is not a CCN in this release.']];
    var sum = c.exact + c.supported + c.possible + c.unmatched, total = sum + (c.not_usable || 0);
    if (c.not_usable) rows.push(['Not usable', c.not_usable, 'No effective date or no buyer identifier.']);
    return '<div class="card" id="chowrecon"><h2>Change of ownership transactions</h2><div class="scroll"><table><thead><tr><th>Match</th><th class="n">Transactions</th><th>Meaning</th></tr></thead><tbody>' +
      rows.map(function (r) { return '<tr><td>' + r[0] + '</td><td class="n">' + fmt(r[1], 0) + '</td><td>' + r[2] + '</td></tr>'; }).join('') +
      '<tr><td class="strong">Total</td><td class="n strong">' + fmt(total, 0) + '</td><td>' + (c.file_rows == null ? '' : total === c.file_rows ? '<span class="status-pass">Ties</span> to the ' + fmt(c.file_rows, 0) + ' rows in CMS\'s change of ownership file.' : '<span class="status-fail">Does not tie</span> to the ' + fmt(c.file_rows, 0) + ' rows in CMS\'s file.') + '</td></tr></tbody></table></div>' +
      '<p class="src">' + (c.after_release ? c.after_release + ' of these are dated after this release and are not shown yet. ' : '') + (c.enroll_available ? 'Enrollment addresses: CMS Skilled Nursing Facility Enrollments file of ' + fdate(c.enroll_version) + (c.enroll_cached ? '. <b>This is a saved copy</b>: the current file could not be downloaded or read for this release, so the last copy that was read is used and earlier supported matches are kept.' : ', read for this release.') : 'CMS\'s Enrollments file was not available and no saved copy is on hand, so no transaction could be matched by address in this release.') + ' <a href="#/chow/all">Open the transaction register</a></p></div>';
  }

  /* ---------- Portfolios ---------- */
  function renderPortfolios() {
    var list = loadPortfolios();
    tidyLocal();
    list = loadPortfolios();
    var rowsHtml = S.shared.map(function (p) {
      return '<tr><td><a href="#/shared/' + esc(p.id) + '">' + esc(p.name) + '</a></td><td class="n">' + p.ccns.length + '</td><td></td><td class="n">' +
        (canShare() ? '<button data-sdel="' + esc(p.id) + '">Delete</button>' : '') + '</td></tr>';
    }).concat(list.map(function (p) {
      return '<tr><td><a href="#/portfolio/' + esc(p.id) + '">' + esc(p.name) + '</a></td><td class="n">' + p.ccns.length + '</td><td class="muted small">' + (sharedByName(p.name) ? 'Unsaved changes on this device' : 'On this device only') + '</td>' +
        '<td class="n">' + (canShare() && p.ccns.length ? '<button data-share="' + esc(p.id) + '" class="primary">Save for everyone</button> ' : '') + '<button data-del="' + esc(p.id) + '">' + (sharedByName(p.name) ? 'Discard changes' : 'Delete') + '</button></td></tr>';
    })).join('');
    app.innerHTML = '<div class="card"><h1>Portfolios</h1>' +
      '<p class="muted">Everyone sees the same portfolios. Creating, changing, or deleting one opens a short request on GitHub; select "Submit new issue" there and the change shows for everyone about three minutes later.</p>' + pendingBanner() +
      (rowsHtml ? '<div class="scroll"><table><thead><tr><th>Name</th><th class="n">Facilities</th><th></th><th></th></tr></thead><tbody>' + rowsHtml + '</tbody></table></div>' : '<p>No portfolios yet.</p>') +
      '</div>' +
      '<div class="card"><h2>New portfolio</h2><div class="controls"><input id="pname" type="search" placeholder="Portfolio name" style="max-width:340px"></div>' +
      '<textarea id="pccns" rows="4" placeholder="Optional. Paste CCNs separated by commas, spaces, or new lines, or leave blank and add facilities afterwards. Leading zeros dropped by Excel are restored."></textarea>' +
      '<div class="controls" style="margin-top:10px"><button id="pcreate">Create portfolio</button><span id="pmsg" class="muted small"></span></div></div>' +
      '<div class="card"><h2>CMS chains</h2><p class="muted">Every chain CMS identifies is available as a ready-made portfolio.</p>' +
      '<div class="controls"><input id="cq" type="search" placeholder="Chain name"></div><div id="chains"></div></div>';
    Array.prototype.forEach.call(app.querySelectorAll('[data-sdel]'), function (b) {
      b.addEventListener('click', function () {
        var p = S.shared.filter(function (x) { return x.id === b.dataset.sdel; })[0];
        if (!p || !confirm('Delete "' + p.name + '" for everyone?')) return;
        sendForEveryone('delete', p.name, []);
        renderPortfolios();
      });
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-share]'), function (b) {
      b.addEventListener('click', function () {
        var p = loadPortfolios().filter(function (x) { return x.id === b.dataset.share; })[0];
        if (!p) return;
        sendForEveryone('save', p.name, p.ccns);
        renderPortfolios();
      });
    });
    Array.prototype.forEach.call(app.querySelectorAll('[data-del]'), function (b) {
      b.addEventListener('click', function () {
        if (!confirm('Delete this portfolio from this device?')) return;
        savePortfolios(loadPortfolios().filter(function (p) { return p.id !== b.dataset.del; }));
        renderPortfolios();
      });
    });
    var ct = document.getElementById('copytracked');
    if (ct) ct.addEventListener('click', function () {
      var all = [];
      loadPortfolios().forEach(function (p) { p.ccns.forEach(function (c) { if (all.indexOf(c) === -1) all.push(c); }); });
      var text = all.join(','), msg = document.getElementById('trackedmsg');
      if (navigator.clipboard) navigator.clipboard.writeText(text).then(function () { msg.textContent = all.length + ' CCNs copied from ' + loadPortfolios().length + ' portfolios.'; }, function () { prompt('Copy these CCNs', text); });
      else prompt('Copy these CCNs', text);
    });
    document.getElementById('pcreate').addEventListener('click', function () {
      var name = document.getElementById('pname').value.trim(), ccns = Rollup.parseCcns(document.getElementById('pccns').value), msg = document.getElementById('pmsg');
      if (!name) { msg.textContent = 'Enter a name.'; return; }
      if (!ccns.length && document.getElementById('pccns').value.trim()) { msg.textContent = 'No valid CCNs found in the text. Clear the box to create an empty portfolio.'; return; }
      if (sharedByName(name)) { msg.textContent = 'A portfolio with that name already exists. Open it and choose Edit.'; return; }
      var p = createPortfolio(name, ccns);
      if (!p) { msg.textContent = 'This browser would not save the portfolio. Use the link view instead.'; return; }
      if (canShare() && ccns.length) sendForEveryone('save', name, ccns);
      location.hash = '#/portfolio/' + p.id;
    });
    var cq = document.getElementById('cq');
    function drawChains() {
      var t = cq.value.toLowerCase().trim(), C = S.lookups.chains;
      var ids = Object.keys(C).filter(function (id) { return !t || C[id].name.toLowerCase().indexOf(t) !== -1; })
        .sort(function (a, b) { return (C[b].count || 0) - (C[a].count || 0); });
      document.getElementById('chains').innerHTML = '<p class="muted small">' + ids.length + ' chains' + (ids.length > 50 ? ', showing the 50 largest' : '') + '.</p><div class="scroll"><table><thead><tr><th>Chain</th><th class="n">Facilities</th><th class="n">Avg overall rating (CMS)</th></tr></thead><tbody>' +
        ids.slice(0, 50).map(function (id) {
          return '<tr><td><a href="#/chain/' + esc(id) + '">' + esc(C[id].name) + '</a></td><td class="n">' + fmt(C[id].count, 0) + '</td><td class="n">' + fmt(C[id].overall, 1) + '</td></tr>';
        }).join('') + '</tbody></table></div>';
    }
    cq.addEventListener('input', drawChains);
    drawChains();
  }

  /* Open a link of the form #/import/<name>/<ccns> to save a named portfolio in
     this browser in one step. The part of a web address after # is never sent
     to the server, so the name stays on this device. Opening the same link
     twice does not create a duplicate. */
  function importPortfolio(rest) {
    var i = rest.indexOf('/');
    var name = '', ccns = [];
    try { name = decodeURIComponent(i === -1 ? rest : rest.slice(0, i)).trim(); } catch (e) { name = ''; }
    if (i !== -1) ccns = Rollup.parseCcns(decodeURIComponent(rest.slice(i + 1)));
    if (!name || !ccns.length) {
      app.innerHTML = '<a class="back" href="#/portfolios">← All portfolios</a><div class="card"><h1>This link is incomplete</h1><p>It needs a portfolio name and at least one CCN.</p></div>';
      return;
    }
    var key = ccns.slice().sort().join(',');
    var existing = loadPortfolios().filter(function (p) { return p.name === name && p.ccns.slice().sort().join(',') === key; })[0];
    var p = existing || createPortfolio(name, ccns);
    if (!p) { drawPortfolio({ title: name, ccns: ccns }); return; }   // storage unavailable: show it unsaved
    location.replace('#/portfolio/' + p.id);
  }

  function renderShared(id) {
    var p = S.shared.filter(function (x) { return x.id === id; })[0];
    if (!p) { app.innerHTML = '<a class="back" href="#/portfolios">← All portfolios</a><div class="card"><h1>Portfolio not found</h1><p>No portfolio has that name.</p></div>'; return; }
    drawPortfolio({ title: p.name, ccns: p.ccns, shared: true });
  }

  function renderSaved(id) {
    var p = loadPortfolios().filter(function (x) { return x.id === id; })[0];
    if (!p) { app.innerHTML = '<a class="back" href="#/portfolios">← Portfolios</a><div class="card"><h1>Portfolio not found</h1><p>This portfolio is not saved in this browser.</p></div>'; return; }
    drawPortfolio({ title: p.name, ccns: p.ccns, savedId: p.id });
  }

  function renderChain(id) {
    var c = S.lookups.chains[id];
    if (!c) { app.innerHTML = '<a class="back" href="#/portfolios">← Portfolios</a><div class="card"><h1>Chain not found</h1><p>No chain with ID ' + esc(id) + ' is in the current CMS release.</p></div>'; return; }
    var ccns = S.index.filter(function (r) { return r[IX.chainId] === id; }).map(function (r) { return r[0]; });
    drawPortfolio({ title: c.name, ccns: ccns, chain: c });
  }

  /* [label, value, format, 'np' when hidden unless "All columns" is on (and always in print), glossary key] */
  var PCOLS = [
    ['Facility', IX.name, 's'], ['State', IX.state, 's'], ['Beds', IX.beds, 0], ['Avg residents', IX.residents, 1, 'np'], ['Occupancy', 'occ', 'p', '', 'occ'],
    ['Overall ★', IX.overall, '*'], ['Health ★', IX.health, '*'], ['Staffing ★', IX.staffing, '*'], ['QM ★', IX.qm, '*', '', 'qm'],
    ['Nurse HPRD', IX.hprd, 2, 'np', 'hprd'], ['RN HPRD', IX.rnHprd, 2, 'np', 'hprd'], ['Turnover %', IX.turnover, 1, 'np'],
    ['Cycle 1 defs', IX.c1defs, 0, 'np', 'cycle'], ['Weighted score', IX.weighted, 1, 'np', 'weighted'], ['Harm cites', IX.harm, 0, '', 'harm'], ['IJ cites', IX.jeopardy, 0, '', 'ij'],
    ['Repeat tags', IX.repeats, 0, 'np', 'repeat'], ['Fines', IX.fines, 0, 'np'], ['Fine $', IX.fineTotal, '$'], ['Pay denials', IX.denials, 0, 'np', 'denial'], ['Screening score', IX.risk, 0, '', 'score'], ['Flags', 'flags', 'f']
  ];
  function pval(r, key) { return key === 'occ' ? (r[IX.beds] && r[IX.residents] != null ? r[IX.residents] / r[IX.beds] : null) : r[key]; }

  function drawPortfolio(o) {
    var map = byCcn(), rows = [], missing = [];
    o.ccns.forEach(function (c) { if (map[c]) rows.push(map[c]); else missing.push(c); });
    var s = Rollup.summarize(rows), nat = S.lookups.benchmarks.NATION.ratings;
    var sort = { key: IX.name, dir: 1 };
    var US = S.lookups.benchmarks.NATION;
    function avg(m, dec) { return m.avg == null ? NA : fmt(m.avg, dec); }
    function pct(n) { return s.facilities ? fmt(100 * n / s.facilities, 1) + '%' : ''; }
    var h = printHead(o.owner ? 'Owner report' : 'Portfolio report') + (o.owner ? '<a class="back" href="#/owners">← Owner lookup</a>' : '<a class="back" href="#/portfolios">← All portfolios</a>') +
      '<div class="phead"><div><h1>' + esc(o.title) + '</h1><div class="sub">' + (o.owner ? o.owner.kind + ' in CMS ownership records · ' : o.chain ? 'CMS chain · ' : o.shared ? 'Portfolio · ' : o.savedId ? (sharedByName(o.title) ? 'Unsaved changes on this device · ' : 'On this device only until saved for everyone · ') : 'Unsaved list · ') +
      s.facilities.toLocaleString() + (s.facilities === 1 ? ' facility' : ' facilities') +
      (o.chain && o.chain.count != null && o.chain.count !== s.facilities ? ' (CMS reports ' + o.chain.count + ')' : '') + ' · CMS data as of ' + fdate(S.manifest.processing_date) + '</div></div>' +
      '<div class="controls">' + (o.savedId ? (canShare() ? '<button id="pshare" class="primary"' + (o.ccns.length ? '' : ' disabled') + '>Save for everyone</button>' : '') + '<button id="prename">Rename</button>' :
        o.shared ? '<button id="pedit">Edit</button>' + (canShare() ? '<button id="psdel">Delete</button>' : '') : '<button id="psave" class="primary">Save as portfolio</button>') +
      '<button id="pxlsx">Download Excel</button><button onclick="window.print()">Print / PDF</button></div></div>' +
      (o.savedId || o.shared ? pendingBanner() : '') +
      (s.sff + s.sffCandidates > 0 ? '<div class="callout sffnote"><strong>This portfolio includes ' +
        [s.sff ? s.sff + (s.sff === 1 ? ' Special Focus Facility' : ' Special Focus Facilities') : '', s.sffCandidates ? s.sffCandidates + (s.sffCandidates === 1 ? ' SFF candidate' : ' SFF candidates') : ''].filter(Boolean).join(' and ') +
        '.</strong> ' + rows.filter(function (r) { return r[IX.sff]; }).slice(0, 12).map(function (r) { return '<a href="#/f/' + esc(r[0]) + '">' + esc(r[1]) + '</a> (' + esc(r[IX.sff]) + ')'; }).join(', ') +
        (s.sff + s.sffCandidates > 12 ? ', and ' + (s.sff + s.sffCandidates - 12) + ' more' : '') + '</div>' : '') +
      (missing.length ? '<div class="callout"><strong>' + missing.length + ' CCN' + (missing.length > 1 ? 's are' : ' is') + ' not in the current CMS release:</strong> ' + esc(missing.join(', ')) +
        '<div class="small muted" style="margin-top:4px">A CCN drops out when a facility closes, loses certification, or receives a new CCN. These are excluded from every figure below.</div></div>' : '');
    var addCard = !o.savedId ? '' : '<div class="card addcard"><h2>Add facilities</h2>' +
      '<div class="controls"><input id="addq" type="search" placeholder="Search by facility name, CCN, city, county, ZIP, or chain"></div><div id="addhits"></div>' +
      '<details style="margin-top:8px"><summary class="small">Paste a list of CCNs instead</summary><textarea id="addccns" rows="3" style="margin-top:8px" placeholder="CCNs separated by commas, spaces, or new lines"></textarea>' +
      '<div class="controls" style="margin-top:8px"><button id="addpaste">Add CCNs</button><span id="addpmsg" class="muted small"></span></div></details></div>';
    h += addCard;
    if (!rows.length) {
      app.innerHTML = h + '<div class="card"><p>' + (o.savedId ? 'This portfolio is empty. Add facilities above, or from any facility report or search result.' : 'No facilities to show.') + '</p></div>';
      wire(); wireAdd(); return;
    }

    /* Tier line: how many facilities sit in each tier, worst first */
    var TL = S.lookups.risk.tiers, tc = Rollup.tierCounts(rows, TL), topN = tc[TL.length - 1];
    var topRows = rows.filter(function (r) { return Rollup.tierOf(r, TL) === TL.length - 1; }).sort(function (a, b) { return (b[IX.risk] || 0) - (a[IX.risk] || 0); });
    h += '<div class="card tierline' + (topN ? ' hot' : '') + '"><div class="tl-head">' +
      '<span class="tl-main"><b>' + topN + ' of ' + s.facilities + '</b> ' + (s.facilities === 1 ? 'facility is ' : 'facilities are ') + esc(TL[TL.length - 1][2]) + '</span>' +
      '<span class="tl-chips">' + TL.map(function (t, i) { return [t, i]; }).reverse().map(function (x) {
        return '<button class="chip tier t' + x[1] + '" data-tier="' + x[1] + '" aria-pressed="false" title="Show only these facilities">' + esc(x[0][2]) + ' <b>' + tc[x[1]] + '</b></button>';
      }).join('') + '</span></div>' +
      (topN ? '<div class="tl-names">' + topRows.slice(0, 15).map(function (r) {
        return '<a href="#/f/' + esc(r[0]) + '">' + esc(r[1]) + '</a> <span class="muted">(' + esc(r[IX.city]) + ', ' + (r[IX.sff] ? esc(r[IX.sff]) + ', ' : '') + 'score ' + fmt(r[IX.risk], 0) + ')</span>';
      }).join(' · ') + (topN > 15 ? ' · and ' + (topN - 15) + ' more' : '') + '</div>' : '') +
      '<div class="src" style="margin-top:8px"><span class="noprint">Select a tier to filter the facility list below. </span>Tiers come from each facility\'s regulatory screening score. Any SFF or SFF candidate is always ' + esc(TL[TL.length - 1][2]) + '. <a href="#/risk">How it works</a></div></div>';

    /* Overview */
    h += '<div class="card strip">' +
      '<div class="stat"><div class="k">Facilities</div><div class="v">' + fmt(s.facilities, 0) + '</div></div>' +
      '<div class="stat"><div class="k">Certified beds</div><div class="v">' + fmt(s.beds, 0) + '</div></div>' +
      '<div class="stat"><div class="k">Average residents per day</div><div class="v">' + fmt(s.residents, 0) + '</div></div>' +
      '<div class="stat"><div class="k">Occupancy (Certified Beds)</div><div class="v">' + (s.occupancy == null ? NA : fmt(s.occupancy * 100, 1) + '%') + '</div>' +
      (s.occupancy == null ? '' : '<div class="meter" role="img" aria-label="Occupancy ' + fmt(s.occupancy * 100, 1) + ' percent"><i style="width:' + Math.min(100, s.occupancy * 100).toFixed(1) + '%"></i></div>') +
      '<div class="s">Residents ÷ beds at ' + s.occupancyFacilities + ' facilities reporting both</div></div></div>';

    /* Star ratings */
    var D = s.distribution;
    var legend = '<span class="legend">' + [1, 2, 3, 4, 5].map(function (k) { return '<span><i class="s' + k + '"></i>' + k + ' star' + (k > 1 ? 's' : '') + '</span>'; }).join('') + '<span><i class="sna"></i>Not rated</span></span>';
    function seg(key, label) {
      var d = D[key], total = s.facilities;
      var parts = [1, 2, 3, 4, 5, 'unrated'].map(function (k) {
        var n = d[k];
        if (!n) return '';
        var share = n / total, name = k === 'unrated' ? 'Not rated' : k + (k === 1 ? ' star' : ' stars');
        return '<span class="' + (k === 'unrated' ? 'sna' : 's' + k) + (share < 0.07 ? ' tight' : '') + '" style="flex:' + n + ' 1 0" tabindex="0" data-tip="' + esc(label + ', ' + name + ': ' + n + ' of ' + total + ' facilities (' + fmt(share * 100, 1) + '%)') + '">' + (share < 0.07 ? '' : n) + '</span>';
      }).join('');
      return '<div class="seg" role="img" aria-label="' + esc(label + ' distribution: ' + [1, 2, 3, 4, 5].map(function (k) { return d[k] + ' at ' + k + ' star' + (k > 1 ? 's' : ''); }).join(', ') + ', ' + d.unrated + ' not rated') + '">' + parts + '</div>';
    }
    function rcard(label, key, natKey, chainVal) {
      var m = s.ratings[key];
      return '<div class="card rcard"><div class="top2"><div><div class="stat"><div class="k">' + label + '</div></div><div class="v">' + avg(m, 2) + (m.avg == null ? '' : '<span class="stars">★</span>') + '</div></div>' +
        '<div class="cmp">US average <b>' + fmt(US.ratings[natKey], 1) + '</b>' + (o.chain ? '<br>CMS chain average <b>' + fmt(chainVal, 1) + '</b>' : '') + '<br><span class="muted">' + m.n + ' of ' + s.facilities + ' rated</span></div></div>' + seg(key, label) + '</div>';
    }
    h += '<div class="sect"><span>Star ratings <span class="muted" style="font-weight:400">· simple average of rated facilities</span></span>' + legend + '</div><div class="rgrid">' +
      rcard('Overall rating', 'overall', 'Overall Rating', o.chain && o.chain.overall) + rcard('Health inspection rating', 'health', 'Health Inspection Rating', o.chain && o.chain.health) +
      rcard('Staffing rating', 'staffing', 'Staffing Rating', o.chain && o.chain.staffing) + rcard('Quality measure rating', 'qm', 'QM Rating', o.chain && o.chain.qm) + '</div>' +
      '<details style="margin-top:10px"><summary class="small">View rating distribution as a table</summary><div class="card" style="margin-top:10px"><div class="scroll"><table style="max-width:680px"><thead><tr><th>Rating</th><th class="n">Overall</th><th class="n">Health inspection</th><th class="n">Staffing</th><th class="n">Quality measures</th></tr></thead><tbody>' +
      [5, 4, 3, 2, 1, 'unrated'].map(function (k) {
        return '<tr><td>' + (k === 'unrated' ? '<span class="na">Not rated</span>' : stars(k)) + '</td>' + ['overall', 'health', 'staffing', 'qm'].map(function (c) { return '<td class="n">' + D[c][k] + '</td>'; }).join('') + '</tr>';
      }).join('') + '</tbody></table></div></div></details>' +
      (rows.length && rows.length <= 500 ? '<details id="phist" style="margin-top:10px"><summary class="small">View rating history by facility (every CMS release on hand)</summary><div id="phistbody" style="margin-top:10px"></div></details>' :
        rows.length ? '<p class="muted small" style="margin-top:10px">Rating history by facility is in the Excel download, Rating history tab.</p>' : '');

    /* Risk indicators */
    function risk(label, value, sub, share, cls) {
      var zero = value === 0 || value === '$0';
      return '<div class="row ' + (cls || '') + '"><div class="lab">' + label + '</div><div class="val' + (zero ? ' zero' : '') + '">' + value + '</div>' +
        (sub ? '<div class="sub">' + sub + '</div>' : '') +
        (share == null ? '' : '<div class="meter" aria-hidden="true"><i style="width:' + Math.min(100, share * 100).toFixed(1) + '%"></i></div>') + '</div>';
    }
    var n = s.facilities;
    var fac = function (k) { return k + (k === 1 ? ' facility' : ' facilities'); };
    h += '<div class="sect"><span>Risk indicators</span></div><div class="card risk"><div>' +
      risk('Facilities with a 1-star overall rating', s.oneStar, pct(s.oneStar) + ' of facilities', s.oneStar / n) +
      risk('Special Focus Facilities', s.sff, pct(s.sff) + ' of facilities', s.sff / n) +
      risk('SFF candidates', s.sffCandidates, pct(s.sffCandidates) + ' of facilities', s.sffCandidates / n) +
      risk('Facilities with the abuse icon', s.abuse, pct(s.abuse) + ' of facilities', s.abuse / n) +
      risk('Changed ownership in the last 12 months', s.chow, pct(s.chow) + ' of facilities', s.chow / n) +
      '</div><div>' +
      (function () {
        var RL = S.lookups.risk, top = RL.tiers[RL.tiers.length - 1], hi = Rollup.countTopTier(rows, top[0]);
        return risk('Average regulatory screening score', s.risk.avg == null ? NA : fmt(s.risk.avg, 0),
          hi + (hi === 1 ? ' facility is ' : ' facilities are ') + esc(top[2]) + ' (score of ' + top[0] + ' or higher, or SFF or SFF candidate) · not a CMS figure · <a href="#/risk">How it works</a>', hi / n);
      })() +
      risk('Immediate jeopardy citations', s.jeopardy, 'Scope and severity J to L, last 3 inspection cycles · at ' + fac(s.facilitiesWithJeopardy) + ' (' + pct(s.facilitiesWithJeopardy) + ')', s.facilitiesWithJeopardy / n) +
      risk('Actual harm citations', s.harm, 'Scope and severity G to I, last 3 inspection cycles') +
      risk('Repeat citations', s.repeats, 'Health tags cited in more than one of the last three inspection cycles') +
      risk('Fines, last 3 years', money(s.fineTotal), s.fines + (s.fines === 1 ? ' fine' : ' fines')) +
      risk('Payment denials, last 3 years', s.denials, 'Denials of payment for new admissions') +
      '</div></div>';

    /* Staffing */
    function stile(label, m, dec, unit, usKey) {
      return '<div class="tile"><div class="k">' + label + '</div><div class="v">' + (m.avg == null ? NA : fmt(m.avg, dec) + unit) + '</div><div class="s">US average ' + fmt(US.staffing[usKey], dec) + unit + ' · ' + m.n + ' of ' + n + ' reporting</div></div>';
    }
    h += '<div class="sect"><span>Staffing <span class="muted" style="font-weight:400">· simple average of reporting facilities</span></span></div><div class="tiles stiles" style="grid-template-columns:repeat(auto-fit,minmax(240px,1fr))">' +
      stile('Total nurse hours per resident day', s.hprd, 2, '', 'Total nurse hours per resident day') +
      stile('RN hours per resident day', s.rnHprd, 2, '', 'RN hours per resident day') +
      stile('Total nursing staff turnover', s.turnover, 1, '%', 'Total nursing staff turnover (%)') + '</div>';

    h += '<div class="sect"><span>Facilities <span class="muted noprint" style="font-weight:400">· select a column heading to sort</span></span></div><div class="card" style="padding:6px 8px"><div class="controls ptools noprint" id="ptools"></div><div class="scroll ptable" id="ptable"></div></div>' +
      '<div class="sect noprint"><span>Map</span></div><div class="card noprint"><div class="controls" style="margin:0"><button id="mapbtn">Show map</button>' +
      '<span id="maplegend" class="legend" hidden>' + S.lookups.risk.tiers.map(function (t, i) { return '<span><i class="sw tsw t' + i + '"></i>' + esc(t[2]) + '</span>'; }).join('') + '</span></div>' +
      '<div id="pmap" class="pmap"></div><p class="src">Locations are the coordinates CMS publishes. Dots are colored by screening tier. Select one for details. Map imagery comes from OpenStreetMap.</p></div>' +
      '<p class="src printonly">The printed table shows the main columns. Average residents, staffing hours, turnover, weighted survey score, repeat tags, and fine and denial counts are on screen and in the Excel download.</p>' +
      '<div class="sect"><span>Trend <span class="muted" style="font-weight:400">· the facilities in this portfolio today, since ' + monthLabel((S.lookups.history_first || '2023-10-01')) + '</span></span></div><div class="card" id="pdetail"></div>' +
      (o.savedId || o.shared ? notesCard('p:' + pslug(o.title)) : '') +
      (o.owner ? '<div class="sect"><span>Role at each facility <span class="muted" style="font-weight:400">· as CMS reports it</span></span></div><div class="card" style="padding:6px 8px"><div class="scroll tall"><table class="cards"><thead><tr><th>Facility</th><th>State</th><th>Role at this facility</th><th class="n">Ownership</th><th>Associated since</th></tr></thead><tbody>' +
        rows.map(function (r) {
          var roles = o.owner.roles[r[0]] || [];
          return '<tr><td>' + nameCell(r) + '</td><td>' + esc(r[IX.state]) + '</td><td class="small">' + roles.map(function (x) { return esc(x[0]); }).join('<br>') + '</td><td class="n small">' + roles.map(function (x) { return esc(x[1]) || '&nbsp;'; }).join('<br>') +
            '</td><td>' + (o.owner.since[r[0]] ? fdate(o.owner.since[r[0]]) : '<span class="na">Not reported</span>') + '</td></tr>';
        }).join('') + '</tbody></table></div></div>' +
        '<div class="sect"><span>Track record <span class="muted" style="font-weight:400">· ratings when this name became associated, and now</span></span></div><div class="card" id="otrack"></div>' +
        '<p class="src">A name can appear for ownership, management, or governance roles; the role column shows which. Names are matched exactly as published, so check the Owner lookup for other spellings. Source: CMS Ownership, processing date ' + fdate(S.manifest.processing_date) + '.</p>' : '') +
      '<p class="src">Portfolio figures are derived from published facility values. Averages are simple averages of facilities with a published value, the method CMS uses for chain averages; the pipeline confirms that method against every CMS chain at each refresh. Source: CMS Provider Information and Health Deficiencies, processing date ' + fdate(S.manifest.processing_date) + '.</p>';
    app.innerHTML = h;

    function cell(r, c) {
      var v = pval(r, c[1]), t = c[2];
      if (t === 'f') return '<td>' + (r[IX.sff] ? '<span class="chip ' + (r[IX.sff] === 'SFF' ? 'bad' : 'warn') + '">' + esc(r[IX.sff]) + '</span> ' : '') + (r[IX.abuse] ? '<span class="chip bad">Abuse</span> ' : '') + (r[IX.chow] ? '<span class="chip warn">CHOW</span>' : '') + '</td>';
      if (c[1] === IX.name) return '<td>' + nameCell(r) + '</td>';
      if (t === 's') return '<td>' + esc(v) + '</td>';
      if (t === '*') return '<td class="n">' + (v == null ? '<span class="na" title="Not rated">NR</span>' : '<i class="sw s' + v + '" aria-hidden="true"></i>' + v) + '</td>';
      if (t === 'p') return '<td class="n">' + (v == null ? NA : fmt(v * 100, 1) + '%') + '</td>';
      if (t === '$') return '<td class="n">' + money(v) + '</td>';
      if (c[1] === IX.risk) {
        var ti = Rollup.tierOf(r, S.lookups.risk.tiers);
        return '<td class="n" title="' + (ti == null ? '' : esc(S.lookups.risk.tiers[ti][2])) + '">' + (ti == null ? '' : '<i class="sw tsw t' + ti + '" aria-hidden="true"></i>') + fmt(v, 0) + '</td>';
      }
      return '<td class="n">' + fmt(v, t) + '</td>';
    }
    var tierFilter = null, picked = {};
    function drawTable() {
      var TT = S.lookups.risk.tiers;
      var view = tierFilter == null ? rows : rows.filter(function (r) { return Rollup.tierOf(r, TT) === tierFilter; });
      var sorted = view.slice().sort(function (a, b) {
        var x = pval(a, sort.key), y = pval(b, sort.key);
        if (x == null && y == null) return 0;
        if (x == null) return 1;
        if (y == null) return -1;
        return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
      });
      var nPicked = Object.keys(picked).length;
      document.getElementById('ptools').innerHTML =
        (tierFilter == null ? '<span class="muted small">' + rows.length + (rows.length === 1 ? ' facility' : ' facilities') + '</span>' :
          '<span class="small">Showing ' + view.length + ' of ' + rows.length + ': <b>' + esc(TT[tierFilter][2]) + '</b></span> <button id="tclear">Show all</button>') +
        '<span style="flex:1"></span>' +
        '<button id="pcompare"' + (nPicked >= 2 ? '' : ' disabled') + '>Compare selected' + (nPicked ? ' (' + nPicked + ')' : '') + '</button>' +
        '<button id="pcols">' + (S.allCols ? 'Fewer columns' : 'All columns') + '</button>';
      var tableEl = document.getElementById('ptable');
      tableEl.className = 'scroll ptable' + (S.allCols ? ' allcols' : '');
      tableEl.innerHTML = '<table class="cards"><thead><tr><th class="pick noprint"><span class="vh">Select to compare</span></th>' + PCOLS.map(function (c, i) {
        return '<th' + (c[3] ? ' data-np' : '') + ' class="' + (typeof c[2] === 'number' || '*p$'.indexOf(c[2]) !== -1 ? 'n' : '') + (sort.key === c[1] ? ' sorted' : '') + '"' + (c[1] === 'flags' ? '' : ' data-i="' + i + '"') + (sort.key === c[1] ? ' aria-sort="' + (sort.dir > 0 ? 'ascending' : 'descending') + '"' : '') + '>' + (c[4] ? term(c[0], c[4]) : c[0]) + (sort.key === c[1] ? (sort.dir > 0 ? ' ↑' : ' ↓') : '') + '</th>';
      }).join('') + (o.savedId ? '<th></th>' : '') + '</tr></thead><tbody>' + sorted.map(function (r) {
        return '<tr><td class="pick noprint"><input type="checkbox" data-pick="' + esc(r[0]) + '"' + (picked[r[0]] ? ' checked' : '') + ' aria-label="Select ' + esc(r[IX.name]) + ' to compare"></td>' +
          PCOLS.map(function (c) { var td = cell(r, c); return c[3] ? td.replace('<td', '<td data-np') : td; }).join('') + (o.savedId ? '<td><button data-rm="' + esc(r[0]) + '">Remove</button></td>' : '') + '</tr>';
      }).join('') + '</tbody></table>' + (view.length ? '' : '<p class="muted" style="padding:10px">No facilities in this tier.</p>');
      labelCells(tableEl);
      Array.prototype.forEach.call(document.querySelectorAll('#ptable th[data-i]'), function (th) {
        th.addEventListener('click', function (e) {
          if (e.target.closest('.term') && e.detail === 0) return;
          var key = PCOLS[+th.dataset.i][1];
          sort = sort.key === key ? { key: key, dir: -sort.dir } : { key: key, dir: 1 };
          drawTable();
        });
      });
      Array.prototype.forEach.call(document.querySelectorAll('#ptable [data-rm]'), function (b) {
        b.addEventListener('click', function () {
          var l = loadPortfolios();
          l.forEach(function (p) { if (p.id === o.savedId) p.ccns = p.ccns.filter(function (c) { return c !== b.dataset.rm; }); });
          savePortfolios(l);
          drawPortfolio({ title: o.title, ccns: o.ccns.filter(function (c) { return c !== b.dataset.rm; }), savedId: o.savedId, keepScroll: true });
        });
      });
      Array.prototype.forEach.call(document.querySelectorAll('#ptable [data-pick]'), function (cb) {
        cb.addEventListener('change', function () {
          if (cb.checked) {
            if (Object.keys(picked).length >= 4) { cb.checked = false; alert('Compare up to four facilities at a time.'); return; }
            picked[cb.dataset.pick] = 1;
          } else delete picked[cb.dataset.pick];
          var n = Object.keys(picked).length, btn = document.getElementById('pcompare');
          btn.disabled = n < 2;
          btn.textContent = 'Compare selected' + (n ? ' (' + n + ')' : '');
        });
      });
      document.getElementById('pcols').addEventListener('click', function () { S.allCols = !S.allCols; drawTable(); });
      document.getElementById('pcompare').addEventListener('click', function () { location.hash = '#/compare/' + Object.keys(picked).join(','); });
      var tcl = document.getElementById('tclear');
      if (tcl) tcl.addEventListener('click', function () { setTier(null); });
    }
    function setTier(i) {
      tierFilter = tierFilter === i ? null : i;
      Array.prototype.forEach.call(document.querySelectorAll('.tl-chips [data-tier]'), function (b) { b.setAttribute('aria-pressed', String(+b.dataset.tier === tierFilter)); });
      drawTable();
      if (tierFilter != null) document.getElementById('ptools').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
    Array.prototype.forEach.call(document.querySelectorAll('.tl-chips [data-tier]'), function (b) {
      b.addEventListener('click', function () { setTier(+b.dataset.tier); });
    });
    drawTable();
    wireMap();
    wirePortfolioDetail(rows, o.title);
    wireNotes();
    wire();
    wireAdd();
    if (!o.keepScroll) window.scrollTo(0, 0);

    /* Map of the portfolio. The map library and tiles load only when asked for. */
    function wireMap() {
      var btn = document.getElementById('mapbtn');
      if (!btn) return;
      var open = function () {
        var box = document.getElementById('pmap');
        btn.disabled = true; btn.textContent = 'Loading map…';
        showMap(box, rows).then(function (n) {
          btn.remove();
          if (n) document.getElementById('maplegend').hidden = false;
        }).catch(function () { btn.disabled = false; btn.textContent = 'Show map'; box.innerHTML = '<p class="muted">The map could not be loaded.</p>'; box.style.display = 'block'; });
      };
      btn.addEventListener('click', open);
      if (rows.length <= 2000) open();
    }

    function wireAdd() {
      if (!o.savedId) return;
      var aq = document.getElementById('addq'), box = document.getElementById('addhits');
      function refresh() { drawPortfolio({ title: o.title, ccns: (loadPortfolios().filter(function (p) { return p.id === o.savedId; })[0] || { ccns: [] }).ccns, savedId: o.savedId, keepScroll: true }); }
      function hits() {
        S.addq = aq.value;
        if (!aq.value.trim()) { box.innerHTML = ''; return; }
        var m = matchRows(aq.value, '');
        box.innerHTML = '<p class="muted small">' + m.length.toLocaleString() + ' matching facilities' + (m.length > 10 ? ', showing the first 10. Add more words to narrow the list' : '') + '.</p>' +
          (m.length ? '<table><tbody>' + m.slice(0, 10).map(function (r) {
            var inP = o.ccns.indexOf(r[0]) !== -1;
            return '<tr><td>' + esc(r[1]) + '<div class="muted small">' + esc(r[0]) + ' · ' + esc(r[2]) + ', ' + esc(r[3]) + (r[6] ? ' · ' + esc(r[6]) : '') + '</div></td><td class="n"><button data-add="' + esc(r[0]) + '"' + (inP ? ' disabled' : '') + '>' + (inP ? 'In portfolio' : '+ Add') + '</button></td></tr>';
          }).join('') + '</tbody></table>' : '');
        Array.prototype.forEach.call(box.querySelectorAll('[data-add]'), function (b) {
          b.addEventListener('click', function () { if (addCcns(o.savedId, [b.dataset.add])) refresh(); });
        });
      }
      aq.addEventListener('input', hits);
      if (o.keepScroll && S.addq) { aq.value = S.addq; hits(); aq.focus(); }
      else S.addq = '';
      document.getElementById('addpaste').addEventListener('click', function () {
        var ccns = Rollup.parseCcns(document.getElementById('addccns').value), msg = document.getElementById('addpmsg');
        if (!ccns.length) { msg.textContent = 'No valid CCNs found.'; return; }
        if (addCcns(o.savedId, ccns)) { S.addq = ''; refresh(); } else msg.textContent = 'Could not save.';
      });
      document.getElementById('prename').addEventListener('click', function () {
        var name = prompt('New name for this portfolio', o.title);
        if (!name || !name.trim()) return;
        var l = loadPortfolios();
        l.forEach(function (p) { if (p.id === o.savedId) p.name = name.trim(); });
        if (savePortfolios(l)) renderSaved(o.savedId);
      });
    }

    function wire() {
      var ps = document.getElementById('psave');
      if (ps) ps.addEventListener('click', function () {
        var name = prompt('Portfolio name', o.title === 'Portfolio' ? '' : o.title);
        if (!name || !name.trim()) return;
        var l = loadPortfolios(), p = { id: newId(), name: name.trim(), ccns: o.ccns.slice() };
        l.push(p);
        if (savePortfolios(l)) location.hash = '#/portfolio/' + p.id; else ps.textContent = 'Could not save';
      });
      var psh = document.getElementById('pshare'), ped = document.getElementById('pedit'), psd = document.getElementById('psdel');
      if (psh) psh.addEventListener('click', function () { sendForEveryone('save', o.title, o.ccns); renderSaved(o.savedId); });
      if (ped) ped.addEventListener('click', function () {
        // Editing works on a copy held on this device until it is saved for everyone
        var mine = loadPortfolios().filter(function (x) { return pslug(x.name) === pslug(o.title); })[0] || createPortfolio(o.title, o.ccns.slice());
        if (mine) location.hash = '#/portfolio/' + mine.id; else ped.textContent = 'Could not start editing';
      });
      if (psd) psd.addEventListener('click', function () {
        if (!confirm('Delete "' + o.title + '" for everyone?')) return;
        sendForEveryone('delete', o.title, []);
        location.hash = '#/portfolios';
      });

      document.getElementById('pxlsx').addEventListener('click', function () {
        var sheets = portfolioSheets(o.title, rows, s, missing), btn = this, label = btn.textContent;
        if (o.owner) {
          var out = [];
          rows.forEach(function (r) { (o.owner.roles[r[0]] || []).forEach(function (x) { out.push([r[0], r[IX.name], r[IX.city], r[IX.state], x[0], x[1], o.owner.since[r[0]] || '']); }); });
          sheets.push({ name: 'Roles', title: o.title + ': role at each facility, as CMS reports it',
            columns: [{ header: 'CCN', width: 9 }, { header: 'Facility', width: 44 }, { header: 'City', width: 18 }, { header: 'State', width: 7 }, { header: 'Role at this facility', width: 46 }, { header: 'Ownership', width: 12 }, { header: 'Associated since (earliest role)', width: 22 }],
            rows: out });
        }
        // The rating history tab needs the release history, which is loaded only when asked for
        btn.disabled = true; btn.textContent = 'Preparing…';
        getTimeline().then(function (got) { if (rows.length) sheets.splice(2, 0, ratingHistorySheet(o.title, rows, got[0])); }).catch(function () { /* export without the tab */ })
          .then(function () { btn.disabled = false; btn.textContent = label; return exportXlsx(fileSafe(o.title) + (o.owner ? '_owner_' : '_portfolio_') + S.manifest.processing_date + '.xlsx', sheets, btn); });
      });
      var ph = document.getElementById('phist');
      if (ph) ph.addEventListener('toggle', function () {
        var box = document.getElementById('phistbody');
        if (!ph.open || box.dataset.done) return;
        box.dataset.done = '1';
        box.innerHTML = '<p class="muted small">Loading release history…</p>';
        getTimeline().then(function (got) {
          var H = Monthly.ratingHistory(got[0], rows.map(function (r) { return r[0]; })), n = H.dates.length, key = 'overall';
          function cell(v, prev) { return '<td class="n' + (v != null && prev != null && v !== prev ? (v > prev ? ' up' : ' dn') : '') + '">' + (v == null ? '' : v) + '</td>'; }
          function draw() {
            var by = rows.slice().sort(function (a, b) { return String(a[IX.name]).localeCompare(String(b[IX.name])); });
            box.innerHTML = '<div class="mcseg" role="group" aria-label="Rating shown">' + Monthly.RATING.map(function (k) { return '<button data-rh="' + k + '"' + (k === key ? ' class="on" aria-pressed="true"' : ' aria-pressed="false"') + '>' + RH_LABEL[k] + '</button>'; }).join('') + '</div>' +
              '<div class="card" style="margin-top:10px"><div class="scroll tall"><table class="rhist"><thead><tr><th>Facility</th>' + H.dates.map(function (d) { return '<th class="n" title="CMS processing date ' + fdate(d).replace(/<[^>]+>/g, '') + '">' + monthLabel(d).replace(' 20', ' ’') + '</th>'; }).join('') + '</tr></thead><tbody>' +
              by.map(function (r) {
                var f = H.facilities[r[0]], v = f ? f[key] : [];
                return '<tr><td><a href="#/f/' + esc(r[0]) + '">' + esc(r[IX.name]) + '</a><div class="muted small">' + esc(r[0]) + ' · ' + esc(r[IX.city]) + ', ' + esc(r[IX.state]) + '</div></td>' + H.dates.map(function (d, i) { return cell(v[i], i ? v[i - 1] : null); }).join('') + '</tr>';
              }).join('') +
              '<tr class="rhavg"><td>Portfolio average<div class="muted small">simple average of rated facilities</div></td>' + H.average[key].map(function (v) { return '<td class="n">' + (v == null ? '' : fmt(v, 2)) + '</td>'; }).join('') + '</tr>' +
              '<tr class="rhavg"><td>Facilities rated</td>' + H.rated[key].map(function (v) { return '<td class="n">' + v + '</td>'; }).join('') + '</tr>' +
              '</tbody></table></div></div>' +
              '<p class="src">' + RH_LABEL[key] + ' star rating as CMS published it in each release, ' + monthLabel(H.dates[0]) + ' to ' + monthLabel(H.dates[n - 1]) + ' (' + n + ' releases; a month with no column had no CMS release on hand). Blank: not rated, not published by CMS, or the facility was not in that release. Green marks an upgrade from the prior release and red a downgrade. The average uses the facilities in this list today for every release. The same history is in the Excel download, Rating history tab.</p>';
            Array.prototype.forEach.call(box.querySelectorAll('[data-rh]'), function (b) { b.addEventListener('click', function () { key = b.dataset.rh; draw(); }); });
          }
          draw();
        }).catch(function () { box.dataset.done = ''; box.innerHTML = '<p class="muted small">The release history could not be loaded. Close and reopen this section to try again.</p>'; });
      });
      if (o.owner) { ownerTrack(rows, o.owner.since); labelCells(app); }
      setPrintFooter('Bravo Capital · SNF Analytics · ' + o.title + ' · ' + s.facilities + ' facilities · CMS data as of ' + fdate(S.manifest.processing_date));
    }
  }

  /* ---------- Shared: Excel export ---------- */
  var scripts = {};
  function loadScript(src) {
    if (!scripts[src]) {
      scripts[src] = new Promise(function (resolve, reject) {
        var el = document.createElement('script');
        el.src = src; el.onload = resolve; el.onerror = function () { delete scripts[src]; reject(new Error('Could not load ' + src)); };
        document.head.appendChild(el);
      });
    }
    return scripts[src];
  }
  function saveBlob(blob, name) {
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(a.href); }, 5000);
  }
  function fileSafe(s) { return String(s || 'report').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 60); }

  /* sheets: [{ name, title, note, columns: [{ header, width, fmt, wrap }], rows: [[...]], totals: bool }]
     Values are written as real numbers so they can be summed and sorted in Excel.
     A blank cell means CMS did not publish a value. */
  function exportXlsx(filename, sheets, btn) {
    var label = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Preparing…'; }
    return Promise.all([loadScript('vendor/exceljs.min.js'), fetch('vendor/bravo-logo.png').then(function (r) { return r.ok ? r.arrayBuffer() : null; }).catch(function () { return null; })]).then(function (got) {
      var wb = new ExcelJS.Workbook();
      wb.creator = 'Bravo Capital';
      wb.company = 'Bravo Capital';
      var logo = got[1] ? wb.addImage({ buffer: got[1], extension: 'png' }) : null;
      wb.created = new Date();
      var INK = 'FF141A26', MUTED = 'FF5B6578', HEAD = 'FFE8F1FC', LINE = 'FFD0D5DD';
      sheets.forEach(function (sh) {
        var ws = wb.addWorksheet(sh.name.slice(0, 31), { views: [{ state: 'frozen', ySplit: 5, xSplit: sh.freezeCols || 0, showGridLines: false }] });
        ws.getRow(1).height = 36;
        if (logo != null) ws.addImage(logo, { tl: { col: 0, row: 0.12 }, ext: { width: 99, height: 30 }, editAs: 'oneCell' });
        else { ws.getCell('A1').value = 'Bravo Capital'; ws.getCell('A1').font = { name: 'Calibri', size: 12, bold: true, color: { argb: INK } }; }
        ws.getCell('A2').value = sh.title;
        ws.getCell('A2').font = { name: 'Calibri', size: 14, bold: true, color: { argb: INK } };
        ws.getCell('A3').value = (sh.note ? sh.note + ' ' : '') + 'Source: CMS Provider Data Catalog, processing date ' + S.manifest.processing_date + '. Blank cells were not published by CMS.';
        ws.getCell('A3').font = { name: 'Calibri', size: 9, italic: true, color: { argb: MUTED } };
        var hr = ws.getRow(5);
        sh.columns.forEach(function (c, i) {
          var cell = hr.getCell(i + 1);
          cell.value = c.header;
          cell.font = { name: 'Calibri', size: 10, bold: true, color: { argb: INK } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: HEAD } };
          cell.border = { bottom: { style: 'thin', color: { argb: 'FF256ABF' } } };
          cell.alignment = { vertical: 'middle', wrapText: true, horizontal: c.fmt ? 'right' : 'left' };
          ws.getColumn(i + 1).width = c.width || 14;
        });
        hr.height = 30;
        sh.rows.forEach(function (r, ri) {
          var row = ws.getRow(6 + ri), rs = sh.rowStyle ? sh.rowStyle(r) || {} : {};
          r.forEach(function (v, i) {
            var c = sh.columns[i] || {}, cell = row.getCell(i + 1);
            cell.value = v == null ? null : v;
            cell.font = { name: 'Calibri', size: 10, color: { argb: INK }, bold: !!(sh.boldFirst && i === 0) || !!rs.bold };
            if (c.fmt && typeof v === 'number') cell.numFmt = rs.fmt || c.fmt;
            cell.alignment = { vertical: 'top', wrapText: !!c.wrap, horizontal: c.fmt && typeof v === 'number' ? 'right' : 'left' };
            cell.border = { bottom: { style: 'hair', color: { argb: LINE } } };
          });
        });
        if (sh.rows.length && !sh.noFilter) ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5 + sh.rows.length, column: sh.columns.length } };
        ws.pageSetup = { orientation: sh.columns.length > 6 ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 } };
        ws.pageSetup.printTitlesRow = '5:5';
        ws.headerFooter = { oddFooter: '&L&8Bravo Capital · SNF Analytics · CMS data as of ' + fdate(S.manifest.processing_date) + '&R&8Page &P of &N' };
      });
      return wb.xlsx.writeBuffer();
    }).then(function (buf) {
      saveBlob(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
    }).catch(function (e) { alert('The Excel file could not be created: ' + e.message); })
      .then(function () { if (btn) { btn.disabled = false; btn.textContent = label; } });
  }
  window.__exportXlsx = exportXlsx; // exposed for automated tests only

  /* ---------- Excel workbooks ---------- */
  function facilitySheets(f) {
    var L = S.lookups, bs = L.benchmarks[f.state] || { staffing: {}, qm: {}, ratings: {} }, bn = L.benchmarks.NATION, R = f.ratings, sv = f.survey, P = f.penalties;
    var who = f.name + ' (CCN ' + f.ccn + ')';
    var fnv = function (r) { return r[0] == null ? (r[1] ? 'Not rated: ' + fnText(r[1]) : 'Not rated') : r[0]; };
    var yn = function (v) { return v == null ? '' : v ? 'Yes' : 'No'; };
    var D = f.deficiencies;
    var summary = [
      ['Facility', f.name], ['CCN', f.ccn], ['Address', f.address + ', ' + f.city + ', ' + f.state + ' ' + f.zip], ['County', f.county || ''],
      ['Legal name', f.legal_name || ''], ['Ownership type', f.ownership_type || ''], ['Participation', f.provider_type || ''],
      ['Chain', f.chain ? f.chain.name : 'None reported'], ['Certified since', f.certified || ''],
      ['Certified beds', f.beds], ['Average residents per day', f.residents], ['Occupancy (derived: residents / beds)', f.occupancy == null ? null : Math.round(f.occupancy * 10000) / 10000],
      ['Overall rating', fnv(R.overall)], ['Health inspection rating', fnv(R.health)], ['Staffing rating', fnv(R.staffing)], ['Quality measure rating', fnv(R.qm)],
      ['Long-stay QM rating', fnv(R.qm_long)], ['Short-stay QM rating', fnv(R.qm_short)],
      ['Special focus status', f.sff || 'None'], ['Abuse icon', yn(f.abuse)], ['Changed ownership in last 12 months', yn(f.chow_12m)],
      ['Most recent health inspection more than 2 years ago', yn(f.insp_over_2y)], ['Sprinklers in all required areas', f.sprinklers || ''],
      ['Immediate jeopardy citations, last 3 cycles', D.filter(function (d) { return d[1] === 'H' && 'JKL'.indexOf(d[3]) !== -1; }).length],
      ['Actual harm citations, last 3 cycles', D.filter(function (d) { return d[1] === 'H' && 'GHI'.indexOf(d[3]) !== -1; }).length],
      ['Repeat citation tags', (f.repeat || []).join(', ')],
      ['Fines, last 3 years', P.fines], ['Fine dollars, last 3 years', P.fine_total], ['Payment denials, last 3 years', P.denials],
      ['Total weighted health survey score', sv.weighted],
      ['Regulatory screening score (not a CMS figure)', f.risk.score], ['Screening score risk tier', f.risk.tier], ['Screening score national percentile', f.risk.pct_us], ['Screening score state percentile', f.risk.pct_state]
    ];
    if (f.pbj) summary.push(['Contract staff share of nurse hours (derived, ' + L.pbj.quarter + ')', Math.round(f.pbj.contract_share * 10000) / 10000], ['Days with no RN hours reported (' + L.pbj.quarter + ')', f.pbj.zero_rn_days]);
    (f.vbp_years || []).forEach(function (y) { if (y[0] !== L.vbp_fy) summary.push(['FY ' + y[0] + ' VBP incentive payment multiplier', y[1]]); });
    if (f.vbp) summary.push(['FY ' + L.vbp_fy + ' VBP incentive payment multiplier', f.vbp.multiplier], ['FY ' + L.vbp_fy + ' VBP performance score', f.vbp.score], ['FY ' + L.vbp_fy + ' VBP national ranking', f.vbp.ranking]);
    var sheets = [{ name: 'Summary', title: who, noFilter: true, boldFirst: true, columns: [{ header: 'Item', width: 52 }, { header: 'Value', width: 46, wrap: true }], rows: summary }];
    sheets.push({ name: 'Screening score', title: who + ': regulatory screening score ' + f.risk.score + ' of 100 (' + f.risk.tier + ')', note: 'A Bravo screening aid for regulatory risk, not a CMS figure.', noFilter: true,
      columns: [{ header: 'Component', width: 34 }, { header: 'How points are assigned', width: 80, wrap: true }, { header: 'Maximum', width: 10, fmt: '0' }, { header: 'Points', width: 9, fmt: '0' }],
      rows: L.risk.components.map(function (c) { return [c[1], c[2], c[3], f.risk.parts[c[0]]]; }).concat([['Total', '', 100, f.risk.score]]) });
    if (f.history) sheets.push({ name: 'Rating history', title: who + ': published star ratings by CMS release',
      columns: [{ header: 'CMS release', width: 13 }, { header: 'Overall', width: 10, fmt: '0' }, { header: 'Health inspection', width: 12, fmt: '0' }, { header: 'Staffing', width: 10, fmt: '0' }, { header: 'Quality measures', width: 12, fmt: '0' }],
      rows: f.history.dates.map(function (d, i) { return [d, f.history.overall[i], f.history.health[i], f.history.staffing[i], f.history.qm[i]]; }).reverse() });
    sheets.push({ name: 'Inspections', title: who + ': health inspection rating cycles', noFilter: true,
      columns: [{ header: 'Rating cycle', width: 24 }, { header: 'Standard survey date', width: 14 }, { header: 'Health deficiencies', width: 12, fmt: '0' }, { header: 'From complaints', width: 12, fmt: '0' }, { header: 'Deficiency score', width: 12, fmt: '0' }, { header: 'Revisits', width: 10, fmt: '0' }, { header: 'Revisit score', width: 10, fmt: '0' }, { header: 'Total score', width: 10, fmt: '0.000' }],
      rows: [['Cycle 1 (most recent)', sv.c1.date, sv.c1.total, sv.c1.complaint, sv.c1.def_score, sv.c1.revisits, sv.c1.revisit_score, sv.c1.score],
        ['Cycles 2 and 3', sv.c23.date, sv.c23.total, sv.c23.complaint, sv.c23.def_score, sv.c23.revisits, sv.c23.revisit_score, sv.c23.score],
        ['Total weighted health survey score', '', null, null, null, null, null, sv.weighted]] });
    sheets.push({ name: 'Deficiencies', title: who + ': deficiencies cited, three most recent inspection cycles',
      columns: [{ header: 'Survey date', width: 12 }, { header: 'Type', width: 11 }, { header: 'Tag', width: 8 }, { header: 'Scope and severity', width: 9 }, { header: 'Cycle', width: 7 }, { header: 'Deficiency', width: 70, wrap: true }, { header: 'Category', width: 34, wrap: true },
        { header: 'Standard survey', width: 9 }, { header: 'Complaint', width: 9 }, { header: 'Infection control', width: 9 }, { header: 'Repeat tag', width: 8 }, { header: 'Correction status', width: 30, wrap: true }, { header: 'Correction date', width: 12 }],
      rows: D.map(function (d) { var ds = L.descs[d[5]] || ['', '']; return [d[0], d[1] === 'H' ? 'Health' : 'Fire safety', d[2], d[3], d[4], ds[0], ds[1], d[6] ? 'Y' : 'N', d[7] ? 'Y' : 'N', d[8] ? 'Y' : 'N', d[1] === 'H' && (f.repeat || []).indexOf(d[2]) !== -1 ? 'Y' : 'N', d[9], d[10]]; }) });
    sheets.push({ name: 'Staffing', title: who + ': staffing',
      columns: [{ header: 'Measure', width: 48 }, { header: 'Facility', width: 11, fmt: '0.000' }, { header: f.state + ' average', width: 11, fmt: '0.000' }, { header: 'US average', width: 11, fmt: '0.000' }],
      rows: f.staffing.map(function (r) { return [r[0], r[1], bs.staffing[r[0]], bn.staffing[r[0]]]; }) });
    sheets.push({ name: 'Quality measures', title: who + ': quality measures',
      columns: [{ header: 'Measure', width: 76, wrap: true }, { header: 'Stay', width: 11 }, { header: 'Used in Five-Star', width: 9 }, { header: 'Facility', width: 10, fmt: '0.00' }, { header: f.state + ' average', width: 10, fmt: '0.00' }, { header: 'US average', width: 10, fmt: '0.00' }, { header: 'Period', width: 24 }, { header: 'Note', width: 50, wrap: true }],
      rows: f.qm.map(function (q) { var m = L.measures[q[0]] || {}; return [m.desc, m.type, m.five_star ? 'Y' : 'N', q[1], bs.qm[q[0]], bn.qm[q[0]], period(m.period), q[1] == null && q[2] ? fnText(q[2]) : '']; }) });
    sheets.push({ name: 'Penalties', title: who + ': penalties, last three years',
      columns: [{ header: 'Penalty date', width: 13 }, { header: 'Type', width: 16 }, { header: 'Fine amount', width: 13, fmt: '$#,##0' }, { header: 'Denial start', width: 13 }, { header: 'Denial length (days)', width: 12, fmt: '0' }],
      rows: P.rows.map(function (r) { return [r[0], r[1], r[1] === 'Fine' ? r[2] : null, r[3], r[4]]; }) });
    sheets.push({ name: 'Ownership', title: who + ': ownership and management',
      columns: [{ header: 'Name', width: 40 }, { header: 'Role', width: 46 }, { header: 'Type', width: 14 }, { header: 'Ownership', width: 16 }, { header: 'Associated since', width: 14 }],
      rows: f.owners.map(function (o) { return [o[2], o[0], o[1], o[3], (o[4] || '').replace(/^since\s+/i, '')]; }) });
    return sheets;
  }

  var RH_LABEL = { overall: 'Overall', health: 'Health inspection', staffing: 'Staffing', qm: 'Quality measures' };
  function ratingHistorySheet(title, rows, tl) {
    var H = Monthly.ratingHistory(tl, rows.map(function (r) { return r[0]; })), out = [];
    Monthly.RATING.forEach(function (k) {
      rows.forEach(function (r) { var f = H.facilities[r[0]]; out.push([r[0], r[IX.name], r[IX.city], r[IX.state], RH_LABEL[k]].concat(f ? f[k] : H.dates.map(function () { return null; }))); });
      out.push(['', 'Portfolio average', '', '', RH_LABEL[k]].concat(H.average[k]));
      out.push(['', 'Facilities rated', '', '', RH_LABEL[k]].concat(H.rated[k]));
    });
    return { name: 'Rating history', title: title + ': published star ratings by facility and CMS release, ' + monthLabel(H.dates[0]) + ' to ' + monthLabel(H.dates[H.dates.length - 1]),
      note: 'One row per facility and rating; filter the Rating column to view one rating. Columns are CMS releases by processing month; a month with no column had no CMS release on hand. Blank: not rated, not published by CMS, or the facility was not in that release. Portfolio average is the simple average of the facilities rated in that release, using the facilities in this list today for every release.',
      freezeCols: 5, rowStyle: function (r) { return r[1] === 'Portfolio average' && r[0] === '' ? { bold: true, fmt: '0.00' } : r[1] === 'Facilities rated' && r[0] === '' ? { bold: true } : null; },
      columns: [{ header: 'CCN', width: 9 }, { header: 'Facility', width: 40 }, { header: 'City', width: 16 }, { header: 'State', width: 7 }, { header: 'Rating', width: 16 }]
        .concat(H.dates.map(function (d) { return { header: monthLabel(d), width: 6.5, fmt: '0' }; })), rows: out };
  }

  function portfolioSheets(title, rows, s, missing) {
    var US = S.lookups.benchmarks.NATION, r4 = function (v) { return v == null ? null : Math.round(v * 10000) / 10000; };
    var summary = [
      ['Facilities', s.facilities], ['Certified beds', s.beds], ['Average residents per day', Math.round(s.residents * 10) / 10],
      ['Occupancy (derived: residents / beds, ' + s.occupancyFacilities + ' facilities reporting both)', r4(s.occupancy)],
      ['Average overall rating (' + s.ratings.overall.n + ' rated)', r4(s.ratings.overall.avg)], ['US average overall rating', US.ratings['Overall Rating']],
      ['Average health inspection rating (' + s.ratings.health.n + ' rated)', r4(s.ratings.health.avg)], ['US average health inspection rating', US.ratings['Health Inspection Rating']],
      ['Average staffing rating (' + s.ratings.staffing.n + ' rated)', r4(s.ratings.staffing.avg)], ['US average staffing rating', US.ratings['Staffing Rating']],
      ['Average quality measure rating (' + s.ratings.qm.n + ' rated)', r4(s.ratings.qm.avg)], ['US average quality measure rating', US.ratings['QM Rating']],
      ['Facilities with a 1-star overall rating', s.oneStar], ['Special Focus Facilities', s.sff], ['SFF candidates', s.sffCandidates],
      ['Facilities with the abuse icon', s.abuse], ['Changed ownership in the last 12 months', s.chow],
      ['Immediate jeopardy citations, last 3 cycles', s.jeopardy], ['Facilities with immediate jeopardy citations', s.facilitiesWithJeopardy],
      ['Actual harm citations, last 3 cycles', s.harm], ['Repeat citation tags', s.repeats],
      ['Fines, last 3 years', s.fines], ['Fine dollars, last 3 years', s.fineTotal], ['Payment denials, last 3 years', s.denials],
      ['Average total nurse hours per resident day (' + s.hprd.n + ' reporting)', r4(s.hprd.avg)], ['Average RN hours per resident day (' + s.rnHprd.n + ' reporting)', r4(s.rnHprd.avg)],
      ['Average total nursing staff turnover % (' + s.turnover.n + ' reporting)', r4(s.turnover.avg)],
      ['Average regulatory screening score (not a CMS figure)', r4(s.risk.avg)]
    ].concat(S.lookups.risk.tiers.map(function (t, i) { return [i, t]; }).reverse().map(function (x) {
      return ['Facilities in the ' + x[1][2] + ' tier', Rollup.tierCounts(rows, S.lookups.risk.tiers)[x[0]]];
    }));
    if (missing.length) summary.push(['CCNs not in the current CMS release (excluded)', missing.join(', ')]);
    var D = s.distribution;
    return [
      { name: 'Summary', title: title + ': portfolio summary', note: 'Averages are simple averages of facilities with a published value.', noFilter: true, boldFirst: true, columns: [{ header: 'Item', width: 66 }, { header: 'Value', width: 22, wrap: true }], rows: summary },
      { name: 'Rating distribution', title: title + ': facilities at each star level', noFilter: true,
        columns: [{ header: 'Rating', width: 14 }, { header: 'Overall', width: 11, fmt: '0' }, { header: 'Health inspection', width: 11, fmt: '0' }, { header: 'Staffing', width: 11, fmt: '0' }, { header: 'Quality measures', width: 11, fmt: '0' }],
        rows: [5, 4, 3, 2, 1, 'unrated'].map(function (k) { return [k === 'unrated' ? 'Not rated' : k + (k === 1 ? ' star' : ' stars'), D.overall[k], D.health[k], D.staffing[k], D.qm[k]]; }) },
      { name: 'Facilities', title: title + ': facilities',
        columns: [{ header: 'CCN', width: 9 }, { header: 'Facility', width: 42 }, { header: 'City', width: 18 }, { header: 'State', width: 7 }, { header: 'Chain', width: 30 },
          { header: 'Certified beds', width: 9, fmt: '#,##0' }, { header: 'Avg residents per day', width: 10, fmt: '#,##0.0' }, { header: 'Occupancy (Certified Beds)', width: 10, fmt: '0.0%' },
          { header: 'Overall rating', width: 8, fmt: '0' }, { header: 'Health inspection rating', width: 9, fmt: '0' }, { header: 'Staffing rating', width: 8, fmt: '0' }, { header: 'QM rating', width: 8, fmt: '0' },
          { header: 'Total nurse HPRD', width: 9, fmt: '0.00' }, { header: 'RN HPRD', width: 8, fmt: '0.00' }, { header: 'Nursing turnover %', width: 9, fmt: '0.0' },
          { header: 'Cycle 1 health deficiencies', width: 10, fmt: '0' }, { header: 'Weighted health survey score', width: 10, fmt: '0.0' }, { header: 'Actual harm citations', width: 9, fmt: '0' }, { header: 'Immediate jeopardy citations', width: 9, fmt: '0' }, { header: 'Repeat citation tags', width: 9, fmt: '0' },
          { header: 'Fines', width: 7, fmt: '0' }, { header: 'Fine dollars', width: 12, fmt: '$#,##0' }, { header: 'Payment denials', width: 8, fmt: '0' },
          { header: 'Regulatory screening score', width: 10, fmt: '0' }, { header: 'Risk tier', width: 15 }, { header: 'Special focus status', width: 14 }, { header: 'Abuse icon', width: 7 }, { header: 'Changed ownership, 12 months', width: 10 }],
        rows: rows.map(function (r) {
          var occ = r[IX.beds] && r[IX.residents] != null ? r[IX.residents] / r[IX.beds] : null;
          return [r[0], r[IX.name], r[IX.city], r[IX.state], r[IX.chain], r[IX.beds], r[IX.residents], occ, r[IX.overall], r[IX.health], r[IX.staffing], r[IX.qm], r[IX.hprd], r[IX.rnHprd], r[IX.turnover],
            r[IX.c1defs], r[IX.weighted], r[IX.harm], r[IX.jeopardy], r[IX.repeats], r[IX.fines], r[IX.fineTotal], r[IX.denials], r[IX.risk], (function (ti) { return ti == null ? '' : S.lookups.risk.tiers[ti][2]; })(Rollup.tierOf(r, S.lookups.risk.tiers)), r[IX.sff] || '', r[IX.abuse] ? 'Y' : 'N', r[IX.chow] ? 'Y' : 'N'];
        }) }
    ];
  }

  /* ---------- Shared: print header and footer ---------- */
  function printHead(kind, title, sub) {
    return '<div class="printhead"><img class="ph-logo" src="vendor/bravo-logo.png" alt="Bravo Capital"><div class="ph-kind">SNF Analytics · ' + esc(kind) + '</div>' +
      '<div class="ph-meta">CMS data as of ' + fdate(S.manifest.processing_date) + ' · Prepared ' + new Date().toLocaleDateString('en-US') + '</div></div>';
  }
  function setPrintFooter(text, landscape) {
    var el = document.getElementById('printfoot-style') || document.head.appendChild(Object.assign(document.createElement('style'), { id: 'printfoot-style' }));
    var safe = String(text).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/[\r\n]+/g, ' ');
    el.textContent = '@page { ' + (landscape ? 'size: letter landscape; ' : '') + '@bottom-left { content: "' + safe + '"; font: 8pt system-ui, sans-serif; color: #5b6578; } ' +
      '@bottom-right { content: "Page " counter(page) " of " counter(pages); font: 8pt system-ui, sans-serif; color: #5b6578; } }';
  }

  /* ---------- Shared: one facility's figures, used by the compare and summary pages ---------- */
  function staffVal(f, label) {
    for (var i = 0; i < f.staffing.length; i++) if (f.staffing[i][0] === label) return f.staffing[i];
    return null;
  }
  function sevCount(f, letters) { return f.deficiencies.filter(function (d) { return d[1] === 'H' && letters.indexOf(d[3]) !== -1; }).length; }
  function starCell(r) { return r[0] == null ? '<span class="na">' + (r[1] ? 'Not rated' : 'Not rated') + '</span>' : stars(r[0]); }
  function flagChips(f) {
    var c = [];
    if (f.sff === 'SFF') c.push('<span class="chip bad">' + term('Special Focus Facility', 'sff') + '</span>');
    if (f.sff === 'SFF Candidate') c.push('<span class="chip warn">' + term('SFF candidate', 'cand') + '</span>');
    if (f.abuse) c.push('<span class="chip bad">' + term('Abuse icon', 'abuse') + '</span>');
    if (f.chow_12m) c.push('<span class="chip warn">' + term('Changed ownership in last 12 months', 'chow') + '</span>');
    return c.join(' ');
  }
  function sinceLast(ccn, el) {
    if (!el) return;
    getChanges().then(function (ch) {
      if (!ch) { el.hidden = true; return; }
      var mine = ch.items.filter(function (c) { return c[0] === ccn; });
      el.className = 'sincelast' + (mine.length ? ' has' : '');
      el.innerHTML = '<span class="k">Since the ' + fdate(ch.from) + ' release</span> ' + (mine.length ? mine.map(function (c) {
        var dir = changeDirection(c);
        return '<span class="chg">' + (dir ? '<span class="dir ' + dir + '">' + (dir === 'good' ? '▲' : '▼') + '</span> ' : '') + '<b>' + esc(CHANGE_LABEL[c[1]]) + ':</b> ' + esc(describeChange(c)) + '</span>';
      }).join('') : '<span class="muted">No change to star ratings, Special Focus status, abuse icon, immediate jeopardy citations, fines, payment denials, or ownership flag.</span>');
    }).catch(function () { el.hidden = true; });
  }
  var METRICS = [
    ['Profile'],
    ['Location', function (f) { return esc(f.city) + ', ' + esc(f.state); }],
    ['Chain', function (f) { return f.chain ? '<a href="#/chain/' + esc(f.chain.id) + '">' + esc(f.chain.name) + '</a>' : '<span class="muted">None reported</span>'; }],
    ['Ownership type', function (f) { return esc(f.ownership_type || '') || NA; }],
    ['Certified beds', function (f) { return fmt(f.beds, 0); }],
    ['Average residents per day', function (f) { return fmt(f.residents, 1); }],
    [term('Occupancy (Certified Beds)', 'occ'), function (f) { return f.occupancy == null ? NA : fmt(f.occupancy * 100, 1) + '%'; }],
    ['Flags', function (f) { return flagChips(f) || '<span class="muted">None</span>'; }],
    ['Star ratings'],
    ['Overall', function (f) { return starCell(f.ratings.overall); }],
    ['Health inspection', function (f) { return starCell(f.ratings.health); }],
    ['Staffing', function (f) { return starCell(f.ratings.staffing); }],
    [term('Quality measures', 'qm'), function (f) { return starCell(f.ratings.qm); }],
    ['Regulatory screening'],
    [term('Screening score', 'score'), function (f) { return '<b>' + f.risk.score + '</b> <span class="muted">/ 100</span>'; }],
    ['Tier', function (f) { return '<span class="chip tier t' + tierIndexOf(f.risk.tier) + '">' + esc(f.risk.tier) + '</span>'; }],
    ['National rank', function (f) { return f.risk.pct_us >= 100 ? 'Among the worst 1%' : 'Worse than ' + f.risk.pct_us + '%'; }],
    ['Inspections'],
    ['Most recent standard survey', function (f) { return f.survey.c1 && f.survey.c1.date ? fdate(f.survey.c1.date) : NA; }],
    [term('Weighted health survey score', 'weighted'), function (f) { return fmt(f.survey.weighted, 1); }],
    [term('Cycle 1 deficiencies', 'cycle'), function (f) { return f.survey.c1 ? fmt(f.survey.c1.total, 0) : NA; }],
    [term('Immediate jeopardy citations', 'ij'), function (f) { return String(sevCount(f, 'JKL')); }],
    [term('Actual harm citations', 'harm'), function (f) { return String(sevCount(f, 'GHI')); }],
    [term('Repeat citations', 'repeat'), function (f) { return String((f.repeat || []).length); }],
    ['Staffing'],
    [term('Total nurse hours per resident day', 'hprd'), function (f) { var v = staffVal(f, 'Total nurse hours per resident day'); return v ? fmt(v[1], 2) : NA; }],
    ['RN hours per resident day', function (f) { var v = staffVal(f, 'RN hours per resident day'); return v ? fmt(v[1], 2) : NA; }],
    ['Total nursing staff turnover', function (f) { var v = staffVal(f, 'Total nursing staff turnover (%)'); return v && v[1] != null ? fmt(v[1], 1) + '%' : NA; }],
    ['Penalties, last 3 years'],
    ['Fines', function (f) { return fmt(f.penalties.fines, 0); }],
    ['Fine total', function (f) { return money(f.penalties.fine_total); }],
    [term('Payment denials', 'denial'), function (f) { return fmt(f.penalties.denials, 0); }]
  ];

  /* ---------- Shared: loading several facility files, simple statistics, trend chart ---------- */
  var fcache = {};
  function loadFacilities(ccns) {
    return Promise.all(ccns.map(function (c) {
      if (!fcache[c]) fcache[c] = getJSON('data/f/' + encodeURIComponent(c) + '.json').catch(function () { return null; });
      return fcache[c];
    })).then(function (list) { return list.filter(Boolean); });
  }
  function median(vals) {
    var v = vals.filter(function (x) { return x != null; }).sort(function (a, b) { return a - b; });
    if (!v.length) return null;
    return v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2;
  }
  function trendChart(label, dates, values, dec, suffix, labels) {
    var nameAt = function (i) { return labels ? labels[i] : monthLabel(dates[i]); };
    var W = 280, H = 118, L = 30, R = 10, T = 8, B = 22, n = dates.length, have = values.filter(function (v) { return v != null; });
    var lo = have.length ? Math.min.apply(null, have) : 0, hi = have.length ? Math.max.apply(null, have) : 1;
    if (hi === lo) { hi = lo + 1; lo = Math.max(0, lo - 1); }
    var pad = (hi - lo) * 0.12; lo = Math.max(0, lo - pad); hi = hi + pad;
    var t0 = Date.parse(dates[0]), t1 = Date.parse(dates[n - 1]) || t0 + 1;
    var x = function (i) { return L + (W - L - R) * (n > 1 ? (Date.parse(dates[i]) - t0) / (t1 - t0) : 0.5); };
    var y = function (v) { return T + (H - T - B) * (hi - v) / (hi - lo); };
    var show = function (v) { return v == null ? 'not available' : Number(v).toLocaleString('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + (suffix || ''); };
    var ticks = dec === 0 ? [Math.ceil(lo), Math.round((lo + hi) / 2), Math.floor(hi)].filter(function (v, i, a) { return a.indexOf(v) === i; }) : [lo, (lo + hi) / 2, hi];
    var grid = ticks.map(function (v) {
      return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '" class="hc-grid"/><text x="' + (L - 5) + '" y="' + (y(v) + 3).toFixed(1) + '" class="hc-tick" text-anchor="end">' + Number(v).toLocaleString('en-US', { maximumFractionDigits: dec }) + '</text>';
    }).join('');
    var path = '', pen = false, last = -1;
    values.forEach(function (v, i) {
      if (v == null) { pen = false; return; }
      path += (pen ? ' L' : ' M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); pen = true; last = i;
    });
    var hits = values.map(function (v, i) {
      var left = i === 0 ? L : (x(i - 1) + x(i)) / 2, right = i === n - 1 ? W - R : (x(i) + x(i + 1)) / 2;
      return '<rect x="' + left.toFixed(1) + '" y="' + T + '" width="' + Math.max(1, right - left).toFixed(1) + '" height="' + (H - T - B) + '" class="hc-hit" tabindex="-1" data-tip="' + esc(label + ', ' + nameAt(i) + ': ' + show(v)) + '"/>';
    }).join('');
    return '<div class="card hcard"><div class="hc-head"><span>' + esc(label) + '</span><b>' + (last >= 0 ? show(values[last]) : 'Not available') + '</b></div>' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(label + ' from ' + nameAt(0) + ' to ' + nameAt(n - 1) + (have.length ? ': first ' + show(have[0]) + ', latest ' + show(have[have.length - 1]) : '')) + '">' +
      grid + '<path d="' + path + '" class="hc-line"/>' + (last >= 0 ? '<circle cx="' + x(last).toFixed(1) + '" cy="' + y(values[last]).toFixed(1) + '" r="4" class="hc-dot"/>' : '') +
      '<text x="' + L + '" y="' + (H - 6) + '" class="hc-tick">' + nameAt(0) + '</text><text x="' + (W - R) + '" y="' + (H - 6) + '" class="hc-tick" text-anchor="end">' + nameAt(n - 1) + '</text>' + hits + '</svg></div>';
  }
  /* A status that moves between a few named levels (for example None, SFF candidate, SFF). */
  function levelChart(label, dates, values, names) {
    var W = 280, H = 118, L = 58, R = 10, T = 8, B = 22, n = dates.length, top = names.length - 1;
    var t0 = Date.parse(dates[0]), t1 = Date.parse(dates[n - 1]) || t0 + 1;
    var x = function (i) { return L + (W - L - R) * (n > 1 ? (Date.parse(dates[i]) - t0) / (t1 - t0) : 0.5); };
    var y = function (v) { return T + 6 + (H - T - B - 12) * (top - v) / (top || 1); };
    var grid = names.map(function (nm, v) { return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="hc-grid"/><text x="' + (L - 6) + '" y="' + (y(v) + 3) + '" class="hc-tick" text-anchor="end">' + esc(nm) + '</text>'; }).join('');
    var path = '', pen = false, last = -1;
    values.forEach(function (v, i) {
      if (v == null) { pen = false; return; }
      path += (pen ? ' H' + x(i).toFixed(1) + ' V' + y(v).toFixed(1) : ' M' + x(i).toFixed(1) + ' ' + y(v).toFixed(1)); pen = true; last = i;
    });
    var show = function (v) { return v == null ? 'not in this release' : names[v]; };
    var hits = values.map(function (v, i) {
      var left = i === 0 ? L : (x(i - 1) + x(i)) / 2, right = i === n - 1 ? W - R : (x(i) + x(i + 1)) / 2;
      return '<rect x="' + left.toFixed(1) + '" y="' + T + '" width="' + Math.max(1, right - left).toFixed(1) + '" height="' + (H - T - B) + '" class="hc-hit" tabindex="-1" data-tip="' + esc(label + ', ' + monthLabel(dates[i]) + ': ' + show(v)) + '"/>';
    }).join('');
    var ever = values.filter(function (v) { return v > 0; }).length;
    return '<div class="card hcard"><div class="hc-head"><span>' + esc(label) + '</span><b>' + (last >= 0 ? esc(names[values[last]]) : 'Not available') + '</b></div>' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(label + ' from ' + monthLabel(dates[0]) + ' to ' + monthLabel(dates[n - 1]) + ': ' + (ever ? 'above ' + names[0] + ' in ' + ever + ' of ' + n + ' releases' : names[0] + ' in every release') + ', latest ' + (last >= 0 ? names[values[last]] : 'not available')) + '">' +
      grid + '<path d="' + path + '" class="hc-line"/>' + (last >= 0 ? '<circle cx="' + x(last).toFixed(1) + '" cy="' + y(values[last]).toFixed(1) + '" r="4" class="hc-dot"/>' : '') +
      '<text x="' + L + '" y="' + (H - 6) + '" class="hc-tick">' + monthLabel(dates[0]) + '</text><text x="' + (W - R) + '" y="' + (H - 6) + '" class="hc-tick" text-anchor="end">' + monthLabel(dates[n - 1]) + '</text>' + hits + '</svg></div>';
  }
  function copyText(text, msgEl) {
    var done = function () { msgEl.textContent = 'Copied.'; }, fail = function () { msgEl.textContent = 'Select the text and copy it manually.'; };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, fail); else fail();
  }

  /* ---------- Notes: kept in this browser only ---------- */
  var NOTES = 'snf.notes.v1';
  function loadNotes() { try { return JSON.parse(localStorage.getItem(NOTES)) || {}; } catch (e) { return {}; } }
  function notesCard(key) {
    var n = loadNotes()[key];
    return '<div class="sect noprint"><span>Notes <span class="muted" style="font-weight:400">· private to this browser</span></span></div>' +
      '<div class="card noprint"><textarea id="notebox" rows="3" data-key="' + esc(key) + '" placeholder="For example: POC accepted, revisit pending. Only you can see this, on this device.">' + esc(n ? n.text : '') + '</textarea>' +
      '<p class="src" id="notemsg">' + (n ? 'Last saved ' + esc(new Date(n.at).toLocaleString('en-US')) + '.' : 'Notes save as you type. They are not shared and are not included in printouts or Excel files.') + '</p></div>';
  }
  function wireNotes() {
    var box = document.getElementById('notebox');
    if (!box) return;
    box.addEventListener('input', function () {
      var all = loadNotes(), msg = document.getElementById('notemsg');
      if (box.value.trim()) all[box.dataset.key] = { text: box.value, at: Date.now() }; else delete all[box.dataset.key];
      try { localStorage.setItem(NOTES, JSON.stringify(all)); msg.textContent = 'Saved on this device at ' + new Date().toLocaleTimeString('en-US') + '.'; }
      catch (e) { msg.textContent = 'This browser is blocking storage, so the note could not be saved.'; }
    });
  }

  /* ---------- Shared: map of facilities. The map library and imagery load only when asked for. ---------- */
  var liveMaps = {};
  function showMap(box, rows, opts) {
    opts = opts || {};
    if (!document.getElementById('leafcss')) {
      var l = document.createElement('link'); l.id = 'leafcss'; l.rel = 'stylesheet'; l.href = 'vendor/leaflet.css'; document.head.appendChild(l);
    }
    return loadScript('vendor/leaflet.js').then(function () {
      var pts = rows.filter(function (r) { return r[IX.lat] != null && r[IX.lon] != null; });
      if (liveMaps[box.id]) { try { liveMaps[box.id].remove(); } catch (e) { /* its page is already gone */ } delete liveMaps[box.id]; }
      if (!pts.length) { box.style.display = 'block'; box.style.height = 'auto'; box.innerHTML = '<p class="muted" style="padding:12px;margin:0">CMS publishes no coordinates for these facilities.</p>'; return 0; }
      box.innerHTML = ''; box.style.height = ''; box.style.display = 'block';
      var css = getComputedStyle(document.documentElement), TT = S.lookups.risk.tiers;
      var colors = ['--good', '--muted', '--star', '--risk'].map(function (v) { return css.getPropertyValue(v).trim(); });
      var many = pts.length > 400;
      var map = liveMaps[box.id] = L.map(box, { scrollWheelZoom: false, preferCanvas: true });
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 18, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
      var popup = function (r) {
        var ti = Rollup.tierOf(r, TT);
        return '<b>' + esc(r[IX.name]) + '</b><br>' + (legalIf(r) ? esc(legalIf(r)) + '<br>' : '') + esc(r[IX.city]) + ', ' + esc(r[IX.state]) + '<br>' +
          (ti == null ? '' : esc(TT[ti][2]) + ' · score ' + fmt(r[IX.risk], 0) + '<br>') + 'Overall ' + (r[IX.overall] == null ? 'not rated' : r[IX.overall] + ' of 5 stars') + ' · ' + fmt(r[IX.beds], 0) + ' beds' +
          '<br><a href="#/f/' + esc(r[0]) + '">Open report</a>';
      };
      var latlngs = [];
      /* draw the highest tiers last so they sit on top */
      pts.slice().sort(function (a, b) { return (Rollup.tierOf(a, TT) || 0) - (Rollup.tierOf(b, TT) || 0); }).forEach(function (r) {
        var ti = Rollup.tierOf(r, TT), ll = [r[IX.lat], r[IX.lon]], subject = opts.subject === r[0];
        if (subject) return;
        L.circleMarker(ll, { radius: pts.length > 3000 ? 2.5 : many ? 4 : 8, color: '#ffffff', weight: pts.length > 3000 ? 0 : many ? 0.6 : 2, fillColor: colors[ti == null ? 1 : ti], fillOpacity: 0.95 }).addTo(map).bindPopup(function () { return popup(r); });
        latlngs.push(ll);
      });
      pts.forEach(function (r) {
        if (opts.subject !== r[0]) return;
        var ll = [r[IX.lat], r[IX.lon]];
        L.circleMarker(ll, { radius: 12, color: '#0e2643', weight: 3, fillColor: colors[Rollup.tierOf(r, TT) == null ? 1 : Rollup.tierOf(r, TT)], fillOpacity: 1 }).addTo(map).bindPopup(function () { return '<i>This facility</i><br>' + popup(r); });
        latlngs.push(ll);
      });
      if (latlngs.length === 1) map.setView(latlngs[0], 10);
      else if (many) {
        /* frame the bulk of the points so a few far-off facilities (Alaska, Hawaii, Guam) do not zoom the map out to the whole world */
        var las = latlngs.map(function (p) { return p[0]; }).sort(function (a, b) { return a - b; }), los = latlngs.map(function (p) { return p[1]; }).sort(function (a, b) { return a - b; });
        var lo = Math.floor(las.length * 0.01), hi = Math.ceil(las.length * 0.99) - 1;
        map.fitBounds([[las[lo], los[lo]], [las[hi], los[hi]]], { padding: [20, 20] });
      } else map.fitBounds(latlngs, { padding: [30, 30] });
      return pts.length;
    });
  }
  function mapLegend(subject) {
    return '<span class="legend">' + S.lookups.risk.tiers.map(function (t, i) { return '<span><i class="sw tsw t' + i + '"></i>' + esc(t[2]) + '</span>'; }).join('') + (subject ? '<span><i class="sw tsw subj"></i>This facility</span>' : '') + '</span>';
  }

  /* ---------- Nearby facilities (facility report) ---------- */
  function milesBetween(a, b) {
    var rad = Math.PI / 180, dLat = (b[0] - a[0]) * rad, dLon = (b[1] - a[1]) * rad;
    var h = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 3958.8 * 2 * Math.asin(Math.sqrt(h));
  }
  /* ---------- Shared: quarterly census, beds and nurse hours (loaded when first needed) ---------- */
  function getOcc() { if (!S.occ) S.occ = getJSON('data/occ.json'); return S.occ; }
  function posOf() { if (!S.pos) { S.pos = {}; S.index.forEach(function (r, i) { S.pos[r[0]] = i; }); } return S.pos; }
  function qLabel(p) { return 'Q' + (Math.floor((+p[0].slice(5, 7) - 1) / 3) + 1) + ' ' + p[0].slice(0, 4); }
  /* Total residents over total certified beds for a set of facilities in one quarter, counting only
     those reporting both. `former` adds facilities that have since left CMS's list. With `adjusted`,
     a facility reporting more residents than certified beds in that quarter is left out and counted. */
  function marketAt(O, positions, i, adjusted, former) {
    var pairs = positions.map(function (k) { return [O.r[k][i], O.b[k][i]]; });
    (former || []).forEach(function (x) { pairs.push([x[7][i], x[8][i]]); });
    return Rollup.marketOccupancy(pairs, !!adjusted);
  }
  function pts(a, b) { return a == null || b == null ? null : (a - b) * 100; }
  function ptsTxt(v) { if (v == null) return NA; var r = Math.round(v * 10) / 10; return (r > 0 ? '+' : r < 0 ? '−' : '') + Math.abs(r).toFixed(1) + ' pts'; }
  /* Two lines on one scale: this facility (solid) against a comparison (dashed). Values are fractions shown as percentages. */
  function dualChart(title, labels, a, b, nameA, nameB) {
    var W = 640, H = 200, L = 40, R = 14, T = 12, B = 26, n = labels.length, all = a.concat(b).filter(function (v) { return v != null; });
    if (!all.length) return '<p class="muted" style="margin:0">No occupancy history is available.</p>';
    var lo = Math.min.apply(null, all), hi = Math.max.apply(null, all), pad = Math.max(0.02, (hi - lo) * 0.15);
    lo = Math.max(0, lo - pad); hi = hi + pad;
    var x = function (i) { return L + (W - L - R) * (n > 1 ? i / (n - 1) : 0.5); }, y = function (v) { return T + (H - T - B) * (hi - v) / (hi - lo); };
    var grid = [0, 1, 2, 3].map(function (k) { var v = lo + (hi - lo) * k / 3; return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v).toFixed(1) + '" y2="' + y(v).toFixed(1) + '" class="hc-grid"/><text x="' + (L - 6) + '" y="' + (y(v) + 3).toFixed(1) + '" class="hc-tick" text-anchor="end">' + (v * 100).toFixed(0) + '%</text>'; }).join('');
    var path = function (vals) { var d = '', pen = false; vals.forEach(function (v, i) { if (v == null) { pen = false; return; } d += (pen ? ' L' : ' M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); pen = true; }); return d; };
    var dots = function (vals, cls) { return vals.map(function (v, i) { return v == null ? '' : '<circle cx="' + x(i).toFixed(1) + '" cy="' + y(v).toFixed(1) + '" r="' + (i === n - 1 ? 4 : 2.5) + '" class="' + cls + '"/>'; }).join(''); };
    var pc = function (v) { return v == null ? 'not available' : (v * 100).toFixed(1) + '%'; };
    var step = Math.ceil(n / 6);
    var ticks = labels.map(function (t, i) { return (i % step === 0 && n - 1 - i >= step * 0.7) || i === n - 1 ? '<text x="' + x(i).toFixed(1) + '" y="' + (H - 8) + '" class="hc-tick" text-anchor="' + (i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle') + '">' + esc(t) + '</text>' : ''; }).join('');
    var hits = labels.map(function (t, i) {
      var left = i === 0 ? L : (x(i - 1) + x(i)) / 2, right = i === n - 1 ? W - R : (x(i) + x(i + 1)) / 2;
      return '<rect x="' + left.toFixed(1) + '" y="' + T + '" width="' + Math.max(1, right - left).toFixed(1) + '" height="' + (H - T - B) + '" class="hc-hit" tabindex="-1" data-tip="' + esc(t + ': ' + nameA + ' ' + pc(a[i]) + ', ' + nameB + ' ' + pc(b[i])) + '"/>';
    }).join('');
    return '<div class="hcard dual"><div class="hc-head"><span>' + esc(title) + '</span><span class="legend"><span><i class="lg a"></i>' + esc(nameA) + '</span><span><i class="lg b"></i>' + esc(nameB) + '</span></span></div>' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(title + '. ' + nameA + ' ' + pc(a[n - 1]) + ' and ' + nameB + ' ' + pc(b[n - 1]) + ' in ' + labels[n - 1]) + '">' + grid +
      '<path d="' + path(b) + '" class="hc-line hc-line2"/>' + dots(b, 'hc-dot2') + '<path d="' + path(a) + '" class="hc-line"/>' + dots(a, 'hc-dot') + ticks + hits + '</svg></div>';
  }

  /* ---------- Serious deficiencies grouped by survey date ---------- */
  function seriousTimeline(f) {
    var by = {}, order = [];
    f.deficiencies.forEach(function (d) {
      if (d[1] !== 'H' || 'GHIJKL'.indexOf(d[3]) === -1) return;
      if (!by[d[0]]) { by[d[0]] = []; order.push(d[0]); }
      by[d[0]].push(d);
    });
    if (!order.length) return '';
    order.sort().reverse();
    var tagDates = {};
    order.forEach(function (dt) { by[dt].forEach(function (d) { (tagDates[d[2]] = tagDates[d[2]] || {})[dt] = 1; }); });
    var repeats = Object.keys(tagDates).filter(function (t) { return Object.keys(tagDates[t]).length > 1; }).sort();
    var total = order.reduce(function (a, dt) { return a + by[dt].length; }, 0);
    return '<div class="card"><h2>Serious citations by survey date <span class="muted" style="font-weight:400;font-size:13px">· scope and severity G or higher</span></h2>' +
      '<p style="margin:0 0 10px">' + total + (total === 1 ? ' serious citation' : ' serious citations') + ' on ' + order.length + (order.length === 1 ? ' survey date' : ' survey dates') + ' in the last three inspection cycles.' +
      (repeats.length ? ' Cited at this level on more than one survey date: <b>' + esc(repeats.map(function (t) { return t.replace(/^F0/, 'F'); }).join(', ')) + '</b>.' : order.length > 1 ? ' No tag was cited at this level on more than one survey date.' : '') + '</p>' +
      '<div class="scroll"><table class="cards"><thead><tr><th>Survey date</th><th>Cycle</th><th>Found during</th><th>Highest severity</th><th>Tags cited at G or higher</th><th>Latest reported correction</th></tr></thead><tbody>' + order.map(function (dt) {
        var rows = by[dt], top = rows.map(function (d) { return d[3]; }).sort().pop();
        var found = [rows.some(function (d) { return d[6]; }) ? 'Standard survey' : null, rows.some(function (d) { return d[7]; }) ? 'Complaint' : null, rows.some(function (d) { return d[8]; }) ? 'Infection control' : null].filter(Boolean).join(', ');
        var fixed = rows.map(function (d) { return d[10]; }).filter(Boolean).sort(), open = rows.filter(function (d) { return !d[10]; }).length;
        var cyc = rows.map(function (d) { return d[4]; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).sort().join(', ');
        return '<tr><td style="white-space:nowrap">' + fdate(dt) + '</td><td>' + esc(cyc) + '</td><td>' + esc(found) + '</td><td><span class="sev ' + sevClass(top) + '">' + esc(top) + '</span></td><td>' +
          rows.slice().sort(function (a, b) { return b[3].localeCompare(a[3]) || a[2].localeCompare(b[2]); }).map(function (d) { var ds = S.lookups.descs[d[5]] || ['', '']; return '<span class="tagchip" data-tip="' + esc(ds[0]) + '">' + esc(d[2].replace(/^F0/, 'F')) + ' <span class="sev ' + sevClass(d[3]) + '">' + esc(d[3]) + '</span></span>'; }).join(' ') +
          '</td><td>' + (fixed.length ? fdate(fixed[fixed.length - 1]) : '<span class="na">Not reported</span>') + (open && fixed.length ? '<div class="muted small">' + open + ' without a correction date</div>' : '') + '</td></tr>';
      }).join('') + '</tbody></table></div>' +
      '<p class="src">Citations on one survey date are grouped together, but they do not necessarily come from one incident. A reported correction date does not establish sustained compliance. Source: CMS Health Deficiencies.</p></div>';
  }

  /* ---------- Performance before and after a change of ownership ---------- */
  function chowPerformance(peerCcns, where) {
    var box = document.getElementById('chowperf'), f = S.curFac;
    if (!box || !f || !f.chow_history || !f.chow_history.length) return;
    var deal = f.chow_history[0], when = deal[0];
    getOcc().then(function (O) {
      if (!document.getElementById('chowperf') || S.curFac !== f) return;
      var pos = posOf(), k = pos[f.ccn], labels = O.periods.map(qLabel), n = O.periods.length;
      var mkt = peerCcns.map(function (c) { return pos[c]; }).filter(function (v) { return v != null; });
      var before = -1, after = -1;
      O.periods.forEach(function (p, i) { if (p[1] < when) before = i; });
      for (var i = n - 1; i >= 0; i--) if (O.periods[i][0] >= when && k != null && O.r[k][i] != null) { after = i; break; }
      var occAt = function (i) { return i < 0 || k == null || O.r[k][i] == null || !O.b[k][i] ? null : O.r[k][i] / O.b[k][i]; };
      var mAt = function (i) { return i < 0 ? null : marketAt(O, mkt, i, !S.peerRaw).occ; };
      var H = f.history, hb = -1;
      if (H) H.dates.forEach(function (d, i) { if (d <= when) hb = i; });
      var hl = H ? H.dates.length - 1 : -1, tooOld = !H || hb < 0;
      var star = function (v) { return v == null ? '<span class="na">Not rated</span>' : stars(v); };
      var delta = function (a, b, dec, better) { if (a == null || b == null) return ''; var d = b - a; if (Math.abs(d) < Math.pow(10, -dec) / 2) return '<span class="muted">No change</span>'; return '<span class="dir ' + ((d > 0) === (better > 0) ? 'good' : 'bad') + '">' + (d > 0 ? '+' : '−') + Math.abs(d).toFixed(dec) + '</span>'; };
      var D = f.deficiencies.filter(function (d) { return d[1] === 'H' && 'GHIJKL'.indexOf(d[3]) !== -1; });
      var split = function (list, dateOf) { return [list.filter(function (x) { return dateOf(x) < when; }), list.filter(function (x) { return dateOf(x) >= when; })]; };
      var g = split(D, function (d) { return d[0]; }), ijs = split(D.filter(function (d) { return 'JKL'.indexOf(d[3]) !== -1; }), function (d) { return d[0]; });
      var fines = split((f.penalties.rows || []).filter(function (r) { return r[1] === 'Fine'; }), function (r) { return r[0]; }), dens = split((f.penalties.rows || []).filter(function (r) { return r[1] !== 'Fine'; }), function (r) { return r[0]; });
      var sum = function (l) { return l.reduce(function (a, r) { return a + (r[2] || 0); }, 0); };
      var qb = before >= 0 ? labels[before] : null, qa = after >= 0 ? labels[after] : null;
      var num = function (v, dec, suf) { return v == null ? NA : fmt(v, dec) + (suf || ''); };
      var rowQ = function (label, a, b, dec, suf, better, m) { return '<tr><td>' + label + '</td><td class="n">' + num(a, dec, suf) + '</td><td class="n strong">' + num(b, dec, suf) + '</td><td class="n">' + delta(a, b, dec, better) + '</td><td class="n">' + (m || '') + '</td></tr>'; };
      var ob = occAt(before), oa = occAt(after), mb = mAt(before), ma = mAt(after);
      var SFFN = ['None', 'SFF candidate', 'SFF'];
      if (before < 0 && tooOld) { box.innerHTML = '<p class="muted small" style="margin:10px 0 0">The most recent change of ownership took effect ' + fdate(when) + ', before the history on file begins, so a before-and-after comparison is not available.</p>'; return; }
      var h = '<h3 class="subh">Performance before and after the change of ownership <span class="muted" style="font-weight:400">· effective ' + fdate(when) + '</span></h3>';
      h += '<div class="scroll"><table class="cards"><thead><tr><th>Quarterly measures</th><th class="n">Before' + (qb ? ' (' + qb + ')' : '') + '</th><th class="n">Latest' + (qa ? ' (' + qa + ')' : '') + '</th><th class="n">Change</th><th class="n">Market ' + esc(where) + '</th></tr></thead><tbody>' +
        rowQ('Occupancy (Certified Beds)', ob == null ? null : ob * 100, oa == null ? null : oa * 100, 1, '%', 1, mb == null || ma == null ? '<span class="na">Not available</span>' : fmt(mb * 100, 1) + '% to ' + fmt(ma * 100, 1) + '% (' + ptsTxt(pts(ma, mb)) + ')') +
        rowQ('Average residents per day', before < 0 || k == null ? null : O.r[k][before], after < 0 ? null : O.r[k][after], 1, '', 1) +
        rowQ('Certified beds', before < 0 || k == null ? null : O.b[k][before], after < 0 ? null : O.b[k][after], 0, '', 0) +
        rowQ('Nurse hours per resident day', before < 0 || k == null ? null : O.h[k][before], after < 0 ? null : O.h[k][after], 2, '', 1) + '</tbody></table></div>' +
        (before < 0 ? '<p class="muted small" style="margin:6px 0 0">The change took effect before the first quarter on file (' + labels[0] + '), so there is no "before" quarter.</p>' : '') +
        (after < 0 ? '<p class="muted small" style="margin:6px 0 0">No quarter that starts after the change is on file yet. The latest quarter CMS has published is ' + labels[n - 1] + '.</p>' : '');
      h += '<div class="scroll" style="margin-top:12px"><table class="cards"><thead><tr><th>Ratings and status</th><th class="n">At the change' + (tooOld ? '' : ' (' + monthLabel(H.dates[hb]) + ' release)') + '</th><th class="n">Now</th><th class="n">Change</th></tr></thead><tbody>' +
        [['Overall rating', 'overall'], ['Health inspection rating', 'health'], ['Staffing rating', 'staffing'], ['Quality measure rating', 'qm']].map(function (x) {
          var a = tooOld ? null : H[x[1]][hb], b = hl < 0 ? null : H[x[1]][hl];
          return '<tr><td>' + x[0] + '</td><td class="n">' + (tooOld ? '<span class="na">Before the history on file</span>' : star(a)) + '</td><td class="n">' + star(b) + '</td><td class="n">' + delta(a, b, 0, 1) + '</td></tr>';
        }).join('') +
        '<tr><td>Special Focus status</td><td class="n">' + (tooOld || !H.sff || H.sff[hb] == null ? '<span class="na">Not available</span>' : SFFN[H.sff[hb]]) + '</td><td class="n">' + (f.sff ? esc(f.sff) : 'None') + '</td><td></td></tr></tbody></table></div>';
      h += '<div class="scroll" style="margin-top:12px"><table class="cards"><thead><tr><th>Dated events on CMS\'s current files</th><th class="n">Dated before the change</th><th class="n">Dated on or after the change</th></tr></thead><tbody>' +
        '<tr><td>Citations at scope and severity G or higher</td><td class="n">' + g[0].length + '</td><td class="n strong">' + g[1].length + '</td></tr>' +
        '<tr><td>Of those, immediate jeopardy</td><td class="n">' + ijs[0].length + '</td><td class="n strong">' + ijs[1].length + '</td></tr>' +
        '<tr><td>Fines</td><td class="n">' + fines[0].length + (fines[0].length ? ' · ' + money(sum(fines[0])) : '') + '</td><td class="n strong">' + fines[1].length + (fines[1].length ? ' · ' + money(sum(fines[1])) : '') + '</td></tr>' +
        '<tr><td>Payment denials</td><td class="n">' + dens[0].length + '</td><td class="n strong">' + dens[1].length + '</td></tr></tbody></table></div>' +
        '<p class="src">The change date, buyer and seller are from CMS\'s Skilled Nursing Facility Change of Ownership file. "Before" is the last quarter that ended before the change; "Latest" is the most recent quarter that starts on or after it. Ratings at the change are from the last monthly release on or before it; the release history starts in ' + (H ? monthLabel(H.dates[0]) : 'October 2023') + '. Citations cover the last three inspection cycles and penalties the last three years, so events before those windows are not counted on either side. A survey after the change can cite conditions that began before it, and a change in a rating is not proof of what the new owner did. The market is the one selected in the Nearby section.</p>';
      box.innerHTML = h;
      labelCells(box);
    }).catch(function () { var b = document.getElementById('chowperf'); if (b) b.innerHTML = ''; });
  }

  var PEER_METRICS = [['Overall rating', IX.overall, 0, 1], ['Health inspection rating', IX.health, 0, 1], ['Staffing rating', IX.staffing, 0, 1], ['Quality measure rating', IX.qm, 0, 1],
    ['Occupancy (Certified Beds)', 'occ', 'p', 1], ['Total nurse hours per resident day', IX.hprd, 2, 1], ['Regulatory screening score', IX.risk, 0, -1]];
  function drawPeers(ccn) {
    var el = document.getElementById('peers'), me = byCcn()[ccn];
    if (!el || !me) return;
    var mode = S.peerMode || '10', hasXY = me[IX.lat] != null && me[IX.lon] != null, miles = S.peerMiles || 15;
    if (!hasXY && mode !== 'county') mode = 'county';
    S.peerExcl = S.peerExcl || {};
    var excl = S.peerExcl[ccn] = S.peerExcl[ccn] || {}, nExcl = Object.keys(excl).length;
    var every = S.index.filter(function (r) { return r[0] !== ccn; }).map(function (r) {
      var d = hasXY && r[IX.lat] != null && r[IX.lon] != null ? milesBetween([me[IX.lat], me[IX.lon]], [r[IX.lat], r[IX.lon]]) : null;
      return { r: r, d: d };
    });
    var others = every.filter(function (p) { return !excl[p.r[0]]; });
    var inScope = function (m) { return function (p) { return m === 'county' ? p.r[IX.state] === me[IX.state] && p.r[IX.county] === me[IX.county] : p.d != null && p.d <= (m === 'custom' ? miles : +m); }; };
    var byDist = function (a, b) { return (a.d == null ? 1e9 : a.d) - (b.d == null ? 1e9 : b.d) || a.r[IX.name].localeCompare(b.r[IX.name]); };
    /* Market occupancy for each area: total residents divided by total certified beds across the other
       facilities that report both. Larger facilities count for more, unlike the median in the table. */
    var myOcc = pval(me, 'occ');
    var listedNow = function () { return every.filter(inScope(mode)); };
    var areas = [['10', 'Within 10 miles'], ['25', 'Within 25 miles'], ['county', me[IX.county] ? countyLabel(me[IX.county], me[IX.state]) : 'Same county']];
    if (mode === 'custom') areas.push(['custom', 'Within ' + miles + ' miles']);
    /* A facility reporting more residents than certified beds is not a usable occupancy. It is left out
       of market figures and rankings unless the reader asks to include it, and what is left out is stated. */
    var raw = !!S.peerRaw, myUsable = Rollup.occupancyUsable(myOcc);
    var market = areas.map(function (m) {
      var list = !hasXY && m[0] !== 'county' ? [] : others.filter(inScope(m[0]));
      var pairs = list.map(function (p) { return [p.r[IX.residents], p.r[IX.beds]]; });
      var k = Rollup.marketOccupancy(pairs, !raw), all = Rollup.marketOccupancy(pairs, false);
      return { key: m[0], label: m[1], n: k.n, beds: k.beds, res: k.res, occ: k.occ, leftOut: k.leftOut, leftBeds: k.leftBeds, rawOcc: all.occ, rawN: all.n };
    });
    var marketHtml = '<div class="mkt' + (market.length === 4 ? ' four' : '') + '">' + market.map(function (k) {
      var gap = k.occ == null || myOcc == null ? null : (myOcc - k.occ) * 100;
      return '<button class="mktcard' + (mode === k.key ? ' on' : '') + '" data-peer="' + k.key + '"' + (!hasXY && k.key !== 'county' ? ' disabled' : '') + ' aria-pressed="' + (mode === k.key) + '">' +
        '<span class="k">Market occupancy · ' + esc(k.label) + '</span><span class="v">' + (k.occ == null ? 'Not available' : fmt(k.occ * 100, 1) + '%') + '</span>' +
        '<span class="s">' + (k.n ? k.n + (k.n === 1 ? ' other facility' : ' other facilities') + ' · ' + fmt(k.res, 0) + ' residents in ' + fmt(k.beds, 0) + ' beds' : 'No other facility reports beds and residents') + '</span>' +
        (k.leftOut ? '<span class="s">' + k.leftOut + (k.leftOut === 1 ? ' facility' : ' facilities') + ' over 100% left out (' + fmt(k.leftBeds, 0) + ' beds). Including ' + (k.leftOut === 1 ? 'it' : 'them') + ': ' + fmt(k.rawOcc * 100, 1) + '%</span>' : '') +
        (k.n && k.n < 5 ? '<span class="s"><span class="chip tiny warn">' + (k.n < 3 ? 'Very limited sample' : 'Limited sample') + '</span></span>' : '') +
        '<span class="s strong">' + (gap == null ? '&nbsp;' : !myUsable ? 'This facility reports ' + fmt(myOcc * 100, 1) + '%, more residents than certified beds, so it is not compared with the market' : 'This facility at ' + fmt(myOcc * 100, 1) + '% is ' + (Math.abs(gap) < 0.05 ? 'in line with the market' : fmt(Math.abs(gap), 1) + ' points ' + (gap > 0 ? 'above' : 'below') + ' the market')) + '</span></button>';
    }).join('') + '</div>';
    var listed = every.filter(inScope(mode)).sort(byDist);            // everything in the area, including excluded competitors
    var peers = listed.filter(function (p) { return !excl[p.r[0]]; });
    var where = mode === 'county' ? 'in ' + esc(me[IX.county] ? countyLabel(me[IX.county], me[IX.state]) : 'the same county') + ', ' + esc(me[IX.state]) : 'within ' + (mode === 'custom' ? miles : mode) + ' miles';
    var show = function (v, c) { return v == null ? NA : c[2] === 'p' ? fmt(v * 100, 1) + '%' : fmt(v, c[2]); };
    var h = '<div class="controls" style="margin-bottom:14px">' + [['10', 'Within 10 miles'], ['25', 'Within 25 miles'], ['county', 'Same county']].map(function (m) {
      return '<button data-peer="' + m[0] + '" aria-pressed="' + (mode === m[0]) + '"' + (!hasXY && m[0] !== 'county' ? ' disabled' : '') + ' class="' + (mode === m[0] ? 'primary' : '') + '">' + m[1] + '</button>';
    }).join('') + '<span class="customr noprint"><label for="peermi" class="small">Custom</label><input id="peermi" type="number" min="1" max="200" step="1" value="' + miles + '"' + (hasXY ? '' : ' disabled') + ' aria-label="Custom radius in miles"><span class="small">miles</span><button id="peermigo"' + (hasXY ? '' : ' disabled') + ' class="' + (mode === 'custom' ? 'primary' : '') + '">Apply</button></span>' +
      '<span class="muted small">' + peers.length + (peers.length === 1 ? ' other facility ' : ' other facilities ') + where + (nExcl ? ' · ' + nExcl + ' excluded' : '') + '</span>' +
      (nExcl ? '<button id="peerreset" class="noprint">Restore excluded</button>' : '') +
      (listed.some(function (p) { var o = pval(p.r, 'occ'); return o != null && !Rollup.occupancyUsable(o); }) || !myUsable && myOcc != null ? '<label class="cb noprint" data-tip="CMS reports more residents than certified beds at these facilities. They are left out of market figures and rankings unless you include them."><input type="checkbox" id="peerraw"' + (raw ? ' checked' : '') + '> Include facilities over 100%</label>' : '') +
      (peers.length ? '<span style="flex:1"></span><a class="btn" href="#/p/' + [ccn].concat(peers.slice(0, 200).map(function (p) { return p.r[0]; })).join(',') + '">Open as portfolio</a>' : '') + '</div>' + marketHtml;
    var listHtml = listed.length ? '<details style="margin-top:14px" class="printopen"' + (listed.length <= 12 || nExcl ? ' open' : '') + '><summary class="small">List the ' + listed.length + ' nearby ' + (listed.length === 1 ? 'facility' : 'facilities') + ' and choose which count as competitors</summary><div class="scroll tall" style="margin-top:8px"><table class="cards"><thead><tr><th class="noprint">In market</th><th>Facility</th><th class="n">Miles</th><th class="n">Beds</th><th class="n">Occupancy</th><th class="n">Overall ★</th><th class="n">Health ★</th><th class="n">Staffing ★</th><th class="n">QM ★</th><th class="n">Screening score</th></tr></thead><tbody>' +
      listed.map(function (p) {
        var r = p.r, st = function (v) { return v == null ? '<span class="na">NR</span>' : '<i class="sw s' + v + '"></i>' + v; }, o = pval(r, 'occ'), out = !!excl[r[0]];
        return '<tr' + (out ? ' class="excluded"' : '') + '><td class="noprint"><input type="checkbox" data-excl="' + esc(r[0]) + '"' + (out ? '' : ' checked') + ' aria-label="Count ' + esc(r[IX.name]) + ' as a competitor"></td><td>' + nameCell(r) + (out ? '<div><span class="chip tiny warn">Excluded</span></div>' : '') + '</td><td class="n">' + (p.d == null ? NA : fmt(p.d, 1)) + '</td><td class="n">' + fmt(r[IX.beds], 0) + '</td><td class="n">' + (o == null ? NA : fmt(o * 100, 1) + '%' + (Rollup.occupancyUsable(o) ? '' : '<div><span class="chip tiny warn">Over 100%</span></div>')) + '</td><td class="n">' + st(r[IX.overall]) + '</td><td class="n">' + st(r[IX.health]) + '</td><td class="n">' + st(r[IX.staffing]) + '</td><td class="n">' + st(r[IX.qm]) + '</td><td class="n">' + fmt(r[IX.risk], 0) + '</td></tr>';
      }).join('') + '</tbody></table></div><p class="muted small noprint" style="margin:8px 0 0">Untick a facility to leave it out of the market, for example a hospital-based unit or a specialty facility. Every figure in this section recalculates. Exclusions last for this visit only.</p></details>' : '';
    var srcHtml = '<p class="src">Distance is a straight line between the coordinates CMS publishes, not driving distance. Rank 1 is the best of this facility and the nearby facilities that report the measure. The median covers the nearby facilities only. Market occupancy is calculated: total average residents divided by total certified beds across the other facilities in the area that report both, so it excludes this facility and larger facilities count for more. Differences are calculated before rounding, so they can differ by 0.1 from the rounded figures shown. An area with fewer than five other facilities is marked as a limited sample (fewer than three, very limited); this is a Bravo convention, not a CMS or HUD rule. Certified beds can include beds that are not in service, so true operating occupancy may be higher. Proximity does not establish that a facility is a true competitor. This is not a market study.</p>';
    if (!peers.length) { el.innerHTML = h + '<p class="muted" style="margin:0">' + (listed.length ? 'Every nursing home ' + where + ' is excluded.' : 'CMS lists no other nursing home ' + where + '.') + '</p>' + listHtml + '<div id="peertrend" class="peertrend"></div>' + srcHtml; labelCells(el); wirePeers(ccn); peerTrend(ccn, [], where, mode); chowPerformance([], where); return; }
    h += '<div class="scroll"><table class="cards"><thead><tr><th>Measure</th><th class="n">This facility</th><th class="n">Nearby median</th><th class="n">Rank</th><th>Position</th></tr></thead><tbody>' + PEER_METRICS.map(function (c) {
      var isOcc = c[1] === 'occ', mine = pval(me, c[1]), vals = peers.map(function (p) { return pval(p.r, c[1]); }).filter(function (v) { return v != null && (!isOcc || raw || Rollup.occupancyUsable(v)); });
      var better = vals.filter(function (v) { return c[3] > 0 ? v > mine : v < mine; }).length, n = vals.length + 1;
      var unusable = isOcc && mine != null && !Rollup.occupancyUsable(mine);
      var rankTxt = mine == null || !vals.length ? NA : unusable ? '<span class="na">Not ranked</span>' : (better + 1) + ' of ' + n;
      var pos = mine == null || !vals.length ? '' : unusable ? '<span class="chip warn" data-tip="CMS reports more residents than certified beds here, so the figure is not a usable occupancy and is not ranked.">Above 100%: not comparable</span>' : better === 0 ? '<span class="chip good">Best nearby</span>' : better + 1 <= n / 2 ? '<span class="chip">Top half</span>' : better + 1 === n ? '<span class="chip warn">Lowest nearby</span>' : '<span class="chip">Bottom half</span>';
      return '<tr><td>' + c[0] + (c[3] < 0 ? ' <span class="muted small">(lower is better)</span>' : '') + '</td><td class="n strong">' + show(mine, c) + '</td><td class="n">' + show(median(vals), c) + '</td><td class="n">' + rankTxt + '</td><td>' + pos + '</td></tr>';
    }).join('') + '</tbody></table></div>' + listHtml +
      '<div id="peertrend" class="peertrend"><p class="muted small" style="margin:14px 0 0">Loading occupancy history…</p></div>' +
      '<div class="noprint" style="margin-top:14px"><div class="controls" style="margin:0"><button id="peermapbtn">' + (S.peerMap ? 'Hide map' : 'Show map') + '</button>' + mapLegend(true) + '</div><div id="peermap" class="pmap"></div></div>' + srcHtml;
    el.innerHTML = h;
    labelCells(el);
    wirePeers(ccn);
    peerTrend(ccn, peers.map(function (p) { return p.r[0]; }), where, mode);
    chowPerformance(peers.map(function (p) { return p.r[0]; }), where);
    var mb = document.getElementById('peermapbtn'), drawMap = function () { showMap(document.getElementById('peermap'), [me].concat(peers.map(function (p) { return p.r; })), { subject: ccn }); };
    mb.addEventListener('click', function () { S.peerMap = !S.peerMap; drawPeers(ccn); });
    if (S.peerMap) drawMap();
  }
  /* Occupancy over time for the facility and for the market currently selected in the Nearby section. */
  function peerTrend(ccn, peerCcns, where, mode) {
    var box = document.getElementById('peertrend');
    if (!box) return;
    getOcc().then(function (O) {
      if (!document.getElementById('peertrend') || S.peerShown !== ccn) return;
      var pos = posOf(), k = pos[ccn], n = O.periods.length;
      if (k == null || !n) { box.innerHTML = ''; return; }
      var labels = O.periods.map(qLabel), mkt = peerCcns.map(function (c) { return pos[c]; }).filter(function (v) { return v != null; });
      var res = O.r[k], beds = O.b[k], hrs = O.h[k], occ = res.map(function (v, i) { return v != null && beds[i] ? v / beds[i] : null; });
      /* Facilities that were in this area and have since left CMS's list. Adding them shows the market as it
         was in each quarter instead of today's competitors traced back. */
      var me = S.index[k], miles = S.peerMiles || 15;
      var gone = (O.x || []).filter(function (x) {
        if (mode === 'county') return x[3] === me[IX.state] && x[4] === me[IX.county];
        if (me[IX.lat] == null || x[5] == null) return false;
        return milesBetween([me[IX.lat], me[IX.lon]], [x[5], x[6]]) <= (mode === 'custom' ? miles : +mode);
      });
      var hist = !!S.peerHist && gone.length > 0, adj = !S.peerRaw;
      var M = O.periods.map(function (p, i) { return marketAt(O, mkt, i, adj, hist ? gone : null); }), mocc = M.map(function (m) { return m.occ; });
      var last = -1; occ.forEach(function (v, i) { if (v != null) last = i; });
      if (last < 0) { box.innerHTML = '<h3 class="subh">Occupancy over time</h3><p class="muted" style="margin:0">CMS has not published a census for this facility in any quarter on file.</p>'; return; }
      var first = occ.findIndex(function (v) { return v != null; });
      var yearAgo = -1; O.periods.forEach(function (p, i) { if (p[0].slice(5) === O.periods[last][0].slice(5) && +p[0].slice(0, 4) === +O.periods[last][0].slice(0, 4) - 1) yearAgo = i; });
      var prior = last - 1 >= 0 && occ[last - 1] != null ? last - 1 : -1;
      var pick = [['Latest quarter', last], ['Prior quarter', prior], ['Year earlier', yearAgo >= 0 && occ[yearAgo] != null ? yearAgo : -1], ['Earliest on file', first !== last ? first : -1]].filter(function (x) { return x[1] >= 0; });
      var row = function (lab, i) {
        return '<tr><td>' + lab + '</td><td>' + labels[i] + (rebuilt[i] ? ' <span class="chip tiny" data-tip="CMS did not publish this quarter in its monthly files. The census is the average of CMS\'s daily staffing records for the quarter, which reproduces the published figure to one decimal for 99.96% of facilities in a quarter where both exist.">rebuilt</span>' : '') + '</td><td class="n">' + fmt(res[i], 1) + '</td><td class="n">' + fmt(beds[i], 0) + '</td><td class="n strong">' + (occ[i] == null ? NA : fmt(occ[i] * 100, 1) + '%' + (Rollup.occupancyUsable(occ[i]) ? '' : ' <span class="chip tiny warn">Over 100%</span>')) + '</td><td class="n">' + (mocc[i] == null ? NA : fmt(mocc[i] * 100, 1) + '%') + '</td><td class="n">' + (Rollup.occupancyUsable(occ[i]) ? ptsTxt(pts(occ[i], mocc[i])) : '<span class="na">Not compared</span>') + '</td><td class="n">' + (M[i].n || '') + (M[i].leftOut ? '<div class="muted small">' + M[i].leftOut + ' over 100% left out</div>' : '') + '</td></tr>';
      };
      var head = '<thead><tr><th></th><th>Quarter</th><th class="n">Avg residents</th><th class="n">Certified beds</th><th class="n">Occupancy</th><th class="n">Market occupancy</th><th class="n">Facility vs market</th><th class="n">Market facilities</th></tr></thead>';
      /* What moved occupancy: the census, or the number of certified beds */
      var base = yearAgo >= 0 && occ[yearAgo] != null ? yearAgo : first, why = '';
      if (base !== last && occ[base] != null && !(Rollup.occupancyUsable(occ[last]) && Rollup.occupancyUsable(occ[base]))) {
        why = '<p style="margin:10px 0 0"><span class="chip warn">Above 100%</span> CMS reports more residents than certified beds for this facility (' + fmt(occ[base] * 100, 1) + '% in ' + labels[base] + ', ' + fmt(occ[last] * 100, 1) + '% in ' + labels[last] + '). That is not a usable occupancy, so no change is drawn from it. The census went from ' + fmt(res[base], 1) + ' to ' + fmt(res[last], 1) + ' residents on ' + fmt(beds[base], 0) + ' and ' + fmt(beds[last], 0) + ' certified beds.</p>';
      } else if (base !== last && occ[base] != null) {
        var total = pts(occ[last], occ[base]), census = (res[last] - res[base]) / beds[base] * 100, cap = total - census;
        why = '<p style="margin:10px 0 0">Since ' + labels[base] + ', occupancy moved ' + ptsTxt(total) + ' (from ' + fmt(occ[base] * 100, 1) + '% to ' + fmt(occ[last] * 100, 1) + '%). ' +
          (beds[last] === beds[base] ? 'Certified beds were unchanged at ' + fmt(beds[last], 0) + ', so the whole change came from the census, which went from ' + fmt(res[base], 1) + ' to ' + fmt(res[last], 1) + ' residents.' :
            'The census went from ' + fmt(res[base], 1) + ' to ' + fmt(res[last], 1) + ' residents, which accounts for ' + ptsTxt(census) + '. Certified beds went from ' + fmt(beds[base], 0) + ' to ' + fmt(beds[last], 0) + ', which accounts for the other ' + ptsTxt(cap) + '.') +
          (mocc[last] != null && mocc[base] != null ? ' Over the same period the market moved ' + ptsTxt(pts(mocc[last], mocc[base])) + ' (from ' + fmt(mocc[base] * 100, 1) + '% to ' + fmt(mocc[last] * 100, 1) + '%).' : '') + '</p>';
      }
      var bedChanges = [];
      for (var i = 1; i < n; i++) if (beds[i] != null && beds[i - 1] != null && beds[i] !== beds[i - 1]) bedChanges.push(labels[i] + ': ' + fmt(beds[i - 1], 0) + ' to ' + fmt(beds[i], 0));
      var gapQ = false; for (var j = 1; j < n; j++) { var a = new Date(O.periods[j - 1][0]), b = new Date(O.periods[j][0]); if ((b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() > 3) gapQ = true; }
      var srcNote = O.sources || {}, rebuilt = O.periods.map(function (p) { return srcNote[p[0]] === 'pbj'; });
      var bedLater = O.periods.map(function (p, i) { return !(O.bd || [])[i]; });
      var goneNow = hist ? gone.filter(function (x) { return x[7].some(function (v) { return v != null; }); }) : [];
      box.innerHTML = '<h3 class="subh">Occupancy over time <span class="muted" style="font-weight:400">· this facility against the market ' + where + '</span></h3>' +
        (gone.length ? '<div class="controls noprint" style="margin:0 0 10px"><label class="cb"><input type="checkbox" id="peerhist"' + (hist ? ' checked' : '') + '> Show the market as it was each quarter, including ' + gone.length + (gone.length === 1 ? ' facility that has' : ' facilities that have') + ' since left CMS\'s list</label></div>' : '') +
        dualChart('Occupancy (Certified Beds) by quarter', labels, occ, mocc, 'This facility', mkt.length ? 'Market' : 'Market (none selected)') +
        '<div class="rgrid three" style="margin-top:10px">' + trendChart('Average residents per day', O.periods.map(function (p) { return p[0]; }), res, 1, '', labels) + trendChart('Certified beds', O.periods.map(function (p) { return p[0]; }), beds, 0, '', labels) + trendChart('Nurse hours per resident day', O.periods.map(function (p) { return p[0]; }), hrs, 2, '', labels) + '</div>' + why +
        (bedChanges.length ? '<p class="small" style="margin:8px 0 0"><b>Certified bed changes:</b> ' + esc(bedChanges.join('; ')) + '.</p>' : '') +
        (occ.some(function (v) { return v != null && v > 1; }) ? '<p class="small" style="margin:8px 0 0"><b>Occupancy above 100%:</b> the certified bed count here is the one on file for that quarter, so timing between the census and the bed count does not explain it. CMS does not say why. Possible reasons include residents in beds that are not Medicare or Medicaid certified, as at some continuing care retirement communities, or a reporting error. Treat these quarters as not usable and confirm census and licensed beds with the operator.</p>' : '') +
        '<div class="scroll" style="margin-top:10px"><table class="cards">' + head + '<tbody>' + pick.map(function (x) { return row(x[0], x[1]); }).join('') + '</tbody></table></div>' +
        '<details style="margin-top:8px" class="printopen"><summary class="small">Show all ' + n + ' quarters</summary><div class="scroll" style="margin-top:8px"><table class="cards">' + head + '<tbody>' + O.periods.map(function (p, i) { return i; }).reverse().map(function (i) { return row('', i); }).join('') + '</tbody></table></div></details>' +
        (goneNow.length ? '<p class="small" style="margin:8px 0 0"><b>Included because they were operating then:</b> ' + esc(goneNow.map(function (x) { var li = -1; x[7].forEach(function (v, i) { if (v != null) li = i; }); return x[1] + ' (' + x[2] + ', last reported ' + labels[li] + ')'; }).join('; ')) + '.</p>' : '') +
        '<p class="src" style="margin-top:10px">CMS reports average residents per day once a quarter, from resident assessments, and repeats it in each monthly release until the next quarter is published; the latest quarter on file is ' + labels[n - 1] + '. <b>Certified beds are dated to the quarter</b>: each quarter uses the bed count from a monthly release inside that quarter, so census and beds describe the same period' + (bedLater.some(Boolean) ? ' (for ' + labels.filter(function (l, i) { return bedLater[i]; }).join(' and ') + ', before the monthly history on file, the count CMS reported with the census is used)' : '') + '. The headline occupancy at the top of the page uses today\'s bed count, so it can differ from the latest quarter here when beds changed since. ' +
        (hist ? 'The market line is the market as it was: today\'s competitors plus the facilities listed above that have since left CMS\'s list, each counted in the quarters it reported.' : 'The market line traces today\'s competitors back through time' + (gone.length ? '; tick the box above to add facilities that were operating then and have since left' : '') + '.') +
        ' A facility reporting more residents than certified beds in a quarter is ' + (adj ? 'left out of the market for that quarter' : 'included because you chose to include them') + '.' +
        (rebuilt.some(Boolean) ? ' CMS did not publish ' + labels.filter(function (l, i) { return rebuilt[i]; }).join(' or ') + ' in its monthly files, so that quarter is rebuilt from CMS\'s daily staffing records.' : '') + (gapQ ? ' The line skips any quarter that is still missing.' : '') + ' Sources: CMS Provider Information monthly releases and archives; CMS Payroll Based Journal daily staffing.</p>';
      labelCells(box);
      var ph = document.getElementById('peerhist');
      if (ph) ph.addEventListener('change', function () { S.peerHist = ph.checked; drawPeers(ccn); });
    }).catch(function () { var b = document.getElementById('peertrend'); if (b) b.innerHTML = '<p class="muted small" style="margin:14px 0 0">Occupancy history could not be loaded.</p>'; });
  }
  function wirePeers(ccn) {
    S.peerShown = ccn;
    Array.prototype.forEach.call(document.querySelectorAll('#peers [data-peer]'), function (b) {
      b.addEventListener('click', function () { S.peerMode = b.dataset.peer; drawPeers(ccn); });
    });
    var mi = document.getElementById('peermi'), go = document.getElementById('peermigo');
    var apply = function () { var v = Math.round(+mi.value); if (!(v >= 1)) return; S.peerMiles = Math.min(200, v); S.peerMode = 'custom'; drawPeers(ccn); };
    if (go) go.addEventListener('click', apply);
    if (mi) mi.addEventListener('keydown', function (e) { if (e.key === 'Enter') apply(); });
    var pr = document.getElementById('peerraw');
    if (pr) pr.addEventListener('change', function () { S.peerRaw = pr.checked; drawPeers(ccn); });
    var rs = document.getElementById('peerreset');
    if (rs) rs.addEventListener('click', function () { S.peerExcl[ccn] = {}; drawPeers(ccn); });
    Array.prototype.forEach.call(document.querySelectorAll('#peers [data-excl]'), function (cb) {
      cb.addEventListener('change', function () { if (cb.checked) delete S.peerExcl[ccn][cb.dataset.excl]; else S.peerExcl[ccn][cb.dataset.excl] = 1; drawPeers(ccn); });
    });
  }

  /* ---------- Portfolio trend and lender narrative table ---------- */
  var HEAVY = 400;   // above this many facilities, per-facility detail loads only on request
  function portfolioTrend(fs, title) {
    var dates = null;
    fs.forEach(function (f) { if (f.history && (!dates || f.history.dates.length > dates.length)) dates = f.history.dates; });
    if (!dates || dates.length < 2) return { html: '<p class="muted" style="margin:0">Release history is not available.</p>', wire: function () {} };
    var at = function (f, key, d) { var i = f.history ? f.history.dates.indexOf(d) : -1; return i === -1 ? null : f.history[key][i]; };
    var series = function (fn) { return dates.map(function (d) { return fn(fs.map(function (f) { return { o: at(f, 'overall', d), h: at(f, 'health', d), s: at(f, 'staffing', d), q: at(f, 'qm', d), sff: at(f, 'sff', d), ab: at(f, 'abuse', d), ij: at(f, 'ij', d), harm: at(f, 'harm', d) }; })); }); };
    var avgOf = function (k) { return function (rows) { var v = rows.map(function (r) { return r[k]; }).filter(function (x) { return x != null; }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) / v.length : null; }; };
    var sumOf = function (k) { return function (rows) { var v = rows.map(function (r) { return r[k]; }).filter(function (x) { return x != null; }); return v.length ? v.reduce(function (a, b) { return a + b; }, 0) : null; }; };
    var count = function (test) { return function (rows) { var v = rows.filter(function (r) { return r.o != null || r.sff != null; }); return v.length ? v.filter(test).length : null; }; };
    var M = [['Average overall rating', series(avgOf('o')), 2, 'star', 'overall'], ['Average health inspection rating', series(avgOf('h')), 2, 'star', 'health'], ['Average staffing rating', series(avgOf('s')), 2, 'star', 'staffing'], ['Average quality measure rating', series(avgOf('q')), 2, 'star', 'qm'],
      ['Facilities at 1 star overall', series(count(function (r) { return r.o === 1; })), 0, 'status', 'overall', function (v) { return v === 1; }], ['Special Focus Facilities', series(count(function (r) { return r.sff === 2; })), 0, 'status', 'sff', function (v) { return v === 2; }, 'bad'],
      ['SFF candidates', series(count(function (r) { return r.sff === 1; })), 0, 'status', 'sff', function (v) { return v === 1; }], ['Facilities with the abuse icon', series(count(function (r) { return !!r.ab; })), 0, 'status', 'abuse', function (v) { return !!v; }, 'bad'],
      ['Immediate jeopardy citations', series(sumOf('ij')), 0, 'count', 'ij'], ['Actual harm citations', series(sumOf('harm')), 0, 'count', 'harm']];
    var defs = M.map(function (m) { return { label: m[0], values: m[1], dec: m[2], kind: m[3], key: m[4], test: m[5], chip: m[6], offWord: m[4] === 'abuse' ? 'Icon removed ' : m[4] === 'overall' ? 'Rating changed ' : null }; });
    var inRel = dates.map(function (d) { return fs.filter(function (f) { return at(f, 'overall', d) != null || at(f, 'sff', d) != null; }).length; });
    var first = function (v) { for (var i = 0; i < v.length; i++) if (v[i] != null) return v[i]; return null; };
    return { wire: function () { trendDrill(fs, dates, defs, title); }, html: '<p class="muted small noprint" style="margin:0 0 10px">Select any point on a chart to see the facilities behind it, or select Details for the full history.</p>' +
      '<div class="rgrid four">' + M.map(function (m, k) { return '<div class="drillcard" data-m="' + k + '">' + trendChart(m[0], dates, m[1], m[2]) + '<button class="drillbtn noprint" aria-label="Details for ' + esc(m[0]) + '">Details</button></div>'; }).join('') + '</div>' +
      '<div id="pdrill" class="drill" hidden></div>' +
      '<details style="margin-top:12px"><summary class="small">View as a table</summary><div class="scroll" style="margin-top:8px"><table class="cards"><thead><tr><th>Measure</th><th class="n">' + monthLabel(dates[0]) + '</th><th class="n">' + monthLabel(dates[dates.length - 1]) + '</th><th class="n">Change</th></tr></thead><tbody>' +
      M.map(function (m) {
        var a = first(m[1]), b = m[1][m[1].length - 1], d = a == null || b == null ? null : b - a;
        return '<tr><td>' + m[0] + '</td><td class="n">' + fmt(a, m[2]) + '</td><td class="n">' + fmt(b, m[2]) + '</td><td class="n">' + (d == null ? NA : (d > 0 ? '+' : d < 0 ? '−' : '') + fmt(Math.abs(d), m[2])) + '</td></tr>';
      }).join('') + '</tbody></table></div></details>' +
      '<p class="src">Covers the facilities in this portfolio today, across ' + dates.length + ' CMS releases. Citation counts are CMS\'s totals for the three most recent inspection cycles at each release. ' +
      (Math.min.apply(null, inRel) < fs.length ? 'Not every facility appears in every release: ' + inRel[0] + ' of ' + fs.length + ' were in the ' + monthLabel(dates[0]) + ' release. ' : '') + 'Source: CMS Provider Information and Health Deficiencies archives.</p>' };
  }
  /* ---------- Trend drill-down: the facilities behind each point on a portfolio trend chart ---------- */
  /* Periods during which a facility held a status. `vals` runs oldest to newest; null means the
     facility was not in that release, which ends a period without counting as coming off. */
  function statusRuns(dates, vals, test) {
    var runs = [], cur = null;
    for (var i = 0; i < dates.length; i++) {
      var v = vals[i], on = v != null && test(v);
      if (on) { if (!cur) cur = { from: i, to: i }; else cur.to = i; }
      else if (cur) { cur.off = v == null ? null : i; cur.next = v; runs.push(cur); cur = null; }
    }
    if (cur) { cur.current = true; runs.push(cur); }
    return runs;
  }
  function runText(dates, r) {
    return (r.from === 0 ? 'on or before ' : '') + monthLabel(dates[r.from]) + (r.current ? ' to present' : ' to ' + monthLabel(dates[r.to]));
  }
  function trendDrill(fs, dates, M, title) {
    var panel = document.getElementById('pdrill'), sel = null, view = 'month';
    var nm = function (f) { return f.name.length >= 50 && f.legal_name ? f.legal_name : f.name; };
    var val = function (f, key, i) { var k = f.history ? f.history.dates.indexOf(dates[i]) : -1; return k === -1 ? null : f.history[key][k]; };
    var link = function (f) { return '<a class="fname" href="#/f/' + esc(f.ccn) + '">' + esc(nm(f)) + '</a><div class="muted small">' + esc(f.ccn) + ' · ' + esc(f.city) + ', ' + esc(f.state) + '</div>'; };
    var SFFN = ['None', 'SFF candidate', 'SFF'];
    function monthRows(m, i) {
      if (m.kind === 'status') return fs.filter(function (f) { var v = val(f, m.key, i); return v != null && m.test(v); });
      if (m.kind === 'count') return fs.filter(function (f) { return val(f, m.key, i) > 0; }).sort(function (a, b) { return val(b, m.key, i) - val(a, m.key, i) || nm(a).localeCompare(nm(b)); });
      return fs.filter(function (f) { return val(f, m.key, i) != null; }).sort(function (a, b) { return val(a, m.key, i) - val(b, m.key, i) || nm(a).localeCompare(nm(b)); });
    }
    function timeline(m) {
      var out = [];
      fs.forEach(function (f) {
        if (!f.history) return;
        statusRuns(dates, dates.map(function (d, i) { return val(f, m.key, i); }), m.test).forEach(function (r) { out.push({ f: f, r: r }); });
      });
      return out.sort(function (a, b) { return (b.r.current ? 1 : 0) - (a.r.current ? 1 : 0) || b.r.to - a.r.to || nm(a.f).localeCompare(nm(b.f)); });
    }
    var after = function (m, r) {
      if (r.current) return 'Current';
      if (r.off == null) return 'Not in the next CMS release';
      return m.key === 'sff' ? (r.next === 0 ? 'Came off ' : 'Became ' + SFFN[r.next] + ' ') + monthLabel(dates[r.off]) : (m.offWord || 'Ended ') + monthLabel(dates[r.off]);
    };
    function draw() {
      if (!sel) { panel.hidden = true; panel.innerHTML = ''; return; }
      var m = M[sel.m], i = sel.i, rows = monthRows(m, i), hasTl = m.kind === 'status';
      if (!hasTl) view = 'month';
      var head = '<div class="drillhead"><div><h2 style="margin:0">' + esc(m.label) + '</h2><div class="muted small">' + (view === 'timeline' ? 'Every period since ' + monthLabel(dates[0]) + ', for the facilities in this portfolio today' : 'CMS release of ' + monthLabel(dates[i]) + ' · chart value ' + (m.values[i] == null ? 'not available' : fmt(m.values[i], m.dec))) + '</div></div>' +
        '<div class="controls noprint" style="margin:0">' + (hasTl ? '<button data-view="month" class="' + (view === 'month' ? 'primary' : '') + '">One month</button><button data-view="timeline" class="' + (view === 'timeline' ? 'primary' : '') + '">Timeline</button>' : '') +
        (view === 'month' ? '<button id="dprev" aria-label="Previous release"' + (i === 0 ? ' disabled' : '') + '>←</button><select id="dsel" aria-label="CMS release">' + dates.map(function (d, k) { return '<option value="' + k + '"' + (k === i ? ' selected' : '') + '>' + monthLabel(d) + '</option>'; }).join('') + '</select><button id="dnext" aria-label="Next release"' + (i === dates.length - 1 ? ' disabled' : '') + '>→</button>' : '') +
        '<button id="dxlsx">Download Excel</button><button id="dclose">Close</button></div></div>';
      var body;
      if (view === 'timeline') {
        var tl = timeline(m);
        body = tl.length ? '<div class="scroll tall"><table class="cards"><thead><tr><th>Facility</th><th>From</th><th>Through</th><th>What happened next</th><th class="n">Releases</th></tr></thead><tbody>' + tl.map(function (x) {
          return '<tr><td>' + link(x.f) + '</td><td>' + (x.r.from === 0 ? 'On or before ' : '') + monthLabel(dates[x.r.from]) + '</td><td>' + (x.r.current ? 'Present' : monthLabel(dates[x.r.to])) + '</td><td>' + (x.r.current ? '<span class="chip ' + (m.chip || 'warn') + '">Current</span>' : esc(after(m, x.r))) + '</td><td class="n">' + (x.r.to - x.r.from + 1) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted" style="margin:0">No facility in this portfolio has been in this group in any release since ' + monthLabel(dates[0]) + '.</p>';
      } else if (m.kind === 'status') {
        body = rows.length ? '<p class="small strong" style="margin:0 0 6px">' + rows.length + (rows.length === 1 ? ' facility' : ' facilities') + '</p><div class="scroll tall"><table class="cards"><thead><tr><th>Facility</th><th>In this group</th><th>What happened next</th></tr></thead><tbody>' + rows.map(function (f) {
          var r = statusRuns(dates, dates.map(function (d, k) { return val(f, m.key, k); }), m.test).filter(function (x) { return x.from <= i && x.to >= i; })[0];
          return '<tr><td>' + link(f) + '</td><td>' + esc(runText(dates, r)) + '</td><td>' + esc(after(m, r)) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted" style="margin:0">None in the ' + monthLabel(dates[i]) + ' release.</p>';
      } else if (m.kind === 'count') {
        body = rows.length ? '<p class="small strong" style="margin:0 0 6px">' + rows.length + (rows.length === 1 ? ' facility' : ' facilities') + ' with citations</p><div class="scroll tall"><table class="cards"><thead><tr><th>Facility</th><th class="n">Citations</th><th class="n">Change from prior release</th></tr></thead><tbody>' + rows.map(function (f) {
          var v = val(f, m.key, i), p = i > 0 ? val(f, m.key, i - 1) : null, d = p == null ? null : v - p;
          return '<tr><td>' + link(f) + '</td><td class="n strong">' + v + '</td><td class="n">' + (d == null ? '' : d === 0 ? '<span class="muted">No change</span>' : (d > 0 ? '+' : '−') + Math.abs(d)) + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted" style="margin:0">No facility had these citations in the ' + monthLabel(dates[i]) + ' release.</p>';
      } else {
        var missing = fs.length - rows.length;
        body = rows.length ? '<p class="small strong" style="margin:0 0 6px">' + rows.length + ' rated' + (missing ? ' · ' + missing + ' not rated or not in this release' : '') + '</p><div class="scroll tall"><table class="cards"><thead><tr><th>Facility</th><th class="n">Rating</th><th class="n">Change from prior release</th></tr></thead><tbody>' + rows.map(function (f) {
          var v = val(f, m.key, i), p = i > 0 ? val(f, m.key, i - 1) : null, d = p == null ? null : v - p;
          return '<tr><td>' + link(f) + '</td><td class="n">' + stars(v) + '</td><td class="n">' + (d == null ? '' : d === 0 ? '<span class="muted">No change</span>' : '<span class="dir ' + (d > 0 ? 'good' : 'bad') + '">' + (d > 0 ? '▲ +' : '▼ −') + Math.abs(d) + '</span>') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted" style="margin:0">No facility was rated in the ' + monthLabel(dates[i]) + ' release.</p>';
      }
      panel.hidden = false;
      panel.innerHTML = head + body + '<p class="src">Dates are CMS monthly releases, not exact dates. History starts with the ' + monthLabel(dates[0]) + ' release, and CMS skipped some months, so a change shows at the next release available. Covers the facilities in this portfolio today.</p>';
      labelCells(panel);
      Array.prototype.forEach.call(document.querySelectorAll('#pdetail .hc-hit.sel'), function (r) { r.classList.remove('sel'); });
      var card = document.querySelector('#pdetail [data-m="' + sel.m + '"]');
      if (card && view === 'month') { var hit = card.querySelectorAll('.hc-hit')[i]; if (hit) hit.classList.add('sel'); }
      Array.prototype.forEach.call(document.querySelectorAll('#pdetail [data-m]'), function (c) { c.classList.toggle('on', +c.dataset.m === sel.m); });
      Array.prototype.forEach.call(panel.querySelectorAll('[data-view]'), function (b) { b.addEventListener('click', function () { view = b.dataset.view; draw(); }); });
      var go = function (k) { sel.i = Math.max(0, Math.min(dates.length - 1, k)); draw(); };
      if (view === 'month') {
        document.getElementById('dprev').addEventListener('click', function () { go(sel.i - 1); document.getElementById('dprev').focus(); });
        document.getElementById('dnext').addEventListener('click', function () { go(sel.i + 1); document.getElementById('dnext').focus(); });
        document.getElementById('dsel').addEventListener('change', function () { go(+this.value); });
      }
      document.getElementById('dclose').addEventListener('click', function () { sel = null; draw(); Array.prototype.forEach.call(document.querySelectorAll('#pdetail .hc-hit.sel, #pdetail [data-m].on'), function (r) { r.classList.remove('sel'); r.classList.remove('on'); }); });
      document.getElementById('dxlsx').addEventListener('click', function () {
        var sheets = [], cell = function (f, k) { var v = val(f, m.key, k); return v == null ? '' : m.kind === 'status' ? (m.test(v) ? 'Yes' : '') : v; };
        if (hasTl) sheets.push({ name: 'Timeline', title: title + ': ' + m.label + ', every period since ' + monthLabel(dates[0]),
          columns: [{ header: 'CCN', width: 9 }, { header: 'Facility', width: 44 }, { header: 'City', width: 18 }, { header: 'State', width: 7 }, { header: 'From (CMS release)', width: 22 }, { header: 'Through (CMS release)', width: 20 }, { header: 'What happened next', width: 30 }, { header: 'Releases', width: 10, fmt: '0' }],
          rows: timeline(m).map(function (x) { return [x.f.ccn, nm(x.f), x.f.city, x.f.state, (x.r.from === 0 ? 'On or before ' : '') + monthLabel(dates[x.r.from]), x.r.current ? 'Present' : monthLabel(dates[x.r.to]), after(m, x.r), x.r.to - x.r.from + 1]; }) });
        sheets.push({ name: 'By release', title: title + ': ' + m.label + ' by CMS release' + (m.kind === 'status' ? ' (Yes = in this group)' : m.kind === 'count' ? ' (citations in the three most recent inspection cycles)' : ' (stars)'),
          columns: [{ header: 'CCN', width: 9 }, { header: 'Facility', width: 44 }, { header: 'State', width: 7 }].concat(dates.map(function (d) { return { header: monthLabel(d), width: 10, fmt: '0' }; })),
          rows: fs.map(function (f) { return [f.ccn, nm(f), f.state].concat(dates.map(function (d, k) { return cell(f, k); })); }) });
        exportXlsx(fileSafe(title) + '_' + fileSafe(m.label) + '_history_' + S.manifest.processing_date + '.xlsx', sheets, this);
      });
    }
    Array.prototype.forEach.call(document.querySelectorAll('#pdetail [data-m]'), function (card) {
      var mi = +card.dataset.m;
      Array.prototype.forEach.call(card.querySelectorAll('.hc-hit'), function (r, k) {
        r.addEventListener('click', function () { sel = { m: mi, i: k }; view = 'month'; draw(); panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); });
      });
      card.querySelector('.drillbtn').addEventListener('click', function () {
        sel = { m: mi, i: dates.length - 1 }; view = M[mi].kind === 'status' ? 'timeline' : 'month'; draw(); panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    });
  }

  /* Occupancy by quarter for a group of facilities: total residents over total certified beds. */
  function portfolioOccupancy(rows) {
    getOcc().then(function (O) {
      var box = document.getElementById('pocc');
      if (!box || !O.periods.length) return;
      var pos = posOf(), ks = rows.map(function (r) { return pos[r[0]]; }).filter(function (v) { return v != null; }), labels = O.periods.map(qLabel), dates = O.periods.map(function (p) { return p[0]; });
      var M = O.periods.map(function (p, i) { return marketAt(O, ks, i); });
      if (!M.some(function (m) { return m.occ != null; })) return;
      var last = M.length - 1, first = M.findIndex(function (m) { return m.occ != null; });
      box.innerHTML = '<h3 class="subh">Occupancy by quarter</h3><div class="rgrid three">' +
        trendChart('Occupancy (Certified Beds)', dates, M.map(function (m) { return m.occ == null ? null : m.occ * 100; }), 1, '%', labels) +
        trendChart('Average residents per day', dates, M.map(function (m) { return m.n ? m.res : null; }), 0, '', labels) +
        trendChart('Certified beds', dates, M.map(function (m) { return m.n ? m.beds : null; }), 0, '', labels) + '</div>' +
        '<p class="src" style="margin-top:8px">Total residents divided by total certified beds for the facilities in this list today, by the quarter CMS reports the census for. ' + (M[first].n !== M[last].n ? M[first].n + ' of them reported in ' + labels[first] + ' and ' + M[last].n + ' in ' + labels[last] + ', so part of any change in the totals is a change in which facilities reported. ' : '') + (function () { var over = ks.filter(function (k) { var r = O.r[k][last], b = O.b[k][last]; return r != null && b && r / b > 1; }).length; return over ? over + (over === 1 ? ' facility reports' : ' facilities report') + ' more residents than certified beds in ' + labels[last] + '; the totals include them as reported. ' : ''; })() + 'Source: CMS Provider Information monthly releases and archives.</p>';
    }).catch(function () {});
  }
  function wirePortfolioDetail(rows, title) {
    var box = document.getElementById('pdetail');
    if (!box) return;
    var run = function () {
      box.innerHTML = '<p class="muted" style="margin:0">Loading ' + rows.length + ' facility files…</p>';
      loadFacilities(rows.map(function (r) { return r[0]; })).then(function (fs) {
        var trend = portfolioTrend(fs, title || 'Portfolio');
        box.innerHTML = trend.html + '<div id="pocc"></div>';
        portfolioOccupancy(rows);
        trend.wire();
      });
    };
    if (rows.length <= HEAVY) run();
    else {
      box.innerHTML = '<div class="controls" style="margin:0"><button id="pdload">Load trend</button><span class="muted small">Reads ' + rows.length + ' facility files, which can take a moment.</span></div>';
      document.getElementById('pdload').addEventListener('click', run);
    }
  }

  /* ---------- Owner track record ---------- */
  function ownerTrack(rows, sinceBy) {
    var box = document.getElementById('otrack');
    if (!box) return;
    var run = function () {
      box.innerHTML = '<p class="muted" style="margin:0">Loading ' + rows.length + ' facility files…</p>';
      loadFacilities(rows.map(function (r) { return r[0]; })).then(function (fs) {
        var out = fs.filter(function (f) { return f.history && f.history.dates.length > 1; }).map(function (f) {
          var H = f.history, since = sinceBy[f.ccn] || '', base = 0, known = false;
          if (since && since > H.dates[0]) { known = true; for (var i = 0; i < H.dates.length; i++) if (H.dates[i] <= since) base = i; }
          while (base < H.dates.length - 1 && H.overall[base] == null && H.health[base] == null) base++;
          var last = H.dates.length - 1;
          return { f: f, since: since, known: known, from: H.dates[base], o0: H.overall[base], o1: H.overall[last], h0: H.health[base], h1: H.health[last], ij0: H.ij[base], ij1: H.ij[last] };
        });
        var tally = function (list) { var t = { up: 0, same: 0, down: 0, n: 0 }; list.forEach(function (x) { if (x.o0 == null || x.o1 == null) return; t.n++; if (x.o1 > x.o0) t.up++; else if (x.o1 < x.o0) t.down++; else t.same++; }); return t; };
        var kn = out.filter(function (x) { return x.known; }), old = out.filter(function (x) { return !x.known; });
        var line = function (t, lead) { return t.n ? '<p style="margin:0 0 8px">' + lead + ' <b>' + t.up + '</b> improved, <b>' + t.same + '</b> unchanged, and <b>' + t.down + '</b> declined in overall rating.</p>' : ''; };
        var first = out.length ? out.reduce(function (a, x) { return x.f.history.dates[0] < a ? x.f.history.dates[0] : a; }, '9999') : '';
        var delta = function (a, b) { if (a == null || b == null) return ''; var d = b - a; return d === 0 ? '<span class="muted">No change</span>' : '<span class="dir ' + (d > 0 ? 'good' : 'bad') + '">' + (d > 0 ? '▲ +' : '▼ −') + Math.abs(d) + '</span>'; };
        var st = function (v) { return v == null ? '<span class="na">NR</span>' : v; };
        out.sort(function (a, b) { return (b.known - a.known) || (b.since || '').localeCompare(a.since || '') || a.f.name.localeCompare(b.f.name); });
        box.innerHTML = line(tally(kn), 'Of the ' + tally(kn).n + ' rated ' + (tally(kn).n === 1 ? 'facility' : 'facilities') + ' this name became associated with after ' + monthLabel(first) + ',') +
          line(tally(old), 'Of the ' + tally(old).n + ' rated ' + (tally(old).n === 1 ? 'facility' : 'facilities') + ' with an earlier or unreported association date, measured from ' + monthLabel(first) + ',') +
          '<div class="scroll tall"><table class="cards"><thead><tr><th>Facility</th><th>Associated since</th><th>Measured from</th><th class="n">Overall then</th><th class="n">Overall now</th><th class="n">Change</th><th class="n">Health then</th><th class="n">Health now</th><th class="n">IJ cites then</th><th class="n">IJ cites now</th></tr></thead><tbody>' +
          out.map(function (x) {
            return '<tr><td><a class="fname" href="#/f/' + esc(x.f.ccn) + '">' + esc(x.f.name) + '</a><div class="muted small">' + esc(x.f.ccn) + ' · ' + esc(x.f.city) + ', ' + esc(x.f.state) + '</div></td><td>' + (x.since ? fdate(x.since) : '<span class="na">Not reported</span>') + '</td><td>' + monthLabel(x.from) + (x.known ? '' : ' <span class="muted small">(start of history)</span>') +
              '</td><td class="n">' + st(x.o0) + '</td><td class="n">' + st(x.o1) + '</td><td class="n">' + delta(x.o0, x.o1) + '</td><td class="n">' + st(x.h0) + '</td><td class="n">' + st(x.h1) + '</td><td class="n">' + st(x.ij0) + '</td><td class="n">' + st(x.ij1) + '</td></tr>';
          }).join('') + '</tbody></table></div>' +
          '<p class="src">Indicative only. "Then" is the last CMS release on or before the association date CMS reports for this name at the facility (the earliest date across its roles). Release history starts in ' + monthLabel(first) + ', so earlier associations are measured from that release. CMS association dates are self-reported and can be imprecise, and a rating change is not proof of what the owner or manager did. Immediate jeopardy counts cover the three most recent inspection cycles at each release.</p>';
        labelCells(box);
      });
    };
    if (rows.length <= HEAVY) run();
    else if (rows.length > 400) box.innerHTML = '<p class="muted" style="margin:0">This name is reported at ' + rows.length + ' facilities, which is too many to load here. Open a smaller set as a portfolio to see its trend.</p>';
    else {
      box.innerHTML = '<div class="controls" style="margin:0"><button id="otload">Load track record</button><span class="muted small">Reads ' + rows.length + ' facility files, which can take a moment.</span></div>';
      document.getElementById('otload').addEventListener('click', run);
    }
  }

  /* ---------- Ownership changes (CHOW) ---------- */
  function renderChow() {
    app.innerHTML = '<p class="muted">Loading ownership changes…</p>';
    if (!S.chow) S.chow = getJSON('data/chow.json');
    S.chow.then(function (C) {
      var map = byCcn(), T = S.lookups.risk.tiers, F = S.chowF = S.chowF || { state: '', q: '', month: '', chain: '', name: '', people: false };
      var all = C.items.map(function (x) { return { r: map[x[0]], date: x[1], names: x[2], total: x[3], src: x[4] || (x[1] ? 'est' : ''), buyer: x[5] || '', seller: x[6] || '', kind: x[7] || '' }; }).filter(function (x) { return x.r; });
      var states = {}, chains = {}, months = {}, chainTotal = {};
      all.forEach(function (x) {
        states[x.r[IX.state]] = (states[x.r[IX.state]] || 0) + 1;
        var c = x.r[IX.chain]; if (c) { chains[c] = chains[c] || { n: 0, id: x.r[IX.chainId] }; chains[c].n++; }
        if (x.date) months[x.date.slice(0, 7)] = (months[x.date.slice(0, 7)] || 0) + 1;
      });
      S.index.forEach(function (r) { if (r[IX.chain]) chainTotal[r[IX.chain]] = (chainTotal[r[IX.chain]] || 0) + 1; });
      var chainRows = Object.keys(chains).map(function (c) { return [c, chains[c].n, chains[c].id]; }).sort(function (a, b) { return b[1] - a[1] || a[0].localeCompare(b[0]); });
      var mk = Object.keys(months).sort(), mmax = Math.max.apply(null, mk.map(function (k) { return months[k]; }).concat([1]));
      var undated = all.filter(function (x) { return !x.date; }).length;
      var latest = all.reduce(function (a, x) { return x.date > a ? x.date : a; }, '');
      var nEst = all.filter(function (x) { return x.src === 'est'; }).length, nNone = all.filter(function (x) { return !x.date; }).length;
      var stateRows = Object.keys(states).map(function (k) { return [k, states[k]]; }).sort(function (a, b) { return b[1] - a[1] || a[0].localeCompare(b[0]); });
      var who = function (x, lim) {
        if (!x.names.length) return '<span class="na">Not reported</span>';
        return x.names.slice(0, lim).map(function (n) { return '<span class="nm"><a href="#/owner/' + encodeURIComponent(n[0]) + '">' + esc(n[0]) + '</a></span>'; }).join('') + (x.total > lim ? '<span class="nm muted">and ' + (x.total - lim) + ' more</span>' : '');
      };
      var pick = function (kind, value, label) { return '<button class="linkbtn" data-pick="' + kind + '" data-value="' + esc(value) + '">' + esc(label) + '</button>'; };
      var nameList = function () {
        var want = (F.nq || '').toLowerCase().split(/\s+/).filter(Boolean);
        var rows = C.names.filter(function (n) { return (F.people || want.length || n[1] === 'O') && want.every(function (t) { return n[0].toLowerCase().indexOf(t) !== -1; }); });
        return '<p class="muted small" style="margin:0 0 6px">' + rows.length.toLocaleString() + ' of ' + C.names.length.toLocaleString() + ' names' + (want.length ? ' match' : F.people ? '' : ' (companies)') + '</p>' + (rows.length ? '<div class="scroll tall chsum" style="max-height:330px"><table><thead><tr><th>Name on the ownership records</th><th>Type</th><th class="n">Changes</th></tr></thead><tbody>' + rows.map(function (n) {
          return '<tr><td>' + pick('name', n[0], n[0]) + '</td><td>' + (n[1] === 'O' ? 'Company' : 'Person') + '</td><td class="n strong">' + n[2] + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted" style="margin:0">No name on these ownership changes matches. A person or company appears here only if CMS lists them as taking a role on the change date at a facility CMS has flagged.</p>');
      };
      var chainList = function () {
        var want = (F.cq || '').toLowerCase().split(/\s+/).filter(Boolean);
        var rows = chainRows.filter(function (c) { return want.every(function (t) { return c[0].toLowerCase().indexOf(t) !== -1; }); });
        return rows.length ? '<div class="scroll tall chsum" style="max-height:330px"><table><thead><tr><th>Operator</th><th class="n">Changes</th><th class="n">Facilities it runs</th></tr></thead><tbody>' + rows.map(function (c) {
          return '<tr><td>' + pick('chain', c[0], c[0]) + '</td><td class="n strong">' + c[1] + '</td><td class="n">' + (chainTotal[c[0]] || '') + '</td></tr>';
        }).join('') + '</tbody></table></div>' : '<p class="muted" style="margin:0">' + (chainRows.length ? 'No operator on this list matches.' : 'None of these facilities is in a CMS chain.') + '</p>';
      };
      app.innerHTML = printHead('Ownership changes') + '<div class="phead"><div><h1>Ownership changes</h1><div class="sub">' + all.length + ' facilities CMS flags as having changed ownership in the last 12 months · CMS data as of ' + fdate(S.manifest.processing_date) + '</div></div>' +
        '<div class="controls"><a class="btn" href="#/chow/all">Every transaction since 2016</a><button id="copen" class="primary">Open as portfolio</button><button id="cxlsx">Download Excel</button><button onclick="window.print()">Print / PDF</button></div></div>' +
        '<div class="callout"><strong>This list runs several months behind.</strong> ' + (latest ? 'The most recent change on file took effect ' + fdate(latest) + '. ' : '') +
          'CMS publishes its change of ownership file quarterly, and a transaction takes months to appear in it, so a recent sale may not be listed yet.' +
          (nEst + nNone ? ' ' + (all.length - nEst - nNone) + ' of these ' + all.length + ' have an effective date, buyer, and seller reported by CMS. ' + (nEst ? nEst + (nEst === 1 ? ' has' : ' have') + ' an estimated date, marked as such. ' : '') + (nNone ? nNone + (nNone === 1 ? ' has' : ' have') + ' no date on file.' : '') :
            ' Every effective date, buyer, and seller below is as reported by CMS.') + '</div>' +
        '<p class="muted small noprint" style="margin:-6px 0 14px">Select any month, state, chain, or name below to see just those changes in the list at the bottom.</p>' +
        '<div class="grid2"><div class="card"><h2>When the changes took effect</h2>' + (mk.length ? '<table class="tiertable"><tbody>' + mk.slice().reverse().map(function (k) {
          return '<tr><td style="white-space:nowrap">' + pick('month', k, monthLabel(k + '-01')) + '</td><td class="n strong">' + months[k] + '</td><td style="width:60%"><div class="tbar"><i style="width:' + (100 * months[k] / mmax).toFixed(1) + '%;background:var(--meter)"></i></div></td></tr>';
        }).join('') + '</tbody></table>' : '<p class="muted" style="margin:0">No dates reported.</p>') + (undated ? '<p class="muted small" style="margin:10px 0 0">' + undated + ' flagged ' + (undated === 1 ? 'facility has' : 'facilities have') + ' no recent date in the ownership records.</p>' : '') + '</div>' +
        '<div class="card"><h2>Where the activity is</h2><div class="scroll tall chsum" style="max-height:330px"><table><thead><tr><th>State</th><th class="n">Ownership changes</th></tr></thead><tbody>' + stateRows.map(function (s) { return '<tr><td>' + pick('state', s[0], s[0]) + '</td><td class="n strong">' + s[1] + '</td></tr>'; }).join('') + '</tbody></table></div></div></div>' +
        '<p class="src printonly" style="margin:-6px 0 0">State, operator, and name lists show the top 7 in print. The full lists are on screen and in the Excel download.</p>' +
        '<div class="sect"><span>Who is buying <span class="muted" style="font-weight:400">· two ways of looking at the same changes</span></span></div><div class="grid2">' +
        '<div class="card"><h2>Operators (CMS chains)</h2><p class="muted small" style="margin:-6px 0 10px">The simplest answer to who is active. A chain is CMS\'s name for a group of facilities run by the same operator. This counts the changed facilities that are in each chain today.</p>' +
        '<div class="controls noprint" style="margin:0 0 8px"><input id="chcq" type="search" placeholder="Search operators" value="' + esc(F.cq || '') + '" style="min-width:0"></div><div id="chchains">' + chainList() + '</div>' +
        '<p class="muted small" style="margin:10px 0 0">' + all.filter(function (x) { return !x.r[IX.chain]; }).length + ' of the ' + all.length + ' changed facilities are not in any CMS chain, so they do not appear here.</p></div>' +
        '<div class="card"><h2>Names on the paperwork</h2><p class="muted small" style="margin:-6px 0 10px">The legal detail behind each change: every company and person in CMS\'s ownership file who took an ownership or management role at the facility on its most common recent start date. Companies show first; search finds anyone. One deal lists many names (holding companies, trusts, consultants), so a single change is counted under each of them. Use this to trace buyers that are not in a chain.</p>' +
        '<div class="controls noprint" style="margin:0 0 8px"><input id="chnq" type="search" placeholder="Search every name, company or person" value="' + esc(F.nq || '') + '" style="min-width:0"><button id="chpeople">' + (F.people ? 'Show companies only' : 'Also show people') + '</button></div><div id="chnames">' + nameList() + '</div></div></div>' +
        '<div class="sect noprint"><span>Map</span></div><div class="card noprint"><div class="controls" style="margin:0"><button id="chowmapbtn">' + (S.chowMap ? 'Hide map' : 'Show map') + '</button>' + mapLegend() + '</div><div id="chowmap" class="pmap"></div></div>' +
        '<div class="sect" id="chowlist"><span>Ownership changes <span class="muted" style="font-weight:400">· most recent first</span></span></div>' +
        '<div class="card" style="padding:6px 8px"><div class="controls noprint" style="padding:8px 6px 4px;margin:0"><input id="chq" type="search" placeholder="Filter by facility, city, chain, or owner name" value="' + esc(F.q) + '"><select id="chst" aria-label="State"><option value="">All states</option>' +
        Object.keys(states).sort().map(function (s) { return '<option' + (s === F.state ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></div><div id="chfilters" class="chfilters"></div><div class="scroll" id="chowtable"></div></div>' +
        '<p class="src">The list is every facility CMS flags as having changed ownership in the last 12 months. The effective date, buyer, and seller come from CMS\'s Skilled Nursing Facility Change of Ownership file' + (S.lookups.chow_version ? ' (version ' + fdate(S.lookups.chow_version) + ')' : '') + ', which reports Medicare enrollment transactions. A date marked Estimated is not from that file: it is the most common recent date on which the facility\'s current owners and managers took their roles, from CMS\'s ownership file, and it can reflect a restructuring or a management change. An enrollment change of ownership does not by itself establish a sale of the real estate or a price. A facility leaves this list when CMS removes the flag. Sources: CMS Provider Information and Ownership, processing date ' + fdate(S.manifest.processing_date) + ', and CMS Skilled Nursing Facility Change of Ownership.</p>';
      var shown = all;
      function draw() {
        var terms = F.q.toLowerCase().split(/\s+/).filter(Boolean);
        shown = all.filter(function (x) {
          if (F.state && x.r[IX.state] !== F.state) return false;
          if (F.month && (x.date || '').slice(0, 7) !== F.month) return false;
          if (F.chain && x.r[IX.chain] !== F.chain) return false;
          if (F.name && !x.names.some(function (n) { return n[0] === F.name; })) return false;
          if (!terms.length) return true;
          var hay = (x.buyer + ' ' + x.seller + ' ' + x.r[0] + ' ' + x.r[IX.name] + ' ' + (x.r[IX.legal] || '') + ' ' + x.r[IX.city] + ' ' + (x.r[IX.chain] || '') + ' ' + x.names.map(function (n) { return n[0]; }).join(' ')).toLowerCase();
          return terms.every(function (t) { return hay.indexOf(t) !== -1; });
        });
        var chips = [];
        if (F.month) chips.push(['month', 'Took effect ' + monthLabel(F.month + '-01'), '']);
        if (F.state) chips.push(['state', 'State ' + F.state, '']);
        if (F.chain) chips.push(['chain', 'Operator ' + F.chain, chains[F.chain] ? '#/chain/' + chains[F.chain].id : '']);
        if (F.name) chips.push(['name', 'Name ' + F.name, '#/owner/' + encodeURIComponent(F.name)]);
        document.getElementById('chfilters').innerHTML = '<span class="small strong">' + shown.length + ' of ' + all.length + (shown.length === 1 ? ' change' : ' changes') + '</span>' + chips.map(function (c) {
          return '<span class="chip fchip">' + esc(c[1]) + (c[2] ? ' <a href="' + c[2] + '" class="noprint">open its page</a>' : '') + ' <button class="noprint" data-clear="' + c[0] + '" aria-label="Remove this filter">×</button></span>';
        }).join('') + (chips.length > 1 || (chips.length && F.q) ? '<button class="noprint" data-clear="all">Clear all</button>' : '');
        Array.prototype.forEach.call(document.querySelectorAll('#chfilters [data-clear]'), function (b) {
          b.addEventListener('click', function () { if (b.dataset.clear === 'all') { F.month = F.state = F.chain = F.name = F.q = ''; cq.value = ''; } else F[b.dataset.clear] = ''; cs.value = F.state; draw(); });
        });
        Array.prototype.forEach.call(app.querySelectorAll('[data-pick]'), function (b) { b.classList.toggle('on', F[b.dataset.pick] === b.dataset.value); });
        var el = document.getElementById('chowtable');
        el.innerHTML = shown.length ? '<table class="cards"><thead><tr><th>Effective date</th><th style="min-width:230px">Facility</th><th>State</th><th class="n">Beds</th><th class="n">Overall ★</th><th>Tier</th><th>Operator now</th><th>Buyer and seller</th><th class="noprint">Current owners and managers</th></tr></thead><tbody>' + shown.map(function (x) {
          var r = x.r, ti = Rollup.tierOf(r, T);
          return '<tr><td style="white-space:nowrap">' + (x.date ? fdate(x.date) + (x.src === 'est' ? '<div><span class="chip tiny warn" data-tip="Not in CMS\'s change of ownership file. Estimated from the dates the current owners and managers took their roles.">Estimated</span></div>' : '') : '<span class="na">Not reported</span>') + '</td><td>' + nameCell(r) + '</td><td>' + esc(r[IX.state]) + '</td><td class="n">' + fmt(r[IX.beds], 0) + '</td><td class="n">' + (r[IX.overall] == null ? '<span class="na">NR</span>' : '<i class="sw s' + r[IX.overall] + '"></i>' + r[IX.overall]) +
            '</td><td>' + (ti == null ? '' : '<span class="chip tier t' + ti + '">' + esc(T[ti][2]) + '</span>') + '</td><td class="small">' + (r[IX.chain] ? '<a href="#/chain/' + esc(r[IX.chainId]) + '">' + esc(r[IX.chain]) + '</a>' : '<span class="muted">None</span>') + '</td><td class="small">' + (x.buyer || x.seller ? '<div><span class="muted">Buyer</span> ' + esc(x.buyer || 'Not reported') + '</div><div><span class="muted">Seller</span> ' + esc(x.seller || 'Not reported') + '</div>' : '<span class="na">Not in CMS\'s file</span>') + '</td><td class="small noprint">' + who(x, 3) + '</td></tr>';
        }).join('') + '</tbody></table>' : '<p class="muted" style="padding:10px">No ownership change matches.</p>';
        labelCells(el);
        if (S.chowMap) showMap(document.getElementById('chowmap'), shown.map(function (x) { return x.r; }));
      }
      var cq = document.getElementById('chq'), cs = document.getElementById('chst');
      function wirePicks(root) {
        Array.prototype.forEach.call(root.querySelectorAll('[data-pick]'), function (b) {
          b.addEventListener('click', function () {
            var k = b.dataset.pick;
            F[k] = F[k] === b.dataset.value ? '' : b.dataset.value;
            cs.value = F.state; draw();
            if (F[k]) document.getElementById('chowlist').scrollIntoView({ behavior: 'smooth', block: 'start' });
          });
        });
      }
      wirePicks(app);
      cq.addEventListener('input', function () { F.q = cq.value; draw(); });
      cs.addEventListener('change', function () { F.state = cs.value; draw(); });
      document.getElementById('chpeople').addEventListener('click', function () {
        F.people = !F.people; this.textContent = F.people ? 'Show companies only' : 'Also show people';
        var box = document.getElementById('chnames'); box.innerHTML = nameList(); wirePicks(box); draw();
      });
      document.getElementById('chnq').addEventListener('input', function () { F.nq = this.value; var box = document.getElementById('chnames'); box.innerHTML = nameList(); wirePicks(box); draw(); });
      document.getElementById('chcq').addEventListener('input', function () { F.cq = this.value; var box = document.getElementById('chchains'); box.innerHTML = chainList(); wirePicks(box); draw(); });
      document.getElementById('copen').addEventListener('click', function () { location.hash = '#/p/' + shown.slice(0, 300).map(function (x) { return x.r[0]; }).join(','); });
      document.getElementById('chowmapbtn').addEventListener('click', function () { S.chowMap = !S.chowMap; renderChow(); });
      document.getElementById('cxlsx').addEventListener('click', function () {
        exportXlsx('Ownership_changes_' + S.manifest.processing_date + '.xlsx', [
          { name: 'Ownership changes', title: 'Facilities CMS flags as having changed ownership in the last 12 months' + (shown.length < all.length ? ' (' + shown.length + ' of ' + all.length + ', filtered)' : ''),
            columns: [{ header: 'Effective date', width: 14 }, { header: 'Date source', width: 30 }, { header: 'Buyer', width: 40 }, { header: 'Seller', width: 40 }, { header: 'CCN', width: 9 }, { header: 'Facility', width: 44 }, { header: 'Legal name', width: 36 }, { header: 'City', width: 18 }, { header: 'State', width: 7 }, { header: 'Certified beds', width: 10, fmt: '#,##0' }, { header: 'Overall rating', width: 9, fmt: '0' }, { header: 'Regulatory screening score', width: 12, fmt: '0' }, { header: 'Operator now (CMS chain)', width: 34 }, { header: 'Current owners and managers who started on the most common recent date', width: 90 }, { header: 'Number of those names', width: 10, fmt: '0' }],
            rows: shown.map(function (x) { var r = x.r; return [x.date, x.src === 'cms' ? 'CMS change of ownership file' : x.src === 'est' ? 'Estimated from ownership records' : 'None on file', x.buyer, x.seller, r[0], r[IX.name], r[IX.legal] || '', r[IX.city], r[IX.state], r[IX.beds], r[IX.overall], r[IX.risk], r[IX.chain] || '', x.names.map(function (n) { return n[0]; }).join('; '), x.total]; }) },
          { name: 'Operators', title: 'Ownership changes by operator (the CMS chain the facility is in now)',
            columns: [{ header: 'Operator', width: 50 }, { header: 'Ownership changes', width: 12, fmt: '0' }, { header: 'Facilities it runs', width: 12, fmt: '0' }],
            rows: chainRows.map(function (c) { return [c[0], c[1], chainTotal[c[0]] || null]; }) },
          { name: 'Every name by facility', title: 'Each company and person CMS lists as taking a role on the change date, one row per facility and name',
            columns: [{ header: 'Change date', width: 14 }, { header: 'CCN', width: 9 }, { header: 'Facility', width: 44 }, { header: 'State', width: 7 }, { header: 'Name', width: 50 }, { header: 'Type', width: 12 }, { header: 'Role (the strongest one reported)', width: 48 }],
            rows: [].concat.apply([], shown.map(function (x) { return x.names.map(function (n) { return [x.date, x.r[0], x.r[IX.name], x.r[IX.state], n[0], n[1] === 'O' ? 'Company' : 'Person', n[2]]; }); })) },
          { name: 'Names on the paperwork', title: 'Every company and person CMS lists as taking a role on the change date, with the number of ownership changes',
            columns: [{ header: 'Name', width: 50 }, { header: 'Type', width: 14 }, { header: 'Ownership changes', width: 12, fmt: '0' }],
            rows: C.names.map(function (n) { return [n[0], n[1] === 'O' ? 'Company' : 'Person', n[2]]; }) }
        ], this);
      });
      setPrintFooter('Bravo Capital · SNF Analytics · Ownership changes · CMS data as of ' + fdate(S.manifest.processing_date));
      draw();
      window.scrollTo(0, 0);
    }).catch(function (e) { S.chow = null; app.innerHTML = '<div class="card"><h1>Ownership changes</h1><p>' + esc(e.message) + '</p></div>'; });
  }

  /* ---------- Early warning: one prioritized list of what needs attention ---------- */
  var ALERT_FINE = 25000, ALERT_OCC_DROP = 5;
  function renderAlerts() {
    app.innerHTML = '<p class="muted">Loading early warning report…</p>';
    Promise.all([getChanges().catch(function () { return null; }), getOcc().catch(function () { return null; })]).then(function (res) {
      var ch = res[0], O = res[1], map = byCcn(), pos = posOf(), T = S.lookups.risk.tiers, saved = loadPortfolios();
      S.alScope = S.alScope || (S.shared.length ? 'bravo' : saved.length ? 'mine' : 'all');
      S.alView = S.alView || 'new';
      var names = {};
      S.shared.concat(saved).forEach(function (p) { p.ccns.forEach(function (c) { (names[c] = names[c] || []).push(p.name); }); });
      var changed = {}, newFines = (ch && ch.new_fines) || {};
      if (ch) ch.items.forEach(function (c) { (changed[c[0]] = changed[c[0]] || {})[c[1]] = c; });
      var labels = O ? O.periods.map(qLabel) : [];
      /* One facility's alerts: [severity, group, label, detail] */
      function alertsFor(r) {
        var out = [], c = changed[r[0]] || {}, k = pos[r[0]];
        var sm = c.sff ? Rollup.sffMove(c.sff[2], c.sff[3]) : 'same', rm = c.overall ? Rollup.ratingMove(c.overall[2], c.overall[3]) : 'same';
        if (sm === 'new_sff') out.push([10, 'new', 'New Special Focus Facility', 'Was not in the program']);
        else if (sm === 'escalated') out.push([10, 'new', 'Escalated from SFF candidate to Special Focus Facility', '']);
        else if (sm === 'new_candidate') out.push([9, 'new', 'New SFF candidate', 'Was not a candidate']);
        else if (sm === 'stepped_down') out.push([0, 'resolved', 'Stepped down from Special Focus Facility to SFF candidate', 'Still an SFF candidate']);
        else if (sm === 'removed') out.push([0, 'resolved', 'No longer ' + (c.sff[2] === 'SFF' ? 'a Special Focus Facility' : 'an SFF candidate'), 'Special Focus status removed']);
        if (c.abuse) { if (c.abuse[3]) out.push([9, 'new', 'Abuse icon added', '']); else out.push([0, 'resolved', 'Abuse icon removed', '']); }
        var evOf = function (ij) { return (((ch || {}).new_cites || {})[r[0]] || []).filter(function (e) { return ij === ('JKL'.indexOf(e[2]) !== -1); }).map(function (e) { return tagTxt(e[1]) + ' at ' + e[2] + ', survey of ' + fdate(e[0]) + (e[3] ? ' (raised from ' + e[3] + ')' : ''); }).join('; '); };
        if (c.ij) out.push([9, 'new', 'New immediate jeopardy citation', evOf(true) || c.ij[2] + ' to ' + c.ij[3] + ' in the last 3 cycles']);
        if (c.denials) { var nd = ((ch || {}).new_denials || {})[r[0]] || []; out.push([8, 'new', 'New payment denial', nd.length ? nd.map(function (x) { return 'Starting ' + (x[1] ? fdate(x[1]) : 'on a date not reported') + (x[2] != null ? ' for ' + x[2] + ' days' : ''); }).join('; ') : c.denials[2] + ' to ' + c.denials[3]]); }
        if (c.denial_rev) out.push([3, 'new', 'Payment denial length revised', (((ch || {}).revised_denials || {})[r[0]] || []).map(function (x) { return x[2] + ' to ' + x[3] + ' days, starting ' + (x[1] ? fdate(x[1]) : 'on a date not reported'); }).join('; ') + '. Not a new denial']);
        if (c.harm) out.push([6, 'new', 'New actual harm citation', evOf(false) || c.harm[2] + ' to ' + c.harm[3] + ' in the last 3 cycles']);
        if (c.fines) {
          var nf = newFines[r[0]] || [], big = nf.filter(function (x) { return x[1] >= ALERT_FINE; });
          var txt = nf.length ? nf.map(function (x) { return usd(x[1]) + ' dated ' + fdate(x[0]); }).join('; ') : 'Fine total now ' + usd(c.fines[3]);
          out.push([big.length ? 7 : 3, 'new', big.length ? 'New fine of $25,000 or more' : 'New fine', txt]);
        }
        if (c.fine_rev) { var rf = ((ch || {}).revised_fines || {})[r[0]] || [], upRev = rf.some(function (x) { return x[2] > x[1]; }); out.push([upRev ? 2 : 1, 'new', 'Fine amount revised', rf.map(function (x) { return usd(x[1]) + ' to ' + usd(x[2]) + ', fine dated ' + fdate(x[0]); }).join('; ') + '. Not a new fine']); }
        /* A rating that was not published before cannot have fallen: it is reported as newly published. */
        var ratingNew = false;
        if (rm === 'down' && c.overall[3] <= 2) { ratingNew = true; out.push([6, 'new', 'Overall rating fell to ' + c.overall[3] + (c.overall[3] === 1 ? ' star' : ' stars'), 'Was ' + starTxt(c.overall[2])]); }
        else if (rm === 'published' && c.overall[3] <= 2) { ratingNew = true; out.push([4, 'new', 'Overall rating published at ' + c.overall[3] + (c.overall[3] === 1 ? ' star' : ' stars'), 'Not rated in the prior release, so this is not a downgrade']); }
        else if (rm === 'withheld') out.push([5, 'new', 'Overall rating no longer published', 'Was ' + starTxt(c.overall[2]) + '. CMS withholds the rating of a Special Focus Facility; this is not a move to zero stars']);
        else if (rm === 'up' && c.overall[2] <= 2 && c.overall[3] > 2) out.push([0, 'resolved', 'Overall rating rose to ' + c.overall[3] + ' stars', 'Was ' + starTxt(c.overall[2])]);
        if (c.chow) out.push([2, 'new', 'Newly flagged as changed ownership', '']);
        if (O && k != null) {
          var occ = O.r[k].map(function (v, i) { return v != null && O.b[k][i] ? v / O.b[k][i] : null; }), n = occ.length, last = n - 1;
          if (Rollup.occupancyUsable(occ[last])) {   // a quarter above 100% is not a usable occupancy, so it triggers nothing
            var ya = -1; O.periods.forEach(function (p, i) { if (p[0].slice(5) === O.periods[last][0].slice(5) && +p[0].slice(0, 4) === +O.periods[last][0].slice(0, 4) - 1) ya = i; });
            if (ya >= 0 && Rollup.occupancyUsable(occ[ya]) && (occ[ya] - occ[last]) * 100 >= ALERT_OCC_DROP) out.push([7, 'cont', 'Occupancy down ' + fmt((occ[ya] - occ[last]) * 100, 1) + ' points in a year', fmt(occ[ya] * 100, 1) + '% in ' + labels[ya] + ' to ' + fmt(occ[last] * 100, 1) + '% in ' + labels[last]]);
            if (n >= 3 && Rollup.occupancyUsable(occ[last - 1]) && Rollup.occupancyUsable(occ[last - 2]) && occ[last] < occ[last - 1] && occ[last - 1] < occ[last - 2]) out.push([4, 'cont', 'Occupancy fell two quarters in a row', fmt(occ[last - 2] * 100, 1) + '%, ' + fmt(occ[last - 1] * 100, 1) + '%, ' + fmt(occ[last] * 100, 1) + '% (' + labels[last - 2] + ' to ' + labels[last] + ')']);
          }
        }
        if (r[IX.sff] && sm !== 'new_sff' && sm !== 'new_candidate' && sm !== 'escalated') out.push([8, 'cont', r[IX.sff] === 'SFF' ? 'Special Focus Facility' : 'SFF candidate', sm === 'stepped_down' ? 'Was a Special Focus Facility in the prior release' : 'Unchanged this release']);
        if (r[IX.abuse] && !(c.abuse && c.abuse[3])) out.push([5, 'cont', 'Abuse icon', 'Unchanged this release']);
        if (r[IX.overall] != null && r[IX.overall] <= 2 && !ratingNew) out.push([3, 'cont', 'Overall rating of ' + r[IX.overall] + (r[IX.overall] === 1 ? ' star' : ' stars'), 'Not new this release']);
        return out;
      }
      function draw() {
        var set = null;
        if (S.alScope === 'bravo') { set = {}; S.shared.forEach(function (p) { p.ccns.forEach(function (c) { set[c] = 1; }); }); }
        else if (S.alScope === 'mine') { set = {}; saved.forEach(function (p) { p.ccns.forEach(function (c) { set[c] = 1; }); }); }
        else if (S.alScope.indexOf('shared:') === 0) { set = {}; (S.shared.filter(function (p) { return 'shared:' + p.id === S.alScope; })[0] || { ccns: [] }).ccns.forEach(function (c) { set[c] = 1; }); }
        else if (S.alScope !== 'all') { set = {}; (saved.filter(function (p) { return p.id === S.alScope; })[0] || { ccns: [] }).ccns.forEach(function (c) { set[c] = 1; }); }
        var rows = S.index.filter(function (r) { return !set || set[r[0]]; }), nFac = rows.length;
        var all = rows.map(function (r) { return { r: r, a: alertsFor(r) }; });
        var count = function (g) { return all.filter(function (x) { return x.a.some(function (y) { return y[1] === g; }); }).length; };
        var view = S.alView, list = all.map(function (x) { var a = x.a.filter(function (y) { return y[1] === view; }).sort(function (p, q) { return q[0] - p[0]; }); return { r: x.r, a: a, w: a.reduce(function (s, y) { return s + y[0]; }, 0), top: a.length ? a[0][0] : 0 }; })
          .filter(function (x) { return x.a.length; }).sort(function (p, q) { return q.top - p.top || q.w - p.w || p.r[IX.name].localeCompare(q.r[IX.name]); });
        var CAP = 400;
        var chipCls = function (sev) { return sev >= 8 ? 'bad' : sev >= 5 ? 'warn' : sev === 0 ? 'good' : ''; };
        var h = printHead('Early warning') + '<div class="phead"><div><h1>Early warning</h1><div class="sub">' + nFac.toLocaleString() + (nFac === 1 ? ' facility' : ' facilities') + ' checked' + (ch ? ' · CMS release ' + fdate(ch.to) + ' against ' + fdate(ch.from) : '') + (O && labels.length ? ' · occupancy through ' + labels[labels.length - 1] : '') + '</div></div>' +
          '<div class="controls"><select id="alscope" aria-label="Facilities to include">' + (S.shared.length ? '<option value="bravo">All portfolios</option>' + S.shared.map(function (p) { return '<option value="shared:' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('') : '') +
          (saved.length ? '<option value="mine">Portfolios on this device only</option>' : '') + saved.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('') + '<option value="all">All facilities</option></select><button id="alxlsx">Download Excel</button><button onclick="window.print()">Print / PDF</button></div></div>' +
          '<div class="controls altabs noprint">' + [['new', 'New this release'], ['cont', 'Continuing'], ['resolved', 'Resolved this release']].map(function (v) { var k = count(v[0]); return '<button data-alview="' + v[0] + '" class="' + (view === v[0] ? 'primary' : '') + '">' + v[1] + ' <b>' + k + '</b> ' + (k === 1 ? 'facility' : 'facilities') + '</button>'; }).join('') + '<span class="muted small">Counts are facilities. A facility with several items is one row.</span></div>' +
          '<h2 class="printonly" style="margin:0 0 8px">' + (view === 'new' ? 'New this release' : view === 'cont' ? 'Continuing' : 'Resolved this release') + '</h2>' +
          (list.length ? '<div class="card" style="padding:6px 8px"><div class="scroll"><table class="cards"><thead><tr><th style="min-width:230px">Facility</th><th>State</th><th>Portfolio</th><th>Tier</th><th class="n">Occupancy</th><th>' + (view === 'resolved' ? 'What improved' : 'What needs attention') + '</th></tr></thead><tbody>' + list.slice(0, CAP).map(function (x) {
            var r = x.r, ti = Rollup.tierOf(r, T), o = pval(r, 'occ');
            return '<tr><td>' + nameCell(r) + '</td><td>' + esc(r[IX.state]) + '</td><td class="small">' + esc((names[r[0]] || []).join(', ')) + '</td><td>' + (ti == null ? '' : '<span class="chip tier t' + ti + '">' + esc(T[ti][2]) + '</span>') + '</td><td class="n">' + (o == null ? NA : fmt(o * 100, 1) + '%') + '</td><td>' +
              x.a.map(function (y) { return '<div class="alitem"><span class="chip ' + chipCls(y[0]) + '">' + esc(y[2]) + '</span>' + (y[3] ? ' <span class="muted small">' + esc(y[3]) + '</span>' : '') + '</div>'; }).join('') + '</td></tr>';
          }).join('') + '</tbody></table></div>' + (list.length > CAP ? '<p class="muted small" style="padding:8px">Showing the first ' + CAP + ' of ' + list.length.toLocaleString() + ', most serious first. Choose a portfolio, or download the Excel file for all of them.</p>' : '') + '</div>' :
            '<div class="card"><p style="margin:0">' + (view === 'new' ? 'Nothing new needs attention in this release for the facilities selected.' : view === 'cont' ? 'No continuing conditions for the facilities selected.' : 'Nothing was resolved in this release for the facilities selected.') + '</p></div>') +
          '<p class="src"><b>New this release</b> compares the two most recent CMS releases, event by event. Serious citations are matched by facility, survey date and tag; fines by CMS Fine ID; payment denials by penalty date and start date. So a new citation or penalty is found even when an older one left CMS\'s window in the same release. <b>Every new fine is listed</b>; a fine of ' + usd(ALERT_FINE) + ' or more is ranked higher. A changed amount on an existing fine, or a changed length on an existing denial, is shown as a revision, not as a new penalty. A rating published for a facility that had none is shown as newly published, not as a downgrade, and a rating CMS stops publishing is not treated as zero stars. <b>Continuing</b> lists conditions already present: Special Focus status, the abuse icon, an overall rating of 1 or 2 stars, occupancy down ' + ALERT_OCC_DROP + ' points or more from the same quarter a year earlier, or occupancy that fell two quarters in a row. A quarter above 100% occupancy is not used for either occupancy test. <b>Resolved</b> lists a removed or stepped-down Special Focus status, a removed abuse icon, and an overall rating that rose above 2 stars. CMS updates the census once a quarter, so the occupancy items change quarterly. The thresholds are Bravo screening conventions, not CMS or HUD rules. Contract staffing is not included yet. Sources: CMS Provider Information, Health Deficiencies and Penalties.</p>';
        app.innerHTML = h;
        labelCells(app);
        setPrintFooter('Bravo Capital · SNF Analytics · Early warning · CMS data as of ' + fdate(S.manifest.processing_date));
        var sel = document.getElementById('alscope'); sel.value = S.alScope;
        sel.addEventListener('change', function () { S.alScope = sel.value; draw(); });
        Array.prototype.forEach.call(app.querySelectorAll('[data-alview]'), function (b) { b.addEventListener('click', function () { S.alView = b.dataset.alview; draw(); }); });
        document.getElementById('alxlsx').addEventListener('click', function () {
          var rowsOut = [];
          all.forEach(function (x) { x.a.forEach(function (y) { rowsOut.push([y[1] === 'new' ? 'New this release' : y[1] === 'cont' ? 'Continuing' : 'Resolved this release', y[0], y[2], y[3], x.r[0], x.r[IX.name], x.r[IX.city], x.r[IX.state], (names[x.r[0]] || []).join(', '), pval(x.r, 'occ'), x.r[IX.overall], x.r[IX.risk]]); }); });
          rowsOut.sort(function (a, b) { return a[0].localeCompare(b[0]) || b[1] - a[1] || String(a[5]).localeCompare(String(b[5])); });
          exportXlsx('Early_warning_' + S.manifest.processing_date + '.xlsx', [{ name: 'Early warning', title: 'Early warning report' + (ch ? ': CMS release ' + ch.to + ' against ' + ch.from : ''),
            columns: [{ header: 'Group', width: 22 }, { header: 'Priority (10 is highest)', width: 12, fmt: '0' }, { header: 'Item', width: 38 }, { header: 'Detail', width: 60 }, { header: 'CCN', width: 9 }, { header: 'Facility', width: 44 }, { header: 'City', width: 18 }, { header: 'State', width: 7 }, { header: 'Portfolio', width: 32 }, { header: 'Occupancy (Certified Beds)', width: 12, fmt: '0.0%' }, { header: 'Overall rating', width: 9, fmt: '0' }, { header: 'Regulatory screening score', width: 12, fmt: '0' }],
            rows: rowsOut }], this);
        });
        window.scrollTo(0, 0);
      }
      draw();
    }).catch(function (e) { app.innerHTML = '<div class="card"><h1>Early warning</h1><p>' + esc(e.message) + '</p></div>'; });
  }

  /* ---------- Every change of ownership CMS has on file ---------- */
  function renderChowAll() {
    app.innerHTML = '<p class="muted">Loading transactions…</p>';
    if (!S.txn) S.txn = getJSON('data/transactions.json');
    Promise.all([S.txn, getOcc().catch(function () { return null; })]).then(function (res) {
      var TX = res[0], O = res[1], T = S.lookups.risk.tiers, F = S.txF = S.txF || { q: '', state: '', year: '', who: '' };
      var labels = O ? O.periods.map(qLabel) : [], n = labels.length;
      var rowsNow = TX.rows || TX, former = TX.former || [];
      var all = rowsNow.map(function (t) {
        var r = S.index[t[0]], k = t[0], before = -1, after = -1;
        if (O) { O.periods.forEach(function (p, i) { if (p[1] < t[1]) before = i; }); for (var i = n - 1; i >= 0; i--) if (O.periods[i][0] >= t[1] && O.r[k][i] != null) { after = i; break; } }
        var occ = function (i) { return !O || i < 0 || O.r[k][i] == null || !O.b[k][i] ? null : O.r[k][i] / O.b[k][i]; };
        return { r: r, ccn: r[0], name: r[IX.name], city: r[IX.city], state: r[IX.state], date: t[1], buyer: t[2], seller: t[3], kind: t[4], ob: occ(before), oa: occ(after), qb: before, qa: after, orig: t[5] || '', basis: t[6] || '', m: t[6] ? 'supported' : 'exact' };
      }).concat(former.map(function (t) {
        /* Not matched to a CCN in the current release: kept in the register, with no current report to link to */
        return { r: null, ccn: t[0], name: t[5] || t[2], city: '', state: t[6] || '', date: t[1], buyer: t[2], seller: t[3], kind: t[4], ob: null, oa: null, qb: -1, qa: -1, orig: t[0], basis: t[8] || '', cand: t[7] ? S.index[posOf()[t[7]]] : null, m: t[7] ? 'possible' : 'unmatched' };
      })).sort(function (p, q) { return q.date.localeCompare(p.date) || p.name.localeCompare(q.name); });
      var states = {}, years = {};
      all.forEach(function (x) { if (x.state) states[x.state] = 1; years[x.date.slice(0, 4)] = 1; });
      app.innerHTML = printHead('Changes of ownership') + '<a class="back" href="#/chow">← Flagged in the last 12 months</a>' +
        '<div class="phead"><div><h1>Every change of ownership on file</h1><div class="sub">' + all.length.toLocaleString() + ' transactions since 2016 · ' + all.filter(function (x) { return x.m === 'exact'; }).length.toLocaleString() + ' matched by exact CCN, ' + all.filter(function (x) { return x.m === 'supported'; }).length + ' supported matches, ' + all.filter(function (x) { return x.m === 'possible'; }).length + ' possible matches, ' + all.filter(function (x) { return x.m === 'unmatched'; }).length + ' unmatched to a current CCN · CMS data as of ' + fdate(S.manifest.processing_date) + '</div></div>' +
        '<div class="controls"><button id="txopen" class="primary">Open as portfolio</button><button id="txxlsx">Download Excel</button><button onclick="window.print()">Print / PDF</button></div></div>' +
        '<div class="card" style="padding:6px 8px"><div class="controls noprint" style="padding:8px 6px 4px;margin:0"><input id="txq" type="search" placeholder="Filter by facility, city, buyer, or seller" value="' + esc(F.q) + '"><select id="txst" aria-label="State"><option value="">All states</option>' + Object.keys(states).sort().map(function (s) { return '<option' + (s === F.state ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select>' +
        '<select id="txwho" aria-label="Facility status"><option value="">All match types</option>' + [['exact', 'Exact CCN match'], ['supported', 'Supported match'], ['possible', 'Possible match, not confirmed'], ['unmatched', 'Unmatched to a current CCN']].map(function (o) { return '<option value="' + o[0] + '"' + (F.who === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select><select id="txyr" aria-label="Year"><option value="">All years</option>' + Object.keys(years).sort().reverse().map(function (y) { return '<option' + (y === F.year ? ' selected' : '') + '>' + y + '</option>'; }).join('') + '</select><span id="txn" class="muted small"></span></div><div class="scroll" id="txtable"></div></div>' +
        '<p class="src">Every transaction is as reported in CMS\'s Skilled Nursing Facility Change of Ownership file' + (S.lookups.chow_version ? ' (version ' + fdate(S.lookups.chow_version) + ')' : '') + ', which starts in 2016 and records Medicare enrollment changes of ownership. It does not show real estate sales or prices, and a transaction takes months to appear. Occupancy before is the last quarter that ended before the change; latest is the most recent quarter starting on or after it. The quarterly history starts in ' + (labels[0] || 'Q2 2023') + ', so earlier changes have no "before". Every transaction in CMS\'s file is listed once. <b>Exact CCN match:</b> the buyer CCN in CMS\'s file is the facility\'s CCN. <b>Supported match:</b> CMS\'s file lists the transaction under a longer enrollment identifier, the facility\'s CCN followed by a letter or by 001. CMS does not explain the suffix and publishes no crosswalk, so it is never simply removed: the transaction is matched only when the buyer is exactly the facility\'s legal name and the address on the buyer\'s Medicare enrollment is the facility\'s address; the evidence is shown on each one. <b>Possible match:</b> the identifier starts with a current CCN but the address evidence is missing or incomplete; it is not added to the facility\'s history. <b>Unmatched to a current CCN:</b> the identifier is not in the current release. That alone does not show the facility closed. The state shown for an unmatched transaction is the buyer\'s enrollment state when the CCN was never in the facility list on file.' + (S.lookups.chow_recon && S.lookups.chow_recon.enroll_version ? ' Enrollment addresses are from CMS\'s Skilled Nursing Facility Enrollments file of ' + fdate(S.lookups.chow_recon.enroll_version) + (S.lookups.chow_recon.enroll_cached ? ' (saved copy; the current file was not available)' : '') + '.' : '') + '</p>';
      var shown = all;
      function draw() {
        var terms = F.q.toLowerCase().split(/\s+/).filter(Boolean);
        shown = all.filter(function (x) {
          if (F.state && x.state !== F.state) return false;
          if (F.who && x.m !== F.who) return false;
          if (F.year && x.date.slice(0, 4) !== F.year) return false;
          if (!terms.length) return true;
          var hay = (x.ccn + ' ' + x.orig + ' ' + x.name + ' ' + (x.r ? (x.r[IX.legal] || '') + ' ' + (x.r[IX.chain] || '') : '') + ' ' + x.city + ' ' + x.buyer + ' ' + x.seller).toLowerCase();
          return terms.every(function (t) { return hay.indexOf(t) !== -1; });
        });
        var CAP = 300;
        document.getElementById('txn').textContent = shown.length.toLocaleString() + ' of ' + all.length.toLocaleString() + ' shown';
        document.getElementById('txopen').disabled = !shown.length;
        var el = document.getElementById('txtable');
        el.innerHTML = shown.length ? '<table class="cards"><thead><tr><th>Effective date</th><th style="min-width:220px">Facility</th><th>State</th><th>Buyer and seller</th><th class="n">Occupancy before</th><th class="n">Latest</th><th class="n">Change</th><th class="n">Overall ★ now</th><th>Tier now</th></tr></thead><tbody>' + shown.slice(0, CAP).map(function (x) {
          var r = x.r, ti = r ? Rollup.tierOf(r, T) : null, d = pts(x.oa, x.ob);
          return '<tr><td style="white-space:nowrap">' + fdate(x.date) + '</td><td>' + (r ? nameCell(r) + (x.m === 'supported' ? '<div><span class="chip tiny" data-tip="CMS\'s file lists this transaction under ' + esc(x.orig) + '. Matched to this facility by: ' + esc(x.basis) + '.">Supported match · filed as ' + esc(x.orig) + '</span></div>' : '') : '<span class="fname">' + esc(x.name) + '</span><div class="muted small">' + esc(x.ccn) + '</div><div>' + (x.m === 'possible' ? '<span class="chip tiny warn" data-tip="The identifier starts with the CCN of a facility in the current release, but the evidence is incomplete: ' + esc(x.basis) + '. Not added to that facility\'s history.">Possible match, not confirmed</span>' + (x.cand ? ' <a class="small" href="#/f/' + esc(x.cand[0]) + '">' + esc(x.cand[IX.name]) + '</a>' : '') : '<span class="chip tiny warn" data-tip="This identifier is not a CCN in the current CMS release. That alone does not show the facility closed.">Unmatched to a current CCN</span>') + '</div>') + '</td><td>' + esc(x.state) + '</td><td class="small"><div><span class="muted">Buyer</span> ' + esc(x.buyer || 'Not reported') + '</div><div><span class="muted">Seller</span> ' + esc(x.seller || 'Not reported') + '</div></td>' +
            '<td class="n">' + (!r ? '' : x.ob == null ? '<span class="na">' + (x.qb < 0 ? 'Before history' : 'NA') + '</span>' : fmt(x.ob * 100, 1) + '%<div class="muted small">' + labels[x.qb] + '</div>') + '</td><td class="n">' + (!r ? '' : x.oa == null ? '<span class="na">' + (x.qa < 0 ? 'Too recent' : 'NA') + '</span>' : fmt(x.oa * 100, 1) + '%<div class="muted small">' + labels[x.qa] + '</div>') + '</td>' +
            '<td class="n">' + (d == null ? '' : '<span class="dir ' + (d > 0.05 ? 'good' : d < -0.05 ? 'bad' : '') + '">' + ptsTxt(d) + '</span>') + '</td><td class="n">' + (!r ? '' : r[IX.overall] == null ? '<span class="na">NR</span>' : '<i class="sw s' + r[IX.overall] + '"></i>' + r[IX.overall]) + '</td><td>' + (ti == null ? '' : '<span class="chip tier t' + ti + '">' + esc(T[ti][2]) + '</span>') + '</td></tr>';
        }).join('') + '</tbody></table>' + (shown.length > CAP ? '<p class="muted small" style="padding:8px">Showing the ' + CAP + ' most recent of ' + shown.length.toLocaleString() + '. Filter by state, year, or name, or download the Excel file for all of them.</p>' : '') : '<p class="muted" style="padding:10px">No transaction matches.</p>';
        labelCells(el);
      }
      var q = document.getElementById('txq'), st = document.getElementById('txst'), yr = document.getElementById('txyr'), who = document.getElementById('txwho');
      who.addEventListener('change', function () { F.who = who.value; draw(); });
      q.addEventListener('input', function () { F.q = q.value; draw(); });
      st.addEventListener('change', function () { F.state = st.value; draw(); });
      yr.addEventListener('change', function () { F.year = yr.value; draw(); });
      document.getElementById('txopen').addEventListener('click', function () { var seen = {}, list = []; shown.forEach(function (x) { if (x.r && !seen[x.ccn] && list.length < 300) { seen[x.ccn] = 1; list.push(x.ccn); } }); location.hash = '#/p/' + list.join(','); });
      document.getElementById('txxlsx').addEventListener('click', function () {
        exportXlsx('Changes_of_ownership_' + S.manifest.processing_date + '.xlsx', [{ name: 'Transactions', title: 'CMS changes of ownership' + (shown.length < all.length ? ' (' + shown.length + ' of ' + all.length + ', filtered)' : ''),
          columns: [{ header: 'Effective date', width: 14 }, { header: 'CCN', width: 9 }, { header: 'Facility', width: 44 }, { header: 'City', width: 18 }, { header: 'State', width: 7 }, { header: 'Buyer', width: 42 }, { header: 'Seller', width: 42 }, { header: 'Type', width: 22 }, { header: 'Occupancy before', width: 12, fmt: '0.0%' }, { header: 'Quarter before', width: 12 }, { header: 'Occupancy latest', width: 12, fmt: '0.0%' }, { header: 'Latest quarter', width: 12 }, { header: 'Overall rating now', width: 9, fmt: '0' }, { header: 'Regulatory screening score now', width: 12, fmt: '0' }, { header: 'Identifier in the CMS file', width: 14 }, { header: 'Match', width: 26 }, { header: 'Evidence', width: 60 }],
          rows: shown.map(function (x) { var r = x.r; return [x.date, x.ccn, x.name, x.city, x.state, x.buyer, x.seller, x.kind, x.ob, x.qb >= 0 ? labels[x.qb] : '', x.oa, x.qa >= 0 ? labels[x.qa] : '', r ? r[IX.overall] : null, r ? r[IX.risk] : null, x.orig || x.ccn, { exact: 'Exact CCN match', supported: 'Supported match', possible: 'Possible match, not confirmed', unmatched: 'Unmatched to a current CCN' }[x.m], x.basis]; }) }], this);
      });
      setPrintFooter('Bravo Capital · SNF Analytics · Changes of ownership · CMS data as of ' + fdate(S.manifest.processing_date));
      draw();
      window.scrollTo(0, 0);
    }).catch(function (e) { S.txn = null; app.innerHTML = '<div class="card"><h1>Changes of ownership</h1><p>' + esc(e.message) + '</p></div>'; });
  }

  /* ---------- Screening list ---------- */
  function renderScreen() {
    var T = S.lookups.risk.tiers;
    /* The default is the HUD screen: Low and Moderate Risk only, no SFF or SFF candidates. */
    var base = function () { return { state: '', county: '', bedsMin: '', bedsMax: '', star: '', starMax: '', occ: '', occMax: '', fineMin: '', tiers: T.map(function (t, i) { return i < 2; }), sff: 'exclude', abuse: '', chow: '', ij: false, harm: false, den: false, chain: '', sort: 'risk', preset: 'hud' }; };
    var everyTier = function () { return T.map(function () { return true; }); };
    var PRESETS = [
      ['hud', 'HUD screen', 'Low and Moderate Risk, no SFF or SFF candidates. The default.', function () { return base(); }],
      ['all', 'All facilities', 'No exclusions.', function () { var f = base(); f.tiers = everyTier(); f.sff = 'any'; f.preset = 'all'; return f; }],
      ['watch', 'Regulatory watchlist', 'Special Focus Facilities and SFF candidates.', function () { var f = base(); f.tiers = everyTier(); f.sff = 'either'; f.sort = 'riskd'; f.preset = 'watch'; return f; }],
      ['distressed', 'Distressed', 'Elevated and Very High Risk with an overall rating of 1 or 2 stars.', function () { var f = base(); f.tiers = T.map(function (t, i) { return i >= 2; }); f.sff = 'any'; f.starMax = '2'; f.sort = 'riskd'; f.preset = 'distressed'; return f; }],
      ['acq', 'Recent acquisitions', 'Flagged by CMS as changed ownership in the last 12 months.', function () { var f = base(); f.tiers = everyTier(); f.sff = 'any'; f.chow = 'y'; f.preset = 'acq'; return f; }]
    ];
    var F = S.screen = S.screen || base();
    var states = {};
    S.index.forEach(function (r) { states[r[IX.state]] = 1; });
    var num = function (id, label, ph) { return '<label class="fld">' + label + '<input type="number" min="0" id="' + id + '" value="' + esc(F[id.slice(2)]) + '" placeholder="' + ph + '"></label>'; };
    app.innerHTML = printHead('Screening list') + '<div class="phead"><div><h1>Screening list</h1><div class="sub">Filter all ' + S.index.length.toLocaleString() + ' facilities · CMS data as of ' + fdate(S.manifest.processing_date) + '</div></div>' +
      '<div class="controls"><button id="scopen" class="primary">Open as portfolio</button><button onclick="window.print()">Print / PDF</button></div></div>' +
      '<div class="card noprint"><div class="controls presets" style="margin:0 0 14px"><span class="small strong">Start from:</span>' + PRESETS.map(function (p) { return '<button data-preset="' + p[0] + '" class="' + (F.preset === p[0] ? 'primary' : '') + '" title="' + esc(p[2]) + '">' + p[1] + '</button>'; }).join('') + '</div><div class="filters">' +
      '<label class="fld">State<select id="s_state"><option value="">All states</option>' + Object.keys(states).sort().map(function (s) { return '<option' + (s === F.state ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select></label>' +
      num('s_bedsMin', 'Beds, at least', 'Any') + num('s_bedsMax', 'Beds, at most', 'Any') +
      '<label class="fld">Overall rating, at least<select id="s_star"><option value="">Any</option>' + [2, 3, 4, 5].map(function (n) { return '<option value="' + n + '"' + (String(n) === String(F.star) ? ' selected' : '') + '>' + n + ' stars</option>'; }).join('') + '</select></label>' +
      '<label class="fld">Overall rating, at most<select id="s_starMax"><option value="">Any</option>' + [1, 2, 3, 4].map(function (n) { return '<option value="' + n + '"' + (String(n) === String(F.starMax) ? ' selected' : '') + '>' + n + (n === 1 ? ' star' : ' stars') + '</option>'; }).join('') + '</select></label>' +
      num('s_occ', 'Occupancy %, at least', 'Any') + num('s_occMax', 'Occupancy %, at most', 'Any') +
      '<label class="fld">Special Focus status<select id="s_sff">' + [['exclude', 'Exclude SFF and candidates'], ['any', 'Any'], ['either', 'SFF or SFF candidate only'], ['sff', 'SFF only'], ['cand', 'SFF candidates only']].map(function (o) { return '<option value="' + o[0] + '"' + (F.sff === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
      '<label class="fld">Abuse icon<select id="s_abuse">' + [['', 'Any'], ['no', 'Exclude abuse icon'], ['yes', 'Abuse icon only']].map(function (o) { return '<option value="' + o[0] + '"' + (F.abuse === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label>' +
      '<label class="fld">Changed ownership<select id="s_chow"><option value="">Any</option><option value="y"' + (F.chow === 'y' ? ' selected' : '') + '>Flagged in the last 12 months</option><option value="n"' + (F.chow === 'n' ? ' selected' : '') + '>Not flagged</option></select></label>' +
      num('s_fineMin', 'Fines in 3 years, at least $', 'Any') +
      '<label class="fld">County<input type="search" id="s_county" value="' + esc(F.county) + '" placeholder="Any" style="min-width:0"></label>' +
      '<label class="fld">Chain<select id="s_chain"><option value="">Any</option><option value="y"' + (F.chain === 'y' ? ' selected' : '') + '>Part of a CMS chain</option><option value="n"' + (F.chain === 'n' ? ' selected' : '') + '>Not in a chain</option></select></label>' +
      '<label class="fld">Sort by<select id="s_sort">' + [['risk', 'Screening score, lowest first'], ['riskd', 'Screening score, highest first'], ['beds', 'Beds, largest first'], ['overall', 'Overall rating, highest first'], ['name', 'Name']].map(function (o) { return '<option value="' + o[0] + '"' + (F.sort === o[0] ? ' selected' : '') + '>' + o[1] + '</option>'; }).join('') + '</select></label></div>' +
      '<div class="controls" style="margin:14px 0 0"><span class="small strong">Tiers:</span>' + T.map(function (t, i) { return '<label class="cb"><input type="checkbox" data-tierbox="' + i + '"' + (F.tiers[i] ? ' checked' : '') + '> ' + esc(t[2]) + '</label>'; }).join('') +
      '</div><div class="controls" style="margin:10px 0 0"><span class="small strong">Must have:</span><label class="cb"><input type="checkbox" id="s_ij"' + (F.ij ? ' checked' : '') + '> An immediate jeopardy citation</label><label class="cb"><input type="checkbox" id="s_harm"' + (F.harm ? ' checked' : '') + '> An actual harm citation</label><label class="cb"><input type="checkbox" id="s_den"' + (F.den ? ' checked' : '') + '> A payment denial</label>' +
      '<span style="flex:1"></span><button id="s_reset">Reset to HUD screen</button></div></div><div id="scnote" class="scnote"></div><div id="sctiles"></div>' +
      '<div class="card noprint"><div class="controls" style="margin:0"><button id="scmapbtn">' + (S.screenMap ? 'Hide map' : 'Show map') + '</button>' + mapLegend() + '<span id="scmapn" class="muted small"></span></div><div id="scmap" class="pmap tallmap"></div>' +
      '<p class="src">The map shows every facility that matches the filters above and updates as you change them. Select a dot for details. Higher tiers are drawn on top, so zoom in or filter by state before judging how common a tier is. Map imagery is loaded from OpenStreetMap when you select Show map.</p></div><div id="scout"></div>';
    var matches = [], mapTimer = null;
    function draw() {
      var n = function (v) { return v === '' || v == null || isNaN(+v) ? null : +v; };
      var bMin = n(F.bedsMin), bMax = n(F.bedsMax), star = n(F.star), starMax = n(F.starMax), occ = n(F.occ), occMax = n(F.occMax), fineMin = n(F.fineMin);
      /* Every SFF and SFF candidate is in the top tier. Asking for them with that tier off can only return nothing,
         so the tier is turned on and the reader is told. The HUD default itself is unchanged. */
      var topTier = T.length - 1, fixed = '';
      if ((F.sff === 'sff' || F.sff === 'cand' || F.sff === 'either') && !F.tiers[topTier]) {
        F.tiers[topTier] = true;
        var tb = app.querySelector('[data-tierbox="' + topTier + '"]'); if (tb) tb.checked = true;
        fixed = '<div class="callout" style="border-color:var(--accent);background:var(--accent-soft)"><strong style="color:var(--ink)">' + esc(T[topTier][2]) + ' was turned on.</strong> Every Special Focus Facility and SFF candidate is classified as ' + esc(T[topTier][2]) + ', so the list would otherwise be empty.</div>';
      }
      var allTiers = F.tiers.every(Boolean), county = F.county.trim().toLowerCase();
      matches = S.index.filter(function (r) {
        var ti = Rollup.tierOf(r, T), o = pval(r, 'occ'), sf = r[IX.sff];
        return (!F.state || r[IX.state] === F.state) && (!county || (r[IX.county] || '').toLowerCase().indexOf(county) !== -1) &&
          (bMin == null || (r[IX.beds] != null && r[IX.beds] >= bMin)) && (bMax == null || (r[IX.beds] != null && r[IX.beds] <= bMax)) &&
          (star == null || (r[IX.overall] != null && r[IX.overall] >= star)) && (starMax == null || (r[IX.overall] != null && r[IX.overall] <= starMax)) &&
          (occ == null || (o != null && o * 100 >= occ)) && (occMax == null || (o != null && o * 100 <= occMax)) &&
          (allTiers || (ti != null && F.tiers[ti])) &&
          (F.sff === 'any' || (F.sff === 'exclude' ? !sf : F.sff === 'either' ? !!sf : F.sff === 'sff' ? sf === 'SFF' : sf === 'SFF Candidate')) &&
          (!F.abuse || (F.abuse === 'yes') === !!r[IX.abuse]) && (!F.chow || (F.chow === 'y') === !!r[IX.chow]) &&
          (!F.ij || r[IX.jeopardy] > 0) && (!F.harm || r[IX.harm] > 0) && (!F.den || r[IX.denials] > 0) && (fineMin == null || (r[IX.fineTotal] || 0) >= fineMin) &&
          (!F.chain || (F.chain === 'y') === !!r[IX.chain]);
      });
      /* Say plainly what the list leaves out, so nothing is missed by accident */
      var left = [];
      if (!allTiers) left.push('the ' + T.filter(function (t, i) { return !F.tiers[i]; }).map(function (t) { return t[2]; }).join(' and ') + ' tier' + (F.tiers.filter(function (x) { return !x; }).length > 1 ? 's' : '') + ' and facilities CMS has not scored');
      if (F.sff === 'exclude') left.push('Special Focus Facilities and SFF candidates');
      if (F.abuse === 'no') left.push('facilities with the abuse icon');
      if ((F.sff === 'sff' || F.sff === 'cand' || F.sff === 'either') && !allTiers) left = left.filter(function (x) { return x.indexOf('tier') === -1; }).concat(['facilities outside the tiers ticked']);
      document.getElementById('scnote').innerHTML = fixed + (left.length ? '<div class="callout" style="border-color:var(--line);background:var(--card)"><strong style="color:var(--ink)">This list leaves out</strong> ' + esc(left.join(', and ')) + '. Select "All facilities" to see everything.</div>' : '');
      var key = { risk: [IX.risk, 1], riskd: [IX.risk, -1], beds: [IX.beds, -1], overall: [IX.overall, -1], name: [IX.name, 1] }[F.sort];
      matches.sort(function (a, b) { var x = a[key[0]], y = b[key[0]]; if (x == null) return 1; if (y == null) return -1; return (x < y ? -1 : x > y ? 1 : 0) * key[1] || a[IX.name].localeCompare(b[IX.name]); });
      var s = Rollup.summarize(matches), SHOW = 200;
      document.getElementById('scopen').disabled = !matches.length || matches.length > 300;
      document.getElementById('scopen').title = matches.length > 300 ? 'Narrow the list to 300 facilities or fewer to open it as a portfolio.' : '';
      document.getElementById('sctiles').innerHTML = '<div class="tiles">' +
        '<div class="tile"><div class="k">Facilities matching</div><div class="v">' + matches.length.toLocaleString() + '</div><div class="s">of ' + S.index.length.toLocaleString() + '</div></div>' +
        '<div class="tile"><div class="k">Certified beds</div><div class="v">' + fmt(s.beds, 0) + '</div></div>' +
        '<div class="tile"><div class="k">Average overall rating</div><div class="v">' + (s.ratings.overall.avg == null ? NA : fmt(s.ratings.overall.avg, 2)) + '</div></div>' +
        '<div class="tile"><div class="k">Average screening score</div><div class="v">' + (s.risk.avg == null ? NA : fmt(s.risk.avg, 0)) + '</div></div></div>';
      if (S.screenMap) { clearTimeout(mapTimer); mapTimer = setTimeout(function () { showMap(document.getElementById('scmap'), matches).then(function (n) { document.getElementById('scmapn').textContent = n.toLocaleString() + ' plotted'; }); }, 250); }
      document.getElementById('scout').innerHTML =
        (matches.length ? '<div class="card" style="padding:6px 8px"><div class="scroll tall"><table class="cards"><thead><tr><th style="min-width:240px">Facility</th><th>State</th><th class="n">Beds</th><th class="n">Occupancy</th><th class="n">Overall ★</th><th class="n">Health ★</th><th class="n">Staffing ★</th><th class="n">QM ★</th><th class="n">Screening score</th><th>Tier</th><th>Chain</th></tr></thead><tbody>' +
          matches.slice(0, SHOW).map(function (r) {
            var st = function (v) { return v == null ? '<span class="na">NR</span>' : '<i class="sw s' + v + '"></i>' + v; }, o = pval(r, 'occ'), ti = Rollup.tierOf(r, T);
            return '<tr><td>' + nameCell(r) + '</td><td>' + esc(r[IX.state]) + '</td><td class="n">' + fmt(r[IX.beds], 0) + '</td><td class="n">' + (o == null ? NA : fmt(o * 100, 1) + '%') + '</td><td class="n">' + st(r[IX.overall]) + '</td><td class="n">' + st(r[IX.health]) + '</td><td class="n">' + st(r[IX.staffing]) + '</td><td class="n">' + st(r[IX.qm]) + '</td><td class="n">' + fmt(r[IX.risk], 0) + '</td><td><span class="chip tier t' + ti + '">' + esc(T[ti][2]) + '</span></td><td class="small">' + esc(r[IX.chain] || '') + '</td></tr>';
          }).join('') + '</tbody></table></div>' + (matches.length > SHOW ? '<p class="muted small" style="padding:8px">Showing the first ' + SHOW + ' of ' + matches.length.toLocaleString() + '. Narrow the filters, or open the list as a portfolio (up to 300) for the full table and Excel export.</p>' : '') + '</div>' :
          '<div class="card"><p class="muted" style="margin:0">No facility matches these filters.</p></div>') +
        '<p class="src">Tiers and scores are the Bravo regulatory screening score, not a CMS figure and not a credit risk measure. Occupancy is average residents divided by certified beds. Facilities CMS has not scored appear only when all four tiers are ticked.</p>';
      labelCells(document.getElementById('scout'));
    }
    var custom = function () { F.preset = ''; Array.prototype.forEach.call(app.querySelectorAll('[data-preset]'), function (b) { b.className = ''; }); };
    ['state', 'county', 'bedsMin', 'bedsMax', 'star', 'starMax', 'occ', 'occMax', 'fineMin', 'sff', 'abuse', 'chow', 'chain', 'sort'].forEach(function (k) {
      var el = document.getElementById('s_' + k);
      el.addEventListener(el.tagName === 'SELECT' ? 'change' : 'input', function () { F[k] = el.value; if (k !== 'sort') custom(); draw(); });
    });
    ['ij', 'harm', 'den'].forEach(function (k) { var el = document.getElementById('s_' + k); el.addEventListener('change', function () { F[k] = el.checked; custom(); draw(); }); });
    Array.prototype.forEach.call(app.querySelectorAll('[data-tierbox]'), function (el) { el.addEventListener('change', function () { F.tiers[+el.dataset.tierbox] = el.checked; custom(); draw(); }); });
    Array.prototype.forEach.call(app.querySelectorAll('[data-preset]'), function (b) {
      b.addEventListener('click', function () { var keep = F.state; S.screen = PRESETS.filter(function (p) { return p[0] === b.dataset.preset; })[0][3](); S.screen.state = keep; renderScreen(); });
    });
    document.getElementById('s_reset').addEventListener('click', function () { S.screen = null; renderScreen(); });
    document.getElementById('scmapbtn').addEventListener('click', function () { S.screenMap = !S.screenMap; renderScreen(); });
    document.getElementById('scopen').addEventListener('click', function () { location.hash = '#/p/' + matches.map(function (r) { return r[0]; }).join(','); });
    draw();
    window.scrollTo(0, 0);
  }

  /* ---------- Compare ---------- */
  function renderCompare(arg) {
    var ccns = Rollup.parseCcns(arg || '').slice(0, 4);
    app.innerHTML = '<p class="muted">Loading…</p>';
    Promise.all(ccns.map(function (c) { return getJSON('data/f/' + encodeURIComponent(c) + '.json').catch(function () { return null; }); })).then(function (fs) {
      var missing = ccns.filter(function (c, i) { return !fs[i]; });
      fs = fs.filter(Boolean);
      var go = function (list) { location.hash = '#/compare/' + list.join(','); };
      var h = printHead('Facility comparison') + '<a class="back" href="#/">← Back to search</a>' +
        '<div class="phead"><div><h1>Compare facilities</h1><div class="sub">Up to four facilities side by side · CMS data as of ' + fdate(S.manifest.processing_date) + '</div></div>' +
        '<div class="controls">' + (fs.length ? '<button onclick="window.print()">Print / PDF</button>' : '') + '</div></div>' +
        (missing.length ? '<div class="callout">Not in the current CMS release: ' + esc(missing.join(', ')) + '</div>' : '') +
        (fs.length < 4 ? '<div class="card noprint"><h2>' + (fs.length ? 'Add another facility' : 'Choose facilities to compare') + '</h2><div class="controls"><input id="cq" type="search" placeholder="Facility name, CCN, city, county, ZIP, or chain"></div><div id="chits"></div></div>' : '');
      if (fs.length) {
        h += '<div class="card" style="padding:6px 8px"><div class="scroll"><table class="cmp"><thead><tr><th></th>' + fs.map(function (f) {
          var trunc = f.name.length >= 50 && f.legal_name;
          return '<th><a class="fname" href="#/f/' + esc(f.ccn) + '">' + esc(f.name) + (trunc ? '…' : '') + '</a><div class="muted small">' + (trunc ? esc(f.legal_name) + ' · ' : '') + 'CCN ' + esc(f.ccn) + '</div>' +
            '<button class="noprint small" data-drop="' + esc(f.ccn) + '">Remove</button></th>';
        }).join('') + '</tr></thead><tbody>' + METRICS.map(function (m) {
          if (!m[1]) return '<tr class="grp"><th colspan="' + (fs.length + 1) + '">' + m[0] + '</th></tr>';
          return '<tr><th>' + m[0] + '</th>' + fs.map(function (f) { return '<td>' + m[1](f) + '</td>'; }).join('') + '</tr>';
        }).join('') + '</tbody></table></div><p class="src" style="padding:0 8px">Every figure is the value CMS publishes for the facility, except occupancy and the screening score, which are derived and labeled.</p></div>';
      }
      app.innerHTML = h;
      setPrintFooter('Bravo Capital · SNF Analytics · Facility comparison · CMS data as of ' + fdate(S.manifest.processing_date), fs.length > 2);
      Array.prototype.forEach.call(app.querySelectorAll('[data-drop]'), function (b) {
        b.addEventListener('click', function () { go(fs.map(function (f) { return f.ccn; }).filter(function (c) { return c !== b.dataset.drop; })); });
      });
      var cq = document.getElementById('cq');
      if (cq) {
        cq.addEventListener('input', function () {
          var box = document.getElementById('chits'), have = {};
          fs.forEach(function (f) { have[f.ccn] = 1; });
          if (!cq.value.trim()) { box.innerHTML = ''; return; }
          var hits = matchRows(cq.value, '').filter(function (r) { return !have[r[0]]; }).slice(0, 8);
          box.innerHTML = hits.length ? '<table class="cards"><tbody>' + hits.map(function (r) {
            return '<tr><td>' + nameCell(r) + '</td><td>' + esc(r[IX.state]) + '</td><td class="n"><button data-addc="' + esc(r[0]) + '">Add</button></td></tr>';
          }).join('') + '</tbody></table>' : '<p class="muted">No facility matches.</p>';
          Array.prototype.forEach.call(box.querySelectorAll('[data-addc]'), function (b) {
            b.addEventListener('click', function () { go(fs.map(function (f) { return f.ccn; }).concat([b.dataset.addc])); });
          });
        });
        if (!fs.length) cq.focus();
      }
      window.scrollTo(0, 0);
    });
  }

  /* ---------- One-page summary ---------- */
  function renderSummary(ccn) {
    app.innerHTML = '<p class="muted">Loading…</p>';
    getJSON('data/f/' + encodeURIComponent(ccn) + '.json').then(function (f) {
      var R = f.ratings, RK = f.risk, L = S.lookups, bs = L.benchmarks[f.state] || { ratings: {} }, bn = L.benchmarks.NATION;
      var trunc = f.name.length >= 50 && f.legal_name;
      var parts = L.risk.components.filter(function (c) { return RK.parts[c[0]] > 0; }).sort(function (a, b) { return RK.parts[b[0]] - RK.parts[a[0]]; });
      var sbox = function (label, r, key) {
        return '<div class="ts-star"><div class="k">' + label + '</div><div class="v">' + (r[0] == null ? '<span class="na">Not rated</span>' : r[0] + ' <span class="of">of 5</span>') + '</div><div>' + (r[0] == null ? '' : stars(r[0])) + '</div>' +
          '<div class="s">' + esc(f.state) + ' ' + fmt(bs.ratings[key], 1) + ' · US ' + fmt(bn.ratings[key], 1) + '</div></div>';
      };
      var kv = function (rows) { return '<table class="ts-kv"><tbody>' + rows.map(function (x) { return '<tr><th>' + x[0] + '</th><td>' + x[1] + '</td></tr>'; }).join('') + '</tbody></table>'; };
      var st = function (label, dec, suffix) { var v = staffVal(f, label); return v && v[1] != null ? fmt(v[1], dec) + (suffix || '') : NA; };
      var c1 = f.survey.c1 || {}, c23 = f.survey.c23 || {};
      var HS = f.history;
      var h = printHead('Facility summary') + '<a class="back noprint" href="#/f/' + esc(f.ccn) + '">← Full report</a>' +
        '<div class="tear"><div class="phead"><div><h1>' + esc(f.name) + (trunc ? '…' : '') + '</h1><div class="sub">' + (trunc ? esc(f.legal_name) + ' · ' : '') + 'CCN ' + esc(f.ccn) + ' · ' + esc(f.address) + ', ' + esc(f.city) + ', ' + esc(f.state) + ' ' + esc(f.zip) + '</div>' +
        (flagChips(f) ? '<div class="chips">' + flagChips(f) + '</div>' : '') + '</div>' +
        '<div class="controls noprint"><button class="primary" onclick="window.print()">Print / PDF</button></div></div>' +
        '<div id="sincelast" class="sincelast"></div>' +
        '<div class="ts-stars">' + sbox('Overall', R.overall, 'Overall Rating') + sbox('Health inspection', R.health, 'Health Inspection Rating') + sbox('Staffing', R.staffing, 'Staffing Rating') + sbox('Quality measures', R.qm, 'QM Rating') + '</div>' +
        '<div class="ts-risk"><div><div class="k">Regulatory screening score</div><div class="v">' + RK.score + '<span class="of"> / 100</span> <span class="chip tier t' + tierIndexOf(RK.tier) + '">' + esc(RK.tier) + '</span></div>' +
        '<div class="s">' + (RK.pct_us >= 100 ? 'Among the worst 1% of facilities nationally' : 'Worse than ' + RK.pct_us + '% of facilities nationally') + ' · ' + (RK.pct_state >= 100 ? 'the highest score in ' + esc(f.state) : 'worse than ' + RK.pct_state + '% in ' + esc(f.state)) + '</div>' +
        (RK.tier_by_status ? '<div class="s">Placed in ' + esc(RK.tier) + ' because of its Special Focus status.</div>' : '') + '</div>' +
        '<div class="ts-parts">' + (parts.length ? '<div class="k">What contributes</div>' + parts.slice(0, 6).map(function (c) { return '<div class="row"><span>' + esc(c[1]) + '</span><b>' + RK.parts[c[0]] + ' <span class="muted">of ' + c[3] + '</span></b></div>'; }).join('') : '<div class="muted">No component of the score applies.</div>') + '</div></div>' +
        '<div class="ts-cols"><div><h2>Profile</h2>' + kv([
          ['Certified beds', fmt(f.beds, 0)], ['Average residents per day', fmt(f.residents, 1)], ['Occupancy (Certified Beds)', f.occupancy == null ? NA : fmt(f.occupancy * 100, 1) + '%'],
          ['Ownership type', esc(f.ownership_type || '') || NA], ['Chain', f.chain ? esc(f.chain.name) : 'None reported'], ['Participation', esc(f.provider_type || '') || NA]
        ]) + '<h2>Staffing</h2>' + kv([
          ['Total nurse hours per resident day', st('Total nurse hours per resident day', 2)], ['RN hours per resident day', st('RN hours per resident day', 2)],
          ['Total nursing staff turnover', st('Total nursing staff turnover (%)', 1, '%')], ['RN turnover', st('RN turnover (%)', 1, '%')]
        ]) + '</div><div><h2>Inspections</h2>' + kv([
          ['Most recent standard survey', c1.date ? fdate(c1.date) : NA], ['Prior standard survey', c23.date ? fdate(c23.date) : NA],
          ['Weighted health survey score', fmt(f.survey.weighted, 1)], ['Cycle 1 deficiencies', fmt(c1.total, 0)],
          ['Immediate jeopardy citations, last 3 cycles', String(sevCount(f, 'JKL'))], ['Actual harm citations, last 3 cycles', String(sevCount(f, 'GHI'))], ['Repeat citations', String((f.repeat || []).length)]
        ]) + '<h2>Penalties, last 3 years</h2>' + kv([
          ['Fines', fmt(f.penalties.fines, 0) + ' · ' + money(f.penalties.fine_total)], ['Payment denials', fmt(f.penalties.denials, 0)]
        ]) + '</div></div>' +
        (HS && HS.dates.length > 1 ? '<h2>Rating history · ' + monthLabel(HS.dates[0]) + ' to ' + monthLabel(HS.dates[HS.dates.length - 1]) + '</h2><div class="rgrid four ts-hist">' +
          historyChart('Overall', HS.dates, HS.overall) + historyChart('Health inspection', HS.dates, HS.health) + historyChart('Staffing', HS.dates, HS.staffing) + historyChart('Quality measures', HS.dates, HS.qm) + '</div>' : '') +
        '<p class="src">Source: CMS Care Compare nursing home data, processing date ' + fdate(S.manifest.processing_date) + '. Star ratings, survey results, staffing, and penalties are shown as CMS publishes them. Occupancy is derived. The regulatory screening score is a Bravo screening aid, not a CMS figure and not a credit risk measure.</p></div>';
      app.innerHTML = h;
      setPrintFooter('Bravo Capital · SNF Analytics · ' + f.name + ' (CCN ' + f.ccn + ') · CMS data as of ' + fdate(S.manifest.processing_date));
      sinceLast(f.ccn, document.getElementById('sincelast'));
      window.scrollTo(0, 0);
    }).catch(function () {
      app.innerHTML = '<a class="back" href="#/">← Back to search</a><div class="card"><h1>Facility not found</h1><p>No facility with CCN ' + esc(ccn) + ' is in the current CMS release.</p></div>';
    });
  }

  /* ---------- Shared: rating history chart ---------- */
  function monthLabel(d) { return ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][+d.slice(5, 7) - 1] + ' ' + d.slice(0, 4); }
  function historyChart(label, dates, values) {
    var W = 280, H = 118, L = 22, R = 10, T = 8, B = 22, n = dates.length;
    var t0 = Date.parse(dates[0]), t1 = Date.parse(dates[n - 1]) || t0 + 1;
    var x = function (i) { return L + (W - L - R) * (n > 1 ? (Date.parse(dates[i]) - t0) / (t1 - t0) : 0.5); };
    var y = function (v) { return T + (H - T - B) * (5 - v) / 4; };
    var grid = [1, 2, 3, 4, 5].map(function (v) {
      return '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(v) + '" y2="' + y(v) + '" class="hc-grid"/><text x="' + (L - 7) + '" y="' + (y(v) + 3.5) + '" class="hc-tick" text-anchor="end">' + v + '</text>';
    }).join('');
    var path = '', pen = false, dots = '';
    values.forEach(function (v, i) {
      if (v == null) { pen = false; return; }
      path += (pen ? ' H' + x(i).toFixed(1) + ' V' + y(v).toFixed(1) : ' M' + x(i).toFixed(1) + ' ' + y(v).toFixed(1));
      pen = true;
    });
    var last = -1;
    values.forEach(function (v, i) { if (v != null) last = i; });
    if (last >= 0) dots = '<circle cx="' + x(last).toFixed(1) + '" cy="' + y(values[last]).toFixed(1) + '" r="4" class="hc-dot"/>';
    var hits = values.map(function (v, i) {
      var left = i === 0 ? L : (x(i - 1) + x(i)) / 2, right = i === n - 1 ? W - R : (x(i) + x(i + 1)) / 2;
      return '<rect x="' + left.toFixed(1) + '" y="' + T + '" width="' + Math.max(1, right - left).toFixed(1) + '" height="' + (H - T - B) + '" class="hc-hit" tabindex="-1" data-tip="' + esc(label + ', ' + monthLabel(dates[i]) + ': ' + (v == null ? 'not rated or not in release' : v + (v === 1 ? ' star' : ' stars'))) + '"/>';
    }).join('');
    var rated = values.filter(function (v) { return v != null; });
    return '<div class="card hcard"><div class="hc-head"><span>' + esc(label) + '</span><b>' + (last >= 0 ? values[last] + ' ★' : 'Not rated') + '</b></div>' +
      '<svg viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(label + ' from ' + monthLabel(dates[0]) + ' to ' + monthLabel(dates[n - 1]) + (rated.length ? ': low ' + Math.min.apply(null, rated) + ', high ' + Math.max.apply(null, rated) + ', latest ' + values[last] : ': not rated')) + '">' +
      grid + '<path d="' + path + '" class="hc-line"/>' + dots +
      '<text x="' + L + '" y="' + (H - 6) + '" class="hc-tick">' + monthLabel(dates[0]) + '</text><text x="' + (W - R) + '" y="' + (H - 6) + '" class="hc-tick" text-anchor="end">' + monthLabel(dates[n - 1]) + '</text>' + hits + '</svg></div>';
  }

  function tierIndexOf(label) {
    var T = S.lookups.risk.tiers;
    for (var i = 0; i < T.length; i++) if (T[i][2] === label) return i;
    return T.length - 1;
  }
  function tierIndex(score) {
    var T = S.lookups.risk.tiers;
    for (var i = 0; i < T.length; i++) if (score >= T[i][0] && score <= T[i][1]) return i;
    return T.length - 1;
  }

  /* ---------- Shared: change descriptions ---------- */
  var CHANGE_TYPES = [
    ['overall', 'Overall rating'], ['health', 'Health inspection rating'], ['staffing', 'Staffing rating'], ['qm', 'Quality measure rating'],
    ['sff', 'Special Focus status'], ['abuse', 'Abuse icon'], ['ij', 'New immediate jeopardy citations'], ['harm', 'New actual harm citations'], ['fines', 'New fines'], ['fine_rev', 'Fine amount revised'],
    ['denials', 'New payment denials'], ['denial_rev', 'Payment denial length revised'], ['chow', 'Change of ownership'], ['added', 'Added to CMS list'], ['dropped', 'Removed from CMS list']
  ];
  var CHANGE_LABEL = {};
  CHANGE_TYPES.forEach(function (t) { CHANGE_LABEL[t[0]] = t[1]; });
  function starTxt(v) { return v == null ? 'not rated' : v + (v === 1 ? ' star' : ' stars'); }
  var SFF_MOVE = { new_sff: 'became a Special Focus Facility', new_candidate: 'became an SFF candidate', escalated: 'escalated from SFF candidate to Special Focus Facility', stepped_down: 'stepped down from Special Focus Facility to SFF candidate', removed: 'Special Focus status removed' };
  function usd(v) { return '$' + Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 0 }); }
  function tagTxt(t) { return String(t).replace(/^F0/, 'F'); }
  /* Plain wording for one change. `ch` is the loaded change file, when on hand, for event detail. */
  function describeChange(c, ch) {
    var k = c[1], o = c[2], n = c[3], ccn = c[0];
    ch = ch || S.chData || {};
    if (k === 'overall' || k === 'health' || k === 'staffing' || k === 'qm') {
      var mv = Rollup.ratingMove(o, n);
      return mv === 'published' ? 'Rating published at ' + starTxt(n) + ' (not rated in the prior release)' : mv === 'withheld' ? starTxt(o) + ' → no longer published' : starTxt(o) + ' → ' + starTxt(n);
    }
    if (k === 'sff') return o + ' → ' + n + ' (' + (SFF_MOVE[Rollup.sffMove(o, n)] || 'changed') + ')';
    if (k === 'abuse') return n ? 'Abuse icon added' : 'Abuse icon removed';
    if (k === 'ij' || k === 'harm') {
      var ev = ((ch.new_cites || {})[ccn] || []).filter(function (e) { return (k === 'ij') === ('JKL'.indexOf(e[2]) !== -1); });
      return (ev.length ? ev.map(function (e) { return tagTxt(e[1]) + ' at ' + e[2] + ', survey of ' + fdate(e[0]) + (e[3] ? ' (raised from ' + e[3] + ')' : ''); }).join('; ') + '. ' : '') + 'Total in the last 3 cycles: ' + o + ' → ' + n;
    }
    if (k === 'fines') {
      var nf = (ch.new_fines || {})[ccn] || [];
      return (nf.length ? nf.map(function (x) { return usd(x[1]) + ' dated ' + fdate(x[0]); }).join('; ') + '. ' : '') + 'Fine total ' + usd(o) + ' → ' + usd(n);
    }
    if (k === 'fine_rev') {
      var rf = (ch.revised_fines || {})[ccn] || [];
      return rf.length ? rf.map(function (x) { return 'Fine dated ' + fdate(x[0]) + ': ' + usd(x[1]) + ' → ' + usd(x[2]) + ' (' + (x[2] > x[1] ? '+' : '−') + usd(Math.abs(x[2] - x[1])) + ')'; }).join('; ') : usd(o) + ' → ' + usd(n);
    }
    if (k === 'denials') {
      var nd = (ch.new_denials || {})[ccn] || [];
      return (nd.length ? nd.map(function (x) { return 'Starting ' + (x[1] ? fdate(x[1]) : 'on a date not reported') + (x[2] != null ? ' for ' + x[2] + ' days' : ''); }).join('; ') + '. ' : '') + 'Payment denials ' + o + ' → ' + n;
    }
    if (k === 'denial_rev') {
      var rd = (ch.revised_denials || {})[ccn] || [];
      return rd.length ? rd.map(function (x) { return 'Denial starting ' + (x[1] ? fdate(x[1]) : 'on a date not reported') + ': ' + x[2] + ' → ' + x[3] + ' days'; }).join('; ') : o + ' → ' + n + ' days';
    }
    if (k === 'chow') return 'Newly flagged as changed ownership in the last 12 months';
    if (k === 'added') return 'New in this release';
    return 'No longer in the CMS list';
  }
  function changeDirection(c) {
    var k = c[1];
    if ((k === 'overall' || k === 'health' || k === 'staffing' || k === 'qm') && c[2] != null && c[3] != null) return c[3] > c[2] ? 'good' : 'bad';
    if (k === 'sff') { var mv = Rollup.sffMove(c[2], c[3]); return mv === 'removed' || mv === 'stepped_down' ? 'good' : 'bad'; }
    if (k === 'abuse') return c[3] ? 'bad' : 'good';
    if (k === 'ij' || k === 'harm' || k === 'fines' || k === 'denials') return 'bad';
    return '';   // a rating that was newly published or withheld, and a revised penalty, have no direction
  }
  function getChanges() {
    if (!S.manifest.has_changes) return Promise.resolve(null);
    if (!S.changes) S.changes = getJSON('data/changes.json').then(function (ch) { S.chData = ch; return ch; });
    return S.changes;
  }

  /* ---------- Monthly Changes, latest release only: used when the release history cannot be loaded ---------- */
  function renderChangesLegacy(ch0) {
    Promise.resolve(ch0).then(function (ch) {
      if (!ch) { app.innerHTML = '<div class="card"><h1>Monthly Changes</h1><p>There is no earlier release on hand to compare with yet.</p></div>'; return; }
      var saved = loadPortfolios(), map = byCcn();
      S.chScope = S.chScope || (S.shared.length ? 'bravo' : saved.length ? 'mine' : 'all');
      S.chTypes = S.chTypes || {};
      function draw() {
        var scopeSet = null;
        if (S.chScope === 'mine') { scopeSet = {}; saved.forEach(function (p) { p.ccns.forEach(function (c) { scopeSet[c] = 1; }); }); }
        else if (S.chScope === 'bravo') { scopeSet = {}; S.shared.forEach(function (p) { p.ccns.forEach(function (c) { scopeSet[c] = 1; }); }); }
        else if (S.chScope.indexOf('shared:') === 0) { scopeSet = {}; (S.shared.filter(function (p) { return 'shared:' + p.id === S.chScope; })[0] || { ccns: [] }).ccns.forEach(function (c) { scopeSet[c] = 1; }); }
        else if (S.chScope !== 'all') { scopeSet = {}; (saved.filter(function (p) { return p.id === S.chScope; })[0] || { ccns: [] }).ccns.forEach(function (c) { scopeSet[c] = 1; }); }
        var items = ch.items.filter(function (c) { return !scopeSet || scopeSet[c[0]]; });
        var counts = {};
        items.forEach(function (c) { counts[c[1]] = (counts[c[1]] || 0) + 1; });
        var up = items.filter(function (c) { return c[1] === 'overall' && c[2] != null && c[3] != null && c[3] > c[2]; }).length;
        var down = items.filter(function (c) { return c[1] === 'overall' && c[2] != null && c[3] != null && c[3] < c[2]; }).length;
        var active = CHANGE_TYPES.filter(function (t) { return S.chTypes[t[0]]; }).map(function (t) { return t[0]; });
        var shown = items.filter(function (c) { return !active.length || active.indexOf(c[1]) !== -1; });
        var order = {};
        CHANGE_TYPES.forEach(function (t, i) { order[t[0]] = i; });
        shown.sort(function (a, b) { return order[a[1]] - order[b[1]] || (map[a[0]] ? map[a[0]][1] : '').localeCompare(map[b[0]] ? map[b[0]][1] : ''); });
        var cap = 500;
        function tile(k, v, s) { return '<div class="tile"><div class="k">' + k + '</div><div class="v">' + v + '</div>' + (s ? '<div class="s">' + s + '</div>' : '') + '</div>'; }
        var h = printHead('Monthly Changes') + '<div class="phead"><div><h1>Monthly Changes</h1><div class="sub">CMS release ' + fdate(ch.to) + ' compared with ' + fdate(ch.from) + '. The release history could not be loaded, so only the latest release comparison is shown.</div></div>' +
          '<div class="controls"><select id="chscope" aria-label="Facilities to include"><option value="all">All facilities</option>' +
          (S.shared.length ? '<option value="bravo">All portfolios</option>' + S.shared.map(function (p) { return '<option value="shared:' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('') : '') +
          (saved.length ? '<option value="mine">Portfolios on this device only</option>' : '') + saved.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('') +
          '</select><button id="chxlsx">Download Excel</button><button onclick="window.print()">Print / PDF</button></div></div>' +
          (saved.length || S.shared.length ? '' : '<div class="callout" style="border-color:var(--line);background:var(--card)">Save a portfolio to filter this page to the facilities you track.</div>') +
          '<div class="tiles">' + tile('Overall rating upgrades', fmt(up, 0)) + tile('Overall rating downgrades', fmt(down, 0)) +
          tile('New immediate jeopardy', fmt(counts.ij || 0, 0), 'facilities') + tile('Special Focus status changes', fmt(counts.sff || 0, 0)) +
          tile('New fines', fmt(counts.fines || 0, 0), 'facilities') + tile('New payment denials', fmt(counts.denials || 0, 0), 'facilities') + '</div>' +
          '<div class="card"><div class="controls" id="chtypes">' + CHANGE_TYPES.map(function (t) {
            return '<label class="cb"><input type="checkbox" value="' + t[0] + '"' + (S.chTypes[t[0]] ? ' checked' : '') + '> ' + t[1] + ' <span class="muted">(' + (counts[t[0]] || 0) + ')</span></label>';
          }).join('') + '</div>' +
          '<p class="muted small">' + shown.length.toLocaleString() + ' changes' + (active.length ? ' of the selected types' : '') + (shown.length > cap ? ', showing the first ' + cap + '. Select change types or a portfolio to narrow the list, or download the Excel file for all of them' : '') + '.</p>' +
          (shown.length ? '<div class="scroll tall"><table><thead><tr><th>Change</th><th>Facility</th><th>State</th><th>Detail</th></tr></thead><tbody>' +
            shown.slice(0, cap).map(function (c) {
              var r = map[c[0]], dir = changeDirection(c);
              return '<tr><td>' + CHANGE_LABEL[c[1]] + '</td><td>' + (r ? '<a href="#/f/' + esc(c[0]) + '">' + esc(r[1]) + '</a><div class="muted small">' + esc(c[0]) + ' · ' + esc(r[2]) + '</div>' : 'CCN ' + esc(c[0])) +
                '</td><td>' + (r ? esc(r[3]) : '') + '</td><td>' + (dir ? '<span class="dir ' + dir + '" aria-hidden="true">' + (dir === 'good' ? '▲' : '▼') + '</span> ' : '') + esc(describeChange(c)) + '</td></tr>';
            }).join('') + '</tbody></table></div>' : '<p>No changes for the selected facilities and types.</p>') +
          '<p class="src">Changes compare the published values in two consecutive CMS releases. A fine or citation count that fell is not listed, since older events roll out of CMS\'s reporting window. Source: CMS Provider Information and Health Deficiencies.</p></div>';
        app.innerHTML = h;
        setPrintFooter('Bravo Capital · SNF Analytics · Monthly Changes · CMS release ' + ch.to + ' vs ' + ch.from);
        var sel = document.getElementById('chscope');
        sel.value = S.chScope;
        sel.addEventListener('change', function () { S.chScope = sel.value; draw(); });
        Array.prototype.forEach.call(document.querySelectorAll('#chtypes input'), function (cb) {
          cb.addEventListener('change', function () { S.chTypes[cb.value] = cb.checked; draw(); });
        });
        document.getElementById('chxlsx').addEventListener('click', function () {
          exportXlsx('Monthly_Changes_' + ch.to + '.xlsx', [{
            name: 'Changes', title: 'Monthly Changes: CMS release ' + ch.to + ' compared with ' + ch.from,
            note: (S.chScope === 'all' ? 'All facilities.' : 'Filtered to saved portfolio facilities.'),
            columns: [{ header: 'Change', width: 30 }, { header: 'CCN', width: 9 }, { header: 'Facility', width: 44 }, { header: 'City', width: 18 }, { header: 'State', width: 7 }, { header: 'Detail', width: 52 }],
            rows: shown.map(function (c) { var r = map[c[0]] || []; return [CHANGE_LABEL[c[1]], c[0], r[1] || '', r[2] || '', r[3] || '', describeChange(c)]; })
          }], this);
        });
      }
      draw();
    }).catch(function (e) { app.innerHTML = '<div class="card"><h1>Monthly Changes</h1><p>' + esc(e.message) + '</p></div>'; });
  }

  /* ---------- Monthly Changes ---------- */
  var MC_TYPES = CHANGE_TYPES.concat([['tx', 'New ownership transactions'], ['beds', 'Certified beds'], ['occ', 'Occupancy (quarterly)'], ['hprd', 'Total nurse staffing hours (quarterly)']]);
  var MC_LABEL = {};
  MC_TYPES.forEach(function (t) { MC_LABEL[t[0]] = t[1]; });
  var MC_PRESETS = [['prev', 'Previous CMS release'], ['3m', 'Last 3 months'], ['6m', 'Last 6 months'], ['12m', 'Last 12 months'], ['ytd', 'Year to date'], ['24m', 'Last 24 months'], ['all', 'All available history'], ['custom', 'Specific releases']];
  var MC_KEY = 'snf.mc.v1', MC_TH = 'snf.mc.thresholds';
  function mcState() {
    if (!S.mc) {
      var st = null;
      try { st = JSON.parse(sessionStorage.getItem(MC_KEY) || 'null'); } catch (e) { st = null; }
      S.mc = Object.assign({ preset: 'prev', from: null, to: null, mode: 'all', view: 'facility', q: '', state: '', chain: '', chainWhen: 'current', rating: '', tier: '', direction: '', types: {}, card: '', open: {} }, st || {});
      S.mc.scope = S.mc.scope || (S.shared.length ? 'bravo' : loadPortfolios().length ? 'mine' : 'all');
    }
    return S.mc;
  }
  function mcSave() { try { sessionStorage.setItem(MC_KEY, JSON.stringify(Object.assign({}, S.mc, { open: {} }))); } catch (e) { /* not essential */ } }
  function mcThresholds() {
    var t = Object.assign({}, Monthly.DEFAULTS);
    try { Object.assign(t, JSON.parse(localStorage.getItem(MC_TH) || '{}')); } catch (e) { /* defaults */ }
    return t;
  }
  function getTimeline() {
    if (!S.timeline) S.timeline = Promise.all([getJSON('data/timeline.json'), getJSON('data/occ.json'), getJSON('data/transactions.json')]);
    return S.timeline;
  }
  function relLabel(r) { return fdate(r[0]).replace(/<[^>]+>/g, ''); }
  function relFull(r) {
    return 'CMS processing date ' + relLabel(r) + (r[1] ? ' · published ' + fdate(r[1]).replace(/<[^>]+>/g, '') + ' (' + (r[2] || 'CMS') + ')' : ' · publication date not available');
  }
  function epiTxt(e) {
    return (e.returned ? '. Left CMS\'s file and was published again in the release of ' + relLabel([e.returned.proc]) : '') +
      (e.previously ? '. Previously on file from the CMS release of ' + relLabel([e.previously.proc]) + ', not on file at the start of the period' : '');
  }
  function firstTxt(f) { return f ? 'first published in the CMS release of ' + relLabel([f.proc]) + (f.pub ? ' (published ' + fdate(f.pub).replace(/<[^>]+>/g, '') + ')' : '') : ''; }
  function quarterTxt(q) { if (!q) return ''; var m = +q[0].slice(5, 7); return 'Q' + Math.ceil(m / 3) + ' ' + q[0].slice(0, 4); }
  function pct1(v) { return v == null ? '' : (v * 100).toFixed(1) + '%'; }

  /* One item as table cells: [metric, previous, current, change and detail]. Text only, for screen and Excel. */
  /* Moves during the period that the net figure does not show: ', downgraded during the period' etc. */
  function mcArrow(i) {
    return i.dir ? '<span class="dir ' + i.dir + '" aria-hidden="true">' + (i.dir === 'good' ? '▲' : '▼') + '</span> ' : '';
  }
  function mcChips(i) {
    return (Monthly.isAdverse(i) && i.dir !== 'bad' ? ' <span class="chip tiny bad">downgrade during the period</span>' : '') +
      (Monthly.isFavorable(i) && i.dir !== 'good' ? ' <span class="chip tiny good">improvement during the period</span>' : '') +
      (i.material ? '' : ' <span class="chip tiny">below threshold</span>') + (i.additional ? ' <span class="chip tiny">additional</span>' : '');
  }
  function mcMovesTxt(i) {
    var m = i.moves || {}, p = [];
    if (m.adverse) p.push(m.adverse + ' adverse');
    if (m.favorable) p.push(m.favorable + ' favorable');
    return p.join(', ');
  }
  function mcStartQ(d, tl) {
    return d.startRelease != null ? '. Start: the first quarter with a figure CMS reported after the facility was listed (release of ' + relLabel(tl.releases[d.startRelease]) + ')' : '';
  }
  function mcNet(i) { return i.old != null && i.new != null && typeof i.old === 'number' ? i.new - i.old : 0; }
  function mcMoveTxt(it, adverseWord, favorableWord) {
    var m = it.moves || {}, parts = [];
    var times = function (n) { return n === 1 ? ' once' : n === 2 ? ' twice' : ' ' + n + ' times'; };
    if (m.adverse && (it.dir !== 'bad' || m.favorable)) parts.push(adverseWord + times(m.adverse));
    if (m.favorable && (it.dir !== 'good' || m.adverse)) parts.push(favorableWord + times(m.favorable));
    return parts.length ? '; ' + parts.join(' and ') + ' during the period' : '';
  }
  function mcCells(it, tl) {
    var k = it.type, o = it.old, n = it.new, lab = MC_LABEL[k], ev = it.events || [];
    var stepTxt = (it.steps || []).map(function (s) {
      var f = function (v) { return k === 'sff' ? v : k === 'abuse' || k === 'chow' ? (v ? 'yes' : 'no') : starTxt(v); };
      return relLabel(tl.releases[s[0]]) + ': ' + f(s[1]) + ' → ' + f(s[2]);
    }).join('; ');
    if (k === 'overall' || k === 'health' || k === 'staffing' || k === 'qm') {
      var mv = Rollup.ratingMove(o, n);
      var what = it.interim ? 'Net unchanged at ' + starTxt(n) + mcMoveTxt(it, 'downgraded', 'upgraded') : mv === 'published' ? 'Rating published (not rated at the start)' : mv === 'withheld' ? 'Rating no longer published (not treated as zero stars)' : (mv === 'up' ? 'Improved' : 'Declined') + mcMoveTxt(it, 'downgraded', 'upgraded');
      return [lab, starTxt(o), starTxt(n), what + ((it.steps || []).length > 1 || it.interim ? '. Rating history: ' + stepTxt : '') + (it.suppressed ? '. Not published by CMS (suppressed) for part of the period; not counted as a downgrade' : '')];
    }
    if (k === 'sff') return [lab, o, n, (it.interim ? 'Net unchanged' + mcMoveTxt(it, 'moved toward Special Focus', 'moved away from Special Focus') + '. ' : (SFF_MOVE[Rollup.sffMove(o, n)] || 'changed').replace(/^./, function (c) { return c.toUpperCase(); }) + mcMoveTxt(it, 'moved toward Special Focus', 'moved away from Special Focus') + '. ') + ((it.steps || []).length > 1 || it.interim ? 'History: ' + stepTxt : '')];
    if (k === 'abuse') return [lab, o ? 'Shown' : 'Not shown', n ? 'Shown' : 'Not shown', it.interim ? 'Net unchanged' + mcMoveTxt(it, 'icon added', 'icon removed') + '. History: ' + stepTxt : n ? 'Abuse icon added' : 'Abuse icon removed'];
    if (k === 'chow') return [lab, 'Not flagged', 'Flagged', 'CMS newly flags a change of ownership in the last 12 months (' + stepTxt + ')'];
    if (k === 'ij' || k === 'harm') {
      return [lab, o, n, ev.map(function (e) {
        return tagTxt(e.tag) + ' at level ' + e.sev + (e.raisedFrom ? ' (raised from ' + e.raisedFrom + ')' : '') + ', survey of ' + fdate(e.date).replace(/<[^>]+>/g, '') + ', ' + firstTxt(e.first) +
          (e.before ? '. Survey before this period: newly reported' : '') + epiTxt(e) + (e.gone ? '. No longer on file at the end release' : '');
      }).join('; ') + '. Count in the last 3 cycles: ' + o + ' → ' + n];
    }
    if (k === 'fines') {
      return [lab, usd(o), usd(n), ev.map(function (e) {
        return usd(e.amount) + ' dated ' + fdate(e.date).replace(/<[^>]+>/g, '') + (e.fineId ? ' (Fine ID ' + e.fineId + ')' : '') + (e.firstAmount !== e.amount ? ', first published at ' + usd(e.firstAmount) + ' (see Fine amount revised)' : '') + ', ' + firstTxt(e.first) +
          (e.before ? '. Penalty date before this period: newly reported' : '') + epiTxt(e) + (e.gone ? '. No longer on file at the end release' : '');
      }).join('; ') + '. Fine total ' + usd(o) + ' → ' + usd(n)];
    }
    if (k === 'fine_rev') {
      return [lab, usd(o), usd(n), ev.map(function (e) {
        return 'Fine dated ' + fdate(e.date).replace(/<[^>]+>/g, '') + (e.fineId ? ' (Fine ID ' + e.fineId + ')' : '') + (e.newInPeriod ? ', ' + firstTxt(e.newInPeriod) + ' at ' + usd(e.old) + ' and counted once under New fines' : '') + ': ' +
          e.moves.map(function (m) { return (m[2] > m[1] ? 'increased' : 'reduced') + ' from ' + usd(m[1]) + ' to ' + usd(m[2]) + ' (' + (m[2] > m[1] ? '+' : '−') + usd(Math.abs(m[2] - m[1])) + '), ' + firstTxt(m[3]).replace('first published', 'published'); }).join('; then ');
      }).join('; ') + (it.material ? '' : '. Below the materiality threshold')];
    }
    if (k === 'denials') {
      return [lab, o, n, ev.map(function (e) {
        return 'Penalty date ' + fdate(e.date).replace(/<[^>]+>/g, '') + ', starting ' + (e.start ? fdate(e.start).replace(/<[^>]+>/g, '') : 'on a date not reported') + (e.length != null ? ' for ' + e.length + ' days' : '') + (e.firstLength != null && e.firstLength !== e.length ? ' (first published at ' + e.firstLength + ' days; see Payment denial length revised)' : '') + ', ' + firstTxt(e.first) + (e.before ? '. Newly reported' : '') + epiTxt(e);
      }).join('; ')];
    }
    if (k === 'denial_rev') return [lab, o + ' days', n + ' days', ev.map(function (e) {
      return (e.newInPeriod ? 'Denial' : 'Existing denial') + ' (penalty date ' + fdate(e.date).replace(/<[^>]+>/g, '') + ', starting ' + (e.start ? fdate(e.start).replace(/<[^>]+>/g, '') : 'on a date not reported') + ')' + (e.newInPeriod ? ', ' + firstTxt(e.newInPeriod) + ' at ' + e.old + ' days and counted once under New payment denials' : '') + ': ' +
        e.moves.map(function (m) { var dd = m[2] - m[1]; return (dd > 0 ? 'extended' : 'reduced') + ' from ' + m[1] + ' to ' + m[2] + ' days (' + (dd > 0 ? '+' : '−') + Math.abs(dd) + ' days), ' + firstTxt(m[3]).replace('first published', 'published'); }).join('; then ');
    }).join('; ')];
    if (k === 'added') return [lab, 'Not listed', 'Listed', 'New to CMS\'s list in the release of ' + relLabel([ev[0].at.proc]) + (ev[0].at.pub ? ' (published ' + fdate(ev[0].at.pub).replace(/<[^>]+>/g, '') + ')' : '')];
    if (k === 'dropped') return [lab, 'Listed', 'Not listed', 'Not in CMS\'s list from the release of ' + relLabel([ev[0].at.proc]) + ' (closure, termination or a new CCN; CMS does not say which)'];
    if (k === 'tx') {
      return [lab, '', '', ev.map(function (e) {
        return 'Effective ' + fdate(e.date).replace(/<[^>]+>/g, '') + ': ' + e.buyer + ' from ' + e.seller + ' (' + e.type.toLowerCase() + ')' +
          (e.newly ? ', newly reported in CMS\'s ' + e.version + ' file (file dated ' + (e.versionFile || 'not stated') + ', CMS catalog date ' + e.versionCatalog + ')' : ', reported earlier, effective in this period') +
          (e.newly && e.before ? '. Effective before this period: newly reported' : '') + (e.filedAs ? '. Filed by CMS as ' + e.filedAs + ' (supported match)' : '');
      }).join('; ')];
    }
    if (k === 'beds') return [lab, o, n, (n > o ? '+' : '') + (n - o) + ' beds' + (it.material ? '' : '. Below the materiality threshold')];
    if (k === 'occ') {
      var d = it.detail;
      return [lab + ' (calculated)', pct1(o) + ' · ' + quarterTxt(d.quarters[0]), pct1(n) + ' · ' + quarterTxt(d.quarters[1]), (n > o ? '+' : '−') + Math.abs(d.points).toFixed(1) + ' points. Residents ' + d.residents[0] + ' → ' + d.residents[1] + ', beds ' + d.beds[0] + ' → ' + d.beds[1] + (d.bedsOnly ? '. Census unchanged: the change reflects certified beds' : '') + mcStartQ(d, tl) + (it.belowThreshold ? '. Below the materiality threshold' : '')];
    }
    if (k === 'hprd') return [lab, Number(o).toFixed(2) + ' · ' + quarterTxt(it.detail.quarters[0]), Number(n).toFixed(2) + ' · ' + quarterTxt(it.detail.quarters[1]), (n > o ? '+' : '−') + Math.abs(it.detail.pct).toFixed(1) + '%' + mcStartQ(it.detail, tl) + (it.belowThreshold ? '. Below the materiality threshold' : '')];
    return [lab, String(o), String(n), ''];
  }

  function renderChanges() {
    app.innerHTML = '<p class="muted">Loading changes…</p>';
    var st = mcState();
    Promise.all([getChanges(), getTimeline().catch(function () { return null; })]).then(function (got) {
      var ch = got[0], tg = got[1];
      if (!tg) { renderChangesLegacy(ch); return; }
      var tl = tg[0], occ = tg[1], txRows = (tg[2] || {}).rows || [];
      var map = byCcn(), saved = loadPortfolios(), TH = mcThresholds();
      occ.pos = occ.pos || (function () { var p = {}; S.index.forEach(function (r, i) { p[r[0]] = i; }); return p; })();
      var last = tl.releases.length - 1;
      var memb = {};
      S.shared.forEach(function (p) { p.ccns.forEach(function (c) { (memb[c] = memb[c] || []).push(p.name); }); });
      saved.forEach(function (p) { p.ccns.forEach(function (c) { if (!(memb[c] || []).some(function (n) { return n === p.name; })) (memb[c] = memb[c] || []).push(p.name); }); });
      var cache = {};
      function period() {
        var b = st.preset === 'custom' && st.to != null && st.to <= last ? st.to : last;
        var a = st.preset === 'custom' && st.from != null && st.from < b ? st.from : Monthly.presetStart(tl, b, st.preset === 'custom' ? 'prev' : st.preset);
        return [a, b];
      }
      function compute(a, b) {
        var k = a + ':' + b + ':' + JSON.stringify(TH);
        if (!cache[k]) cache[k] = Monthly.compare(tl, a, b, { thresholds: TH, occ: occ, tx: txRows, ccnAt: function (p) { return S.index[p] && S.index[p][0]; } });
        return cache[k];
      }
      function scopeSet() {
        var s = null;
        if (st.scope === 'mine') { s = {}; saved.forEach(function (p) { p.ccns.forEach(function (c) { s[c] = 1; }); }); }
        else if (st.scope === 'bravo') { s = {}; S.shared.forEach(function (p) { p.ccns.forEach(function (c) { s[c] = 1; }); }); }
        else if (st.scope.indexOf('shared:') === 0) { s = {}; (S.shared.filter(function (p) { return 'shared:' + p.id === st.scope; })[0] || { ccns: [] }).ccns.forEach(function (c) { s[c] = 1; }); }
        else if (st.scope !== 'all') { s = {}; (saved.filter(function (p) { return p.id === st.scope; })[0] || { ccns: [] }).ccns.forEach(function (c) { s[c] = 1; }); }
        return s;
      }
      var CARDS = {
        facilities: function () { return true; }, total: function () { return true; },
        adverse: Monthly.isAdverse, positive: Monthly.isFavorable,
        up: function (i) { return i.type === 'overall' && (mcNet(i) > 0 || !!(i.moves && i.moves.favorable)); },
        down: function (i) { return i.type === 'overall' && (mcNet(i) < 0 || !!(i.moves && i.moves.adverse)); },
        ij: function (i) { return i.type === 'ij'; }, harm: function (i) { return i.type === 'harm'; }, fines: function (i) { return i.type === 'fines'; },
        denials: function (i) { return i.type === 'denials'; }, sff: function (i) { return i.type === 'sff'; }, tx: function (i) { return i.type === 'tx'; }
      };

      function draw() {
        mcSave();
        var pr = period(), a = pr[0], b = pr[1];
        if (a == null) { app.innerHTML = '<div class="card"><h1>Monthly Changes</h1><p>There is no earlier release on hand to compare with yet.</p></div>'; return; }
        var res = compute(a, b), sc = scopeSet();
        var RA = tl.releases[a], RB = tl.releases[b];
        // Facility filters
        var q = (st.q || '').trim().toUpperCase();
        function facOk(ccn) {
          if (sc && !sc[ccn]) return false;
          var r = map[ccn];
          if (q && !(ccn.indexOf(q) === 0 || (r && String(r[IX.name]).toUpperCase().indexOf(q) !== -1))) return false;
          if (st.state && (!r || r[IX.state] !== st.state)) return false;
          if (st.chain) {
            var cn = st.chainWhen === 'start' ? (Monthly.chainAt(tl, ccn, a) || {}).name : r && r[IX.chain];
            if ((cn || '') !== st.chain) return false;
          }
          if (st.rating && (!r || String(r[IX.overall] == null ? 'nr' : r[IX.overall]) !== st.rating)) return false;
          if (st.tier) { var ti = r ? Rollup.tierOf(r, S.lookups.risk.tiers) : null; if (ti == null || String(ti) !== st.tier) return false; }
          return true;
        }
        var scoped = res.items.filter(function (i) { return facOk(i.ccn); });
        var byMode = Monthly.applyFilter(scoped, st.mode);
        // facility direction from the items in view
        var byFac = {};
        byMode.forEach(function (i) { (byFac[i.ccn] = byFac[i.ccn] || []).push(i); });
        var dirOf = {};
        Object.keys(byFac).forEach(function (c) { dirOf[c] = Monthly.facilityDirection(byFac[c]); });
        var afterDir = st.direction ? byMode.filter(function (i) { return dirOf[i.ccn] === st.direction; }) : byMode;
        var counts = {};
        afterDir.forEach(function (i) { counts[i.type] = (counts[i.type] || 0) + 1; });
        var active = MC_TYPES.filter(function (t) { return st.types[t[0]]; }).map(function (t) { return t[0]; });
        var shown = afterDir.filter(function (i) { return (!active.length || active.indexOf(i.type) !== -1) && (!st.card || CARDS[st.card](i)); });
        // Summary, over the items after facility, materiality, direction and type filters (cards reconcile to the list)
        var base = afterDir.filter(function (i) { return !active.length || active.indexOf(i.type) !== -1; });
        var facs = {}, adv = {}, pos = {};
        base.forEach(function (i) { facs[i.ccn] = 1; if (Monthly.isAdverse(i)) adv[i.ccn] = 1; if (Monthly.isFavorable(i)) pos[i.ccn] = 1; });
        var mixedN = Object.keys(adv).filter(function (c) { return pos[c]; }).length;
        var upAll = base.filter(CARDS.up).length, downAll = base.filter(CARDS.down).length;
        var upNet = base.filter(function (i) { return i.type === 'overall' && mcNet(i) > 0; }).length, downNet = base.filter(function (i) { return i.type === 'overall' && mcNet(i) < 0; }).length;
        var evCount = function (t) { return base.filter(function (i) { return i.type === t; }).reduce(function (s, i) { return s + (i.events || []).length; }, 0); };
        var fineDollars = base.filter(function (i) { return i.type === 'fines'; }).reduce(function (s, i) { return s + i.events.reduce(function (x, e) { return x + (e.amount || 0); }, 0); }, 0);
        var nFac = function (t) { return base.filter(function (i) { return i.type === t; }).length; };
        var origN = base.filter(function (i) { return !i.additional; }).length, addN = base.length - origN;
        var origFac = Object.keys(base.reduce(function (m, i) { if (!i.additional) m[i.ccn] = 1; return m; }, {})).length;
        var pl = function (n, one, many) { return fmt(n, 0) + ' ' + (n === 1 ? one : many); };
        function card(id, k, v, s) {
          return '<button class="tile mccard' + (st.card === id ? ' on' : '') + '" data-card="' + id + '"><div class="k">' + k + '</div><div class="v">' + v + '</div>' + (s ? '<div class="s">' + s + '</div>' : '') + '</button>';
        }
        var states = {}, chains = {};
        S.index.forEach(function (r) { states[r[IX.state]] = 1; if (r[IX.chain]) chains[r[IX.chain]] = 1; });
        if (st.chainWhen === 'start') Object.keys(tl.aff || {}).forEach(function (c) { var x = Monthly.chainAt(tl, c, a); if (x && x.name) chains[x.name] = 1; });
        var relOpts = function (sel, max, min) {
          return tl.releases.map(function (r, i) { return i > max || i < min ? '' : '<option value="' + i + '"' + (i === sel ? ' selected' : '') + '>' + relLabel(r) + (r[1] ? ' (published ' + fdate(r[1]).replace(/<[^>]+>/g, '') + ')' : '') + '</option>'; }).join('');
        };
        var gapTxt = res.meta.gaps.length ? '<div class="callout">CMS published no monthly release for ' + res.meta.gaps.map(function (g) { return monthLabel(g + '-01'); }).join(', ') + ' within this period. Nothing is interpolated: events CMS first published after a missing month are dated to the next release it did publish.</div>' : '';
        var oc = res.meta.occ.counts, operating = res.meta.occ.compared ? 'Occupancy and staffing compare ' + quarterTxt(res.meta.occ.from) + ' (in the start release) with ' + quarterTxt(res.meta.occ.to) + ' (in the end release), nationwide: occupancy changed at ' + fmt(oc.occ.changed + oc.occ.below, 0) + ' facilities (' + fmt(oc.occ.changed, 0) + ' at or above the threshold), unchanged at ' + fmt(oc.occ.unchanged, 0) + ', not comparable at ' + fmt(oc.occ.unavailable, 0) + '; nurse staffing changed at ' + fmt(oc.hprd.changed + oc.hprd.below, 0) + ' (' + fmt(oc.hprd.changed, 0) + ' at or above the threshold), unchanged at ' + fmt(oc.hprd.unchanged, 0) + ', not comparable at ' + fmt(oc.hprd.unavailable, 0) + '.' + (res.meta.partial ? ' ' + fmt(res.meta.partial, 0) + ' facilities nationwide were on CMS\'s list for part of the period only and are compared over that part.' : '')
          : 'Occupancy and staffing are not compared: both releases report the same quarter (' + quarterTxt(res.meta.occ.to) + '), so there is no new figure.';
        var h = printHead('Monthly Changes') + '<div class="phead"><div><h1>Monthly Changes</h1><div class="sub">' + esc(relFull(RA)) + '<br>compared with ' + esc(relFull(RB)) + '</div></div>' +
          '<div class="controls noprint"><button id="mcxlsx">Download Excel</button><button onclick="window.print()">Print / PDF</button></div></div>' +
          '<div class="card noprint mcctl"><div class="controls">' +
          '<label class="small">Period <select id="mcpreset">' + MC_PRESETS.map(function (p) { return '<option value="' + p[0] + '"' + (st.preset === p[0] ? ' selected' : '') + '>' + p[1] + '</option>'; }).join('') + '</select></label>' +
          (st.preset === 'custom' ? '<label class="small">From <select id="mcfrom">' + relOpts(a, b - 1, 0) + '</select></label><label class="small">To <select id="mcto">' + relOpts(b, last, 1) + '</select></label>' : '') +
          '<label class="small">Facilities <select id="mcscope"><option value="all">All facilities</option>' +
          (S.shared.length ? '<option value="bravo">All portfolios</option>' + S.shared.map(function (p) { return '<option value="shared:' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('') : '') +
          (saved.length ? '<option value="mine">Portfolios on this device only</option>' : '') + saved.map(function (p) { return '<option value="' + esc(p.id) + '">' + esc(p.name) + '</option>'; }).join('') + '</select></label>' +
          '<span class="mcseg" role="group" aria-label="Changes to show">' + [['all', 'All changes'], ['material', 'Material changes'], ['adverse', 'Adverse changes only']].map(function (m) { return '<button data-mode="' + m[0] + '" class="' + (st.mode === m[0] ? 'on' : '') + '">' + m[1] + '</button>'; }).join('') + '</span>' +
          '<span class="mcseg" role="group" aria-label="Group by">' + [['facility', 'By facility'], ['type', 'By change type']].map(function (m) { return '<button data-view="' + m[0] + '" class="' + (st.view === m[0] ? 'on' : '') + '">' + m[1] + '</button>'; }).join('') + '</span>' +
          '</div><div class="controls" style="margin-top:8px">' +
          '<input id="mcq" type="search" placeholder="Facility name or CCN" value="' + esc(st.q) + '" aria-label="Search for a facility">' +
          '<select id="mcstate" aria-label="State"><option value="">All states</option>' + Object.keys(states).sort().map(function (s) { return '<option' + (st.state === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select>' +
          '<select id="mcchain" aria-label="CMS chain"><option value="">All chains</option>' + Object.keys(chains).sort().map(function (s) { return '<option' + (st.chain === s ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') + '</select>' +
          '<select id="mcchainwhen" aria-label="Chain affiliation as of"><option value="current"' + (st.chainWhen !== 'start' ? ' selected' : '') + '>Chain: current affiliation</option><option value="start"' + (st.chainWhen === 'start' ? ' selected' : '') + '>Chain: affiliation at the start of the period</option></select>' +
          '<select id="mcrating" aria-label="Current overall rating"><option value="">Any current rating</option>' + ['5', '4', '3', '2', '1', 'nr'].map(function (v) { return '<option value="' + v + '"' + (st.rating === v ? ' selected' : '') + '>' + (v === 'nr' ? 'Not rated' : v + ' star' + (v === '1' ? '' : 's')) + ' now</option>'; }).join('') + '</select>' +
          '<select id="mctier" aria-label="Current risk tier"><option value="">Any current risk tier</option>' + S.lookups.risk.tiers.map(function (t, i) { return '<option value="' + i + '"' + (st.tier === String(i) ? ' selected' : '') + '>' + esc(t[2]) + '</option>'; }).join('') + '</select>' +
          '<select id="mcdir" aria-label="Developments"><option value="">Positive, adverse or mixed</option><option value="adverse"' + (st.direction === 'adverse' ? ' selected' : '') + '>Adverse only</option><option value="positive"' + (st.direction === 'positive' ? ' selected' : '') + '>Positive only</option><option value="mixed"' + (st.direction === 'mixed' ? ' selected' : '') + '>Mixed</option><option value="neutral"' + (st.direction === 'neutral' ? ' selected' : '') + '>No direction (informational)</option></select>' +
          '<button id="mcclear">Clear all filters</button></div></div>' +
          '<p class="printonly small muted">Filters: ' + esc(mcFilterText(st, S.lookups.risk.tiers)) + '</p>' +
          gapTxt +
          '<div class="tiles mctiles">' +
          card('facilities', 'Facilities with changes', fmt(Object.keys(facs).length, 0), 'unique facilities' + (addN ? ' · ' + fmt(origFac, 0) + ' with original-category changes' : '')) +
          card('total', 'Total changes', fmt(base.length, 0), 'one per facility and type' + (addN ? ' · ' + fmt(origN, 0) + ' original + ' + fmt(addN, 0) + ' additional' : '')) +
          card('adverse', 'Facilities with adverse changes', fmt(Object.keys(adv).length, 0), 'including downgrades during the period' + (mixedN ? ' · ' + fmt(mixedN, 0) + ' mixed, also counted as positive' : '')) +
          card('positive', 'Facilities with positive changes', fmt(Object.keys(pos).length, 0), 'including upgrades during the period') +
          card('up', 'Overall rating upgrades', fmt(upAll, 0), (upAll === 1 ? 'facility' : 'facilities') + ' · ' + fmt(upNet, 0) + ' net, start to end' + (upAll - upNet ? ' · ' + fmt(upAll - upNet, 0) + ' only during the period' : '')) +
          card('down', 'Overall rating downgrades', fmt(downAll, 0), (downAll === 1 ? 'facility' : 'facilities') + ' · ' + fmt(downNet, 0) + ' net, start to end' + (downAll - downNet ? ' · ' + fmt(downAll - downNet, 0) + ' only during the period' : '')) +
          card('ij', 'New immediate jeopardy', fmt(nFac('ij'), 0), (nFac('ij') === 1 ? 'facility' : 'facilities') + ' · ' + pl(evCount('ij'), 'citation', 'citations')) +
          card('harm', 'New actual harm', fmt(nFac('harm'), 0), (nFac('harm') === 1 ? 'facility' : 'facilities') + ' · ' + pl(evCount('harm'), 'citation', 'citations')) +
          card('fines', 'New fines', fmt(nFac('fines'), 0), (nFac('fines') === 1 ? 'facility' : 'facilities') + ' · ' + pl(evCount('fines'), 'fine', 'fines') + ' · ' + usd(fineDollars)) +
          card('denials', 'New payment denials', fmt(nFac('denials'), 0), (nFac('denials') === 1 ? 'facility' : 'facilities') + ' · ' + pl(evCount('denials'), 'denial', 'denials')) +
          card('sff', 'Special Focus status changes', fmt(nFac('sff'), 0), nFac('sff') === 1 ? 'facility' : 'facilities') +
          card('tx', 'New ownership transactions', fmt(evCount('tx'), 0), pl(nFac('tx'), 'facility', 'facilities') + ' · newly reported or effective in the period') + '</div>' +
          '<div class="card"><div class="controls noprint" id="mctypes">' + MC_TYPES.map(function (t) {
            return '<label class="cb"><input type="checkbox" value="' + t[0] + '"' + (st.types[t[0]] ? ' checked' : '') + '> ' + t[1] + ' <span class="muted">(' + (counts[t[0]] || 0) + ')</span></label>';
          }).join('') + '</div>' +
          '<p class="muted small">' + pl(shown.length, 'change', 'changes') + ' at ' + pl(Object.keys(shown.reduce(function (m, i) { m[i.ccn] = 1; return m; }, {})).length, 'facility', 'facilities') +
          (st.card ? ' · card filter on: <a href="#" id="mccardoff">show all</a>' : '') + '. ' + esc(operating) + '</p>' +
          '<div id="mclist"></div>' + mcMethod(res, tl, TH) + '</div>';
        app.innerHTML = h;
        setPrintFooter('Bravo Capital · SNF Analytics · Monthly Changes · CMS release ' + RA[0] + ' to ' + RB[0], true);
        var list = document.getElementById('mclist');
        var facOrder = Object.keys(shown.reduce(function (m, i) { m[i.ccn] = 1; return m; }, {}));
        var groups = {};
        shown.forEach(function (i) { (groups[i.ccn] = groups[i.ccn] || []).push(i); });
        var rank = { adverse: 0, mixed: 1, neutral: 2, positive: 3 };
        facOrder.sort(function (x, y) {
          return rank[Monthly.facilityDirection(groups[x])] - rank[Monthly.facilityDirection(groups[y])] || (map[x] ? map[x][1] : x).localeCompare(map[y] ? map[y][1] : y);
        });
        var typeOrder = {};
        MC_TYPES.forEach(function (t, i) { typeOrder[t[0]] = i; });
        var pageSize = 150, showing = pageSize;
        var former = {}; (occ.x || []).forEach(function (x) { former[x[0]] = x[1]; });
        function facName(c) { var r = map[c]; return r ? r[1] : former[c] || 'CCN ' + c; }
        function facilityCard(c) {
          var r = map[c], its = groups[c].slice().sort(function (x, y) { return typeOrder[x.type] - typeOrder[y.type]; }), dir = Monthly.facilityDirection(its);
          var chainNow = r ? r[IX.chain] : '', chainStart = (Monthly.chainAt(tl, c, a) || {}).name || '', moves = Monthly.chainChanges(tl, c, a, b);
          var txs = its.filter(function (i) { return i.type === 'tx'; }).reduce(function (l, i) { return l.concat(i.events.filter(function (e) { return e.effective; })); }, []);
          var opLines = [];
          txs.forEach(function (e) {
            opLines.push('Change of ownership reported by CMS, effective ' + fdate(e.date) + ' (' + esc(e.buyer) + ' from ' + esc(e.seller) + '). Results dated before ' + fdate(e.date) + ' predate this transaction.');
          });
          moves.forEach(function (m) {
            var when = ' in the release of ' + relLabel(tl.releases[m.at]);
            if (m.kind === 'reported') opLines.push('CMS began reporting a chain affiliation (' + esc(m.to) + ')' + when + ', where none was reported before. This is newly available information, not evidence of an operator change.');
            else opLines.push('CMS chain affiliation changed during this period (' + esc(m.from) + ' → ' + esc(m.to || 'none reported') + when + '). Confirm operator continuity before attributing historical performance.');
          });
          var opNote = opLines.length ? '<div class="callout small" style="margin:8px 0">' + opLines.join('<br>') + '</div>' : '';
          var partNote = its.some(function (i) { return i.partial; }) ? (function () {
            var p = its.filter(function (i) { return i.partial; })[0].partial;
            return '<p class="callout small" style="margin:8px 0">Partial coverage: this facility was on CMS\'s list for part of the period only. Changes are evaluated from ' + esc(relLabel(tl.releases[p.from])) + ' to ' + esc(relLabel(tl.releases[p.to])) +
              '. Citations, fines and denials already on file when it was first listed are not counted as new.</p>';
          })() : '';
          var badge = { adverse: '<span class="chip bad">Adverse</span>', positive: '<span class="chip good">Positive</span>', mixed: '<span class="chip warn">Mixed</span>', neutral: '<span class="chip">Informational</span>' }[dir];
          return '<details class="mcfac printopen" data-ccn="' + esc(c) + '"' + (st.open[c] || facOrder.length <= 12 ? ' open' : '') + '><summary><span class="mcname"><a href="#/f/' + esc(c) + '">' + esc(facName(c)) + '</a></span> ' + badge +
            ' <span class="muted small">' + esc(r ? r[IX.city] + ', ' + r[IX.state] : '') + ' · CCN ' + esc(c) + (memb[c] ? ' · ' + esc(memb[c].join(', ')) : '') + (chainNow ? ' · ' + esc(chainNow) : '') +
            ' · ' + its.length + (its.length === 1 ? ' change' : ' changes') + '</span></summary>' + partNote + opNote +
            (st.chainWhen === 'start' && chainStart !== chainNow ? '<p class="muted small">Chain at the start of the period: ' + esc(chainStart || 'none') + '.</p>' : '') +
            '<div class="scroll"><table class="mctab"><thead><tr><th>Metric</th><th>Start</th><th>End</th><th>Change</th></tr></thead><tbody>' +
            its.map(function (i) {
              var cells = mcCells(i, tl);
              return '<tr><td>' + mcArrow(i) + esc(cells[0]) + mcChips(i) + '</td><td>' + esc(cells[1]) + '</td><td>' + esc(cells[2]) + '</td><td>' + esc(cells[3]) + '</td></tr>';
            }).join('') + '</tbody></table></div></details>';
        }
        function drawList() {
          if (!shown.length) { list.innerHTML = '<p>No changes for the selected period and filters.</p>'; return; }
          if (st.view === 'facility') {
            list.innerHTML = '<div class="controls noprint" style="margin-bottom:8px"><button id="mcexp">Expand all</button><button id="mccol">Collapse all</button></div>' +
              facOrder.slice(0, showing).map(facilityCard).join('') +
              (facOrder.length > showing ? '<p class="noprint"><button id="mcmore">Show ' + Math.min(pageSize, facOrder.length - showing) + ' more facilities</button> <span class="muted small">' + fmt(facOrder.length - showing, 0) + ' not shown. The Excel file has all of them.</span></p><p class="printonly muted small">' + fmt(facOrder.length - showing, 0) + ' more facilities are in the Excel file.</p>' : '');
            document.getElementById('mcexp').onclick = function () { Array.prototype.forEach.call(list.querySelectorAll('details.mcfac'), function (d) { d.open = true; st.open[d.dataset.ccn] = 1; }); };
            document.getElementById('mccol').onclick = function () { Array.prototype.forEach.call(list.querySelectorAll('details.mcfac'), function (d) { d.open = false; }); st.open = {}; };
            Array.prototype.forEach.call(list.querySelectorAll('details.mcfac'), function (d) { d.addEventListener('toggle', function () { if (d.open) st.open[d.dataset.ccn] = 1; else delete st.open[d.dataset.ccn]; }); });
            var more = document.getElementById('mcmore');
            if (more) more.onclick = function () { showing += pageSize; drawList(); };
          } else {
            var rows = shown.slice().sort(function (x, y) { return typeOrder[x.type] - typeOrder[y.type] || facName(x.ccn).localeCompare(facName(y.ccn)); });
            var cap = Math.max(500, showing * 3);
            list.innerHTML = '<div class="scroll tall"><table><thead><tr><th>Change</th><th>Facility</th><th>State</th><th>Start</th><th>End</th><th>Detail</th></tr></thead><tbody>' +
              rows.slice(0, cap).map(function (i) {
                var r = map[i.ccn], cells = mcCells(i, tl);
                return '<tr><td>' + esc(cells[0]) + (i.material ? '' : ' <span class="chip tiny">minor</span>') + '</td><td><a href="#/f/' + esc(i.ccn) + '">' + esc(facName(i.ccn)) + '</a><div class="muted small">' + esc(i.ccn) + (r ? ' · ' + esc(r[IX.city]) : '') + '</div></td><td>' + esc(r ? r[IX.state] : '') +
                  mcChips(i) + '</td><td>' + esc(cells[1]) + '</td><td>' + esc(cells[2]) + '</td><td>' + mcArrow(i) + esc(cells[3]) + '</td></tr>';
              }).join('') + '</tbody></table></div>' + (rows.length > cap ? '<p class="muted small">Showing the first ' + fmt(cap, 0) + ' of ' + fmt(rows.length, 0) + '. The Excel file has all of them.</p>' : '');
          }
        }
        drawList();
        // controls
        function on(id, ev, fn) { var el = document.getElementById(id); if (el) el.addEventListener(ev, fn); }
        on('mcpreset', 'change', function () {
          st.preset = this.value;
          if (st.preset === 'custom') { st.to = b; st.from = a; }
          draw();
        });
        on('mcfrom', 'change', function () { st.from = +this.value; draw(); });
        on('mcto', 'change', function () { st.to = +this.value; if (st.from >= st.to) st.from = st.to - 1; draw(); });
        var sel = document.getElementById('mcscope'); sel.value = st.scope; if (sel.value !== st.scope) { st.scope = 'all'; sel.value = 'all'; }
        sel.addEventListener('change', function () { st.scope = sel.value; draw(); });
        Array.prototype.forEach.call(document.querySelectorAll('[data-mode]'), function (bt) { bt.onclick = function () { st.mode = bt.dataset.mode; draw(); }; });
        Array.prototype.forEach.call(document.querySelectorAll('[data-view]'), function (bt) { bt.onclick = function () { st.view = bt.dataset.view; draw(); }; });
        Array.prototype.forEach.call(document.querySelectorAll('[data-card]'), function (bt) { bt.onclick = function () { st.card = st.card === bt.dataset.card ? '' : bt.dataset.card; draw(); }; });
        on('mccardoff', 'click', function (e) { e.preventDefault(); st.card = ''; draw(); });
        var qt;
        on('mcq', 'input', function () { var v = this.value; clearTimeout(qt); qt = setTimeout(function () { st.q = v; draw(); var el = document.getElementById('mcq'); el.focus(); el.setSelectionRange(v.length, v.length); }, 250); });
        on('mcstate', 'change', function () { st.state = this.value; draw(); });
        on('mcchain', 'change', function () { st.chain = this.value; draw(); });
        on('mcchainwhen', 'change', function () { st.chainWhen = this.value; draw(); });
        on('mcrating', 'change', function () { st.rating = this.value; draw(); });
        on('mctier', 'change', function () { st.tier = this.value; draw(); });
        on('mcdir', 'change', function () { st.direction = this.value; draw(); });
        on('mcclear', 'click', function () { Object.assign(st, { q: '', state: '', chain: '', chainWhen: 'current', rating: '', tier: '', direction: '', types: {}, card: '', mode: 'all', scope: 'all' }); draw(); });
        Array.prototype.forEach.call(document.querySelectorAll('#mctypes input'), function (cb) { cb.addEventListener('change', function () { st.types[cb.value] = cb.checked; draw(); }); });
        Array.prototype.forEach.call(document.querySelectorAll('#mcth input'), function (inp) {
          inp.addEventListener('change', function () {
            var t = mcThresholds(), v = parseFloat(inp.value);
            if (!(v >= 0)) return;
            t[inp.dataset.k] = v;
            try { localStorage.setItem(MC_TH, JSON.stringify(t)); } catch (e) { /* this visit only */ }
            TH = t; cache = {}; draw();
          });
        });
        on('mcthreset', 'click', function () { try { localStorage.removeItem(MC_TH); } catch (e) { /* nothing saved */ } TH = mcThresholds(); cache = {}; draw(); });
        document.getElementById('mcxlsx').addEventListener('click', function () {
          var filters = mcFilterText(st, S.lookups.risk.tiers);
          var facRows = facOrder.map(function (c) {
            var its = groups[c], r = map[c] || [];
            var pick = function (f) { return its.filter(f).map(function (i) { return MC_LABEL[i.type]; }).join('; '); };
            return [c, facName(c), r[IX.city] || '', r[IX.state] || '', (memb[c] || []).join(', '), r[IX.chain] || '', Monthly.facilityDirection(its), its.length, pick(Monthly.isAdverse), pick(Monthly.isFavorable), pick(function (i) { return !Monthly.isAdverse(i) && !Monthly.isFavorable(i); })];
          });
          var detail = [];
          facOrder.forEach(function (c) {
            var r = map[c] || [];
            groups[c].slice().sort(function (x, y) { return typeOrder[x.type] - typeOrder[y.type]; }).forEach(function (i) {
              var cells = mcCells(i, tl), evd = (i.events || []).map(function (e) { return e.date; }).filter(Boolean).join(', ');
              detail.push([c, facName(c), r[IX.state] || '', (memb[c] || []).join(', '), cells[0], i.additional ? 'Additional' : 'Original', cells[1], cells[2], i.dir === 'good' ? 'Positive' : i.dir === 'bad' ? 'Adverse' : 'None', mcMovesTxt(i), i.material ? 'Yes' : 'No', i.partial ? 'Partial: ' + relLabel(tl.releases[i.partial.from]) + ' to ' + relLabel(tl.releases[i.partial.to]) : 'Full period', evd, cells[3]]);
            });
          });
          var sumRows = [['Start release', relFull(RA)], ['End release', relFull(RB)], ['Months with no CMS release', res.meta.gaps.join(', ') || 'None'], ['Filters', filters],
            ['Facilities with changes', Object.keys(facs).length], ['Total changes (one per facility and type)', base.length], ['  Original categories', origN], ['  Additional categories', addN],
            ['Facilities with adverse changes', Object.keys(adv).length], ['Facilities with positive changes', Object.keys(pos).length],
            ['Overall rating upgrades (net)', base.filter(CARDS.up).length], ['Overall rating downgrades (net)', base.filter(CARDS.down).length],
            ['New immediate jeopardy: facilities', nFac('ij')], ['New immediate jeopardy: citations', evCount('ij')], ['New actual harm: facilities', nFac('harm')], ['New actual harm: citations', evCount('harm')],
            ['New fines: facilities', nFac('fines')], ['New fines: count', evCount('fines')], ['New fines: dollars (as published at the end release)', fineDollars],
            ['New payment denials: facilities', nFac('denials')], ['New payment denials: count', evCount('denials')], ['Special Focus status changes', nFac('sff')],
            ['New ownership transactions', evCount('tx')], ['Operating comparison', operating]];
          exportXlsx('Monthly_Changes_' + RA[0] + '_to_' + RB[0] + '.xlsx', [
            { name: 'Executive Summary', title: 'Monthly Changes: CMS release ' + RA[0] + ' to ' + RB[0], note: filters + '.', boldFirst: true, noFilter: true,
              columns: [{ header: 'Item', width: 52 }, { header: 'Value', width: 70, wrap: true, fmt: '#,##0' }], rows: sumRows },
            { name: 'Facility Summary', title: 'One row per facility', note: filters + '.',
              columns: [{ header: 'CCN', width: 9 }, { header: 'Facility', width: 40 }, { header: 'City', width: 16 }, { header: 'State', width: 7 }, { header: 'Portfolio', width: 22 }, { header: 'CMS chain (current)', width: 28 },
                { header: 'Direction', width: 11 }, { header: 'Changes', width: 9, fmt: '0' }, { header: 'Adverse', width: 40, wrap: true }, { header: 'Positive', width: 40, wrap: true }, { header: 'Informational', width: 30, wrap: true }], rows: facRows },
            { name: 'Detailed Changes', title: 'One row per change', note: filters + '.',
              columns: [{ header: 'CCN', width: 9 }, { header: 'Facility', width: 36 }, { header: 'State', width: 7 }, { header: 'Portfolio', width: 20 }, { header: 'Category', width: 30 }, { header: 'Category group', width: 11 },
                { header: 'Start', width: 16 }, { header: 'End', width: 16 }, { header: 'Net direction', width: 11 }, { header: 'Moves during period', width: 16 }, { header: 'Material', width: 9 }, { header: 'Coverage', width: 22, wrap: true }, { header: 'Event dates', width: 22, wrap: true }, { header: 'Detail', width: 90, wrap: true }], rows: detail },
            { name: 'Methodology', title: 'Definitions, thresholds, sources and limitations', noFilter: true,
              columns: [{ header: 'Topic', width: 34 }, { header: 'Explanation', width: 120, wrap: true }], rows: mcMethodRows(res, tl, TH), boldFirst: true }
          ], this);
        });
      }
      draw();
    }).catch(function (e) { app.innerHTML = '<div class="card"><h1>Monthly Changes</h1><p>' + esc(e.message) + '</p></div>'; });
  }
  function mcFilterText(st, tiers) {
    var f = [];
    f.push({ all: 'All changes', material: 'Material changes', adverse: 'Adverse changes only' }[st.mode]);
    f.push(st.scope === 'all' ? 'All facilities' : st.scope === 'bravo' ? 'All portfolios' : 'Portfolio: ' + ((S.shared.filter(function (p) { return 'shared:' + p.id === st.scope; })[0] || loadPortfolios().filter(function (p) { return p.id === st.scope; })[0] || { name: st.scope }).name));
    if (st.q) f.push('Search: ' + st.q);
    if (st.state) f.push('State: ' + st.state);
    if (st.chain) f.push('Chain (' + (st.chainWhen === 'start' ? 'at the start of the period' : 'current') + '): ' + st.chain);
    if (st.rating) f.push('Current overall rating: ' + (st.rating === 'nr' ? 'not rated' : st.rating));
    if (st.tier) f.push('Current risk tier: ' + tiers[+st.tier][2]);
    if (st.direction) f.push('Developments: ' + st.direction);
    var t = Object.keys(st.types).filter(function (k) { return st.types[k]; });
    if (t.length) f.push('Types: ' + t.map(function (k) { return MC_LABEL[k]; }).join(', '));
    if (st.card) f.push('Summary card: ' + st.card);
    return f.join(' · ');
  }
  function mcMethodRows(res, tl, TH) {
    var first = tl.releases[0], m = res.meta;
    return [
      ['Comparison', 'Net changes compare the value CMS published in the start release with the value in the end release. Moves in between are tracked separately: a rating that fell and recovered (3 stars to 1 and back to 3), or improved overall after an intervening downgrade, is shown with its full history, counts as adverse under "Adverse changes only", and makes the facility mixed. A rating CMS did not publish (suppressed) is never treated as zero stars or as a downgrade. Events (citations, fines, payment denials, ownership transactions) are counted once, in the release where CMS first published them.'],
      ['Partial coverage', 'A facility added to or removed from CMS\'s list during the period keeps its "Added to CMS list" or "Removed from CMS list" entry and is also compared over the part of the period it was listed, from its first to its last listed release in the period. Citations, fines and denials already on file when it was first listed are not counted as new. The facility card states the part of the period evaluated.'],
      ['Releases and dates', 'Each release is identified by its CMS processing date. The publication date is the CMS archive date of the first posting of that release, or the release date in CMS\'s catalog for releases this site read when they came out. For October 2026, the one release where both are available, they agree. History covers ' + tl.releases.length + ' releases from ' + first[0] + '.'],
      ['Months with no release', m.gaps.length ? 'CMS published no release for ' + m.gaps.join(', ') + ' in this period. Nothing is interpolated.' : 'None in this period.'],
      ['Events that left and returned', 'CMS sometimes drops a citation, fine or payment denial from its files and publishes it again in a later release. Within a period it is counted once, with the release it first appeared in and a note that it was published again. One that was on file before the period, was absent at the start release and returned during the period is listed as new (as the release-to-release comparison does), with a note of when it was previously on file.'],
      ['Newly reported events', 'An event dated before the start release (a survey, penalty date or effective date on or before the start processing date) that CMS first published during the period is included and labeled newly reported.'],
      ['Serious citations', 'Health citations at scope and severity G or higher, matched by facility, survey date and tag. A citation raised to immediate jeopardy (J, K or L) counts as a new immediate jeopardy.'],
      ['Fines and payment denials', 'A fine is matched by its CMS Fine ID. CMS added the Fine ID in June 2026; earlier fines are matched by penalty date, so two fines on one date for one facility cannot be told apart before then. The Fine ID shown is the one CMS had published by the end release, so a comparison ending before June 2026 shows none. A changed amount on an existing fine is a revision, not a new fine. Payment denials are matched by penalty date and start date; a longer denial is an adverse, material revision, a shorter one a favorable revision, and both are kept apart from new denials. A fine or denial first published during the period is counted once as new, at its end-release amount or length; any later revision in the same period is also listed under Fine amount revised or Payment denial length revised, with the original figure, each revision and its CMS publication date, so an extension is identified whether the penalty was first published before or during the period. Amounts are as published at the end release.'],
      ['Materiality (internal screening assumptions, not HUD requirements)', 'Fine revision: ' + usd(TH.fineRevision) + ' or more in one revision. Occupancy: ' + TH.occupancyPts + ' percentage points or more. Total nurse staffing hours per resident day: ' + TH.hprdPct + '% or more. Certified beds: ' + TH.beds + ' beds or more. A movement exactly at a threshold qualifies. Occupancy and staffing movements are measured to one decimal, as shown (0.1 percentage point, 0.1%), so a movement shown as 5.0 meets a threshold of 5 and one shown as 0.0 is unchanged; other values are compared after rounding to six decimals, so floating point error cannot exclude a movement. Unchanged values are never listed. New fines are material at any amount. All rating, Special Focus, abuse icon, citation, penalty, payment denial revision, ownership and list changes are material. "All changes" lists every change, including those below a threshold, which are labeled.'],
      ['Occupancy and staffing', 'Compared by the quarter CMS reports in each release (from its Data Collection Intervals file). Two releases reporting the same quarter give no change: repeated quarterly figures are not turned into monthly movements. Values are from CMS\'s Payroll Based Journal quarterly data as reconstructed for this site; occupancy is residents over certified beds for that quarter (calculated, not a CMS figure). Every movement is listed under "All changes"; the thresholds decide which are material. ' + (res.meta.occ.compared ? 'In this period: occupancy changed at ' + fmt(res.meta.occ.counts.occ.changed, 0) + ' facilities at or above the threshold and ' + fmt(res.meta.occ.counts.occ.below, 0) + ' below it, was unchanged at ' + fmt(res.meta.occ.counts.occ.unchanged, 0) + ' and could not be compared at ' + fmt(res.meta.occ.counts.occ.unavailable, 0) + ' (a figure missing or above 100%); nurse staffing changed at ' + fmt(res.meta.occ.counts.hprd.changed, 0) + ' at or above the threshold and ' + fmt(res.meta.occ.counts.hprd.below, 0) + ' below it, was unchanged at ' + fmt(res.meta.occ.counts.hprd.unchanged, 0) + ' and could not be compared at ' + fmt(res.meta.occ.counts.hprd.unavailable, 0) + '.' : 'In this period both releases report the same quarter, so nothing is compared.')],
      ['Ownership transactions', 'From CMS\'s quarterly Skilled Nursing Facility Change of Ownership file. "Newly reported" means the transaction first appears in a file version whose CMS catalog date falls after the start release was published and on or before the end release was published. The catalog date can be later than the date on the file itself; the later date is used so nothing is counted before it was public. Matching of transactions to facilities uses the current files (see Data status).'],
      ['Chain and operator', 'The chain filter uses CMS\'s current chain affiliation unless "affiliation at the start of the period" is chosen. Three things are kept apart: a change of ownership reported in CMS\'s change of ownership file (results dated before its effective date predate the transaction); a change in the chain affiliation CMS reports (confirm operator continuity before attributing historical performance); and CMS beginning to report an affiliation where it reported none (newly available information, not evidence of a change). A facility\'s first release, a change of chain ID with the same name, and none to none are not shown. CMS\'s public data does not independently identify operating entities, so no change of operator is asserted from affiliation alone.'],
      ['Information as of the end release', 'Chain affiliations, Fine IDs, ratings, citations, amounts and ownership file versions are as CMS published them by the end release. Exceptions, from current files: facility names, matches of ownership transactions filed under longer enrollment identifiers (from the current Enrollments file), and quarterly staffing and census figures, which CMS can revise.'],
      ['Original and additional categories', 'Original categories are those on this page before Monthly Changes (ratings, Special Focus, abuse icon, citations, fines, denials, ownership flag, list changes). Additional categories are new: ownership transactions, certified beds, occupancy and staffing. They are counted separately so the original categories reconcile to the earlier release-to-release comparison.'],
      ['Sources', 'CMS Provider Data Catalog (Provider Information, Health Deficiencies, Penalties, Data Collection Intervals) and its monthly archives; CMS Skilled Nursing Facility Change of Ownership file (all quarterly versions); CMS Payroll Based Journal. Public data only.']
    ];
  }
  function mcMethod(res, tl, TH) {
    return '<details class="method"><summary>How changes are identified, and screening thresholds</summary>' +
      '<div class="controls noprint" id="mcth" style="margin:8px 0"><span class="small strong">Internal screening assumptions, not HUD requirements:</span>' +
      '<label class="small">Fine revision $ <input type="number" min="0" step="500" data-k="fineRevision" value="' + TH.fineRevision + '" style="width:90px"></label>' +
      '<label class="small">Occupancy pts <input type="number" min="0" step="0.5" data-k="occupancyPts" value="' + TH.occupancyPts + '" style="width:70px"></label>' +
      '<label class="small">Nurse staffing % <input type="number" min="0" step="1" data-k="hprdPct" value="' + TH.hprdPct + '" style="width:70px"></label>' +
      '<label class="small">Beds <input type="number" min="0" step="1" data-k="beds" value="' + TH.beds + '" style="width:70px"></label><button id="mcthreset">Reset</button></div>' +
      '<dl class="mcmethod">' + mcMethodRows(res, tl, TH).map(function (r) { return '<dt>' + esc(r[0]) + '</dt><dd>' + esc(r[1]) + '</dd>'; }).join('') + '</dl></details>';
  }

  /* ---------- Owner lookup ---------- */
  function getOwners() {
    if (!S.owners) S.owners = getJSON('data/owners.json');
    return S.owners;
  }
  function renderOwners() {
    app.innerHTML = '<div class="card"><h1>Owner lookup</h1><p class="muted">Search every owner, officer, director, and managing entity CMS reports, across all facilities. Names are matched exactly as CMS publishes them, so the same person or company can appear under more than one spelling.</p>' +
      '<div class="controls"><input id="oq" type="search" placeholder="Person or entity name" value="' + esc(S.oq || '') + '" autofocus></div><div id="ohits"><p class="muted">Loading ownership records…</p></div></div>';
    getOwners().then(function (O) {
      var oq = document.getElementById('oq');
      if (!oq) return;
      function draw() {
        S.oq = oq.value;
        var terms = oq.value.toLowerCase().split(/\s+/).filter(Boolean), box = document.getElementById('ohits');
        if (!terms.length) { box.innerHTML = '<p class="muted">' + O.names.length.toLocaleString() + ' names on file. Enter a name to search.</p>'; return; }
        var hits = [];
        for (var i = 0; i < O.names.length; i++) {
          var nm = O.names[i].toLowerCase();
          if (terms.every(function (t) { return nm.indexOf(t) !== -1; })) hits.push(i);
        }
        var fc = function (i) { var s = {}; O.links[i].forEach(function (l) { s[l[0]] = 1; }); return Object.keys(s).length; };
        hits = hits.map(function (i) { return [i, fc(i)]; }).sort(function (a, b) { return b[1] - a[1] || O.names[a[0]].localeCompare(O.names[b[0]]); });
        box.innerHTML = '<p class="muted small">' + hits.length.toLocaleString() + ' matching names' + (hits.length > 100 ? ', showing the 100 with the most facilities' : '') + '.</p>' +
          (hits.length ? '<div class="scroll"><table><thead><tr><th>Name</th><th>Type</th><th class="n">Facilities</th></tr></thead><tbody>' + hits.slice(0, 100).map(function (h) {
            return '<tr><td><a href="#/owner/' + encodeURIComponent(O.names[h[0]]) + '">' + esc(O.names[h[0]]) + '</a></td><td>' + (O.types[h[0]] === 'I' ? 'Individual' : O.types[h[0]] === 'O' ? 'Organization' : '') + '</td><td class="n">' + h[1] + '</td></tr>';
          }).join('') + '</tbody></table></div>' : '');
      }
      oq.addEventListener('input', draw);
      draw();
    }).catch(function (e) { document.getElementById('ohits').innerHTML = '<p>' + esc(e.message) + '</p>'; });
  }
  /* An owner or manager opens in the same view as a portfolio, with its CMS roles and track record added. */
  function renderOwner(name) {
    app.innerHTML = '<p class="muted">Loading ownership records…</p>';
    getOwners().then(function (O) {
      var i = O.names.indexOf(name);
      if (i === -1) { app.innerHTML = '<a class="back" href="#/owners">← Owner lookup</a><div class="card"><h1>Name not found</h1><p>No owner or manager named ' + esc(name) + ' is in the current CMS release.</p></div>'; return; }
      var roles = {}, since = {}, ccns = [];
      O.links[i].forEach(function (l) {
        var c = S.index[l[0]][0];
        if (!roles[c]) { roles[c] = []; ccns.push(c); }
        roles[c].push([O.roles[l[1]], l[2]]);
        if (l[3] && (!since[c] || l[3] < since[c])) since[c] = l[3];
      });
      drawPortfolio({ title: name, ccns: ccns, owner: { kind: O.types[i] === 'I' ? 'Individual' : O.types[i] === 'O' ? 'Organization' : 'Owner or manager', roles: roles, since: since } });
    }).catch(function (e) { app.innerHTML = '<div class="card"><h1>Owner lookup</h1><p>' + esc(e.message) + '</p></div>'; });
  }

  /* ---------- Risk score methodology ---------- */
  function renderRisk() {
    var R = S.lookups.risk, V = R.validation, pc = function (v, d) { return fmt(v * 100, d == null ? 1 : d) + '%'; };
    var p90 = Rollup.scoreAtPercentile(R.us_percentiles, 90), p75 = Rollup.scoreAtPercentile(R.us_percentiles, 75), p50 = Rollup.scoreAtPercentile(R.us_percentiles, 50);
    var h = printHead('Screening score methodology') + '<div class="phead"><div><h1>Regulatory screening score</h1><div class="sub">A Bravo screening aid, not a CMS figure and not a credit risk measure</div></div><div class="controls"><button onclick="window.print()">Print / PDF</button></div></div>' +
      '<div class="card"><h2>What it is</h2><p style="margin-top:0">A points score whose components add to exactly 100, where higher means more regulatory risk. Every input is a value CMS publishes or a simple count of published records, and every facility report shows the points behind its score.</p>' +
      '<p style="margin-bottom:0">It is a screening aid: it shows where to look first. It measures regulatory risk only. It has not been tested against credit outcomes such as defaults or operating losses, and it should not be used alone in a credit decision or a lender narrative.</p>' +
      '<p class="muted" style="margin-bottom:0">In the current release the median facility scores ' + p50 + ', the top quarter starts at ' + p75 + ', and the top 10% starts at ' + p90 + '.</p></div>';

    var tcount = Rollup.tierCounts(S.index, R.tiers), ttotal = tcount.reduce(function (a, b) { return a + b; }, 0);
    h += '<div class="card"><h2>Facilities in each tier today</h2><p class="muted" style="margin-top:0">All ' + ttotal.toLocaleString() + ' facilities in the CMS release of ' + fdate(S.manifest.processing_date) + '. These figures are recalculated with every CMS release.</p>' +
      '<div class="scroll"><table class="tiertable"><thead><tr><th>Tier</th><th>Score</th><th class="n">Facilities</th><th class="n">Share</th><th style="width:38%"></th></tr></thead><tbody>' +
      R.tiers.map(function (t, i) {
        var share = ttotal ? tcount[i] / ttotal : 0;
        return '<tr><td><span class="chip tier t' + i + '">' + esc(t[2]) + '</span></td><td>' + t[0] + (t[1] >= 100 ? ' and up, or any SFF or SFF candidate' : ' to ' + t[1]) + '</td><td class="n strong">' + tcount[i].toLocaleString() + '</td><td class="n strong">' + pc(share) + '</td>' +
          '<td><div class="tbar" role="img" aria-label="' + esc(t[2] + ': ' + pc(share).replace(/<[^>]+>/g, '')) + '"><i class="tsw t' + i + '" style="width:' + (share * 100).toFixed(1) + '%"></i></div></td></tr>';
      }).join('') +
      '<tr class="total"><td>All facilities</td><td></td><td class="n">' + ttotal.toLocaleString() + '</td><td class="n">100.0%</td><td></td></tr></tbody></table></div></div>';

    h += '<div class="card"><h2>How points are assigned</h2><div class="scroll"><table><thead><tr><th>Component</th><th class="n">Maximum</th><th>How points are earned</th></tr></thead><tbody>' +
      R.components.map(function (c) { return '<tr><td class="strong">' + esc(c[1]) + '</td><td class="n strong">' + c[3] + '</td><td>' + esc(c[2]) + '</td></tr>'; }).join('') +
      '<tr class="total"><td>Total</td><td class="n">' + R.components.reduce(function (a, c) { return a + c[3]; }, 0) + '</td><td></td></tr>' +
      '</tbody></table></div><p class="src">Citation points are rounded to a whole number. Older inspection cycles count less. A severe citation also raises CMS\'s survey score, so it affects the first component as well. Contract staffing and RN coverage use the daily Payroll Based Journal file and are left out when that file is unavailable. A facility with no published survey score gets no survey points.</p></div>';

    if (V) {
      var avgAuc = V.pooled_auc, cms = V.pooled_auc_cms;
      h += '<div class="sect"><span>How well it works <span class="muted" style="font-weight:400">· validation study run ' + fdate(V.run_date) + ' on scoring rules ' + esc(V.version.toLowerCase()) + '</span></span></div>' +
        '<div class="card"><p style="margin-top:0">Every facility was scored using only what CMS had published on October 1 of three different years. The following 12 months were then checked for a serious regulatory event: an immediate jeopardy citation or payment denial dated in that period, or new SFF or SFF candidate status.</p>' +
        '<div class="tiles" style="margin-bottom:6px">' +
        '<div class="tile"><div class="k">Ranking accuracy</div><div class="v">' + pc(avgAuc, 0) + '</div><div class="s">Given one facility that had an event and one that did not, the score ranks the event facility higher this often. 50% is a coin flip, 100% is perfect.</div></div>' +
        '<div class="tile"><div class="k">CMS weighted health score alone</div><div class="v">' + pc(cms, 0) + '</div><div class="s">The same test using only CMS\'s published survey score.</div></div>' +
        (V.prior_versions || []).map(function (pv) { return '<div class="tile"><div class="k">Earlier rules (' + esc(pv.name) + ')</div><div class="v">' + pc(pv.pooled_auc, 0) + '</div><div class="s">The same test on an earlier set of scoring rules.</div></div>'; }).join('') +
        '</div></div>';

      h += '<div class="card"><h2>Risk tiers</h2><p class="muted" style="margin-top:0">Tiers describe regulatory risk relative to other facilities. They say how closely to look, not whether a facility is acceptable. Even in the Very High Risk tier, most facilities had no serious event in the following year.</p><p style="margin-top:0"><b>Special Focus rule:</b> a Special Focus Facility or SFF candidate is always placed in the top tier, whatever its points. Its score still shows the points it earned.</p><div class="scroll"><table><thead><tr><th>Tier</th><th>Score</th>' +
        V.years.map(function (y) { return '<th class="n">Scored ' + fdate(y.as_of) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        V.years[0].tiers.map(function (t, i) {
          return '<tr><td><span class="chip tier t' + i + '">' + esc(t[0]) + '</span></td><td>' + t[1] + (t[2] >= 100 ? ' and up, or any SFF or SFF candidate' : ' to ' + t[2]) + '</td>' + V.years.map(function (y) { return '<td class="n"><span class="strong">' + pc(y.tiers[i][4]) + '</span> <span class="muted small">of ' + y.tiers[i][3].toLocaleString() + '</span></td>'; }).join('') + '</tr>';
        }).join('') + '</tbody></table></div><p class="src">Each cell is the share of facilities in that tier that had a serious event in the following 12 months, and the number of facilities in the tier.</p></div>';
      h += '<div class="card"><h2>Share of facilities with a serious event in the next 12 months, by score</h2><div class="scroll"><table><thead><tr><th>Score</th>' +
        V.years.map(function (y) { return '<th class="n">Scored ' + fdate(y.as_of) + '</th>'; }).join('') + '</tr></thead><tbody>' +
        V.years[0].bands.map(function (b, i) {
          return '<tr><td>' + b[0] + (b[1] >= 100 ? ' and up' : ' to ' + b[1]) + '</td>' + V.years.map(function (y) { return '<td class="n"><span class="strong">' + pc(y.bands[i][3]) + '</span> <span class="muted small">of ' + y.bands[i][2].toLocaleString() + '</span></td>'; }).join('') + '</tr>';
        }).join('') +
        '<tr class="total"><td>All facilities</td>' + V.years.map(function (y) { return '<td class="n">' + pc(y.event_rate) + ' <span class="muted small" style="font-weight:400">of ' + y.facilities.toLocaleString() + '</span></td>'; }).join('') + '</tr>' +
        '</tbody></table></div>' +
        '<div class="scroll" style="margin-top:16px"><table><thead><tr><th>Scoring date</th><th class="n">Ranking accuracy</th><th class="n">CMS score alone</th><th class="n">Events found in the top 10% of scores</th><th class="n">Event rate in the top 10%</th><th class="n">Event rate in the lowest 20%</th></tr></thead><tbody>' +
        V.years.map(function (y) { return '<tr><td>' + fdate(y.as_of) + '</td><td class="n strong">' + pc(y.auc) + '</td><td class="n">' + pc(y.auc_cms) + '</td><td class="n">' + pc(y.top10_share, 0) + '</td><td class="n">' + pc(y.top10_rate, 0) + '</td><td class="n">' + pc(y.bottom20_rate) + '</td></tr>'; }).join('') +
        '</tbody></table></div></div>';

      var comps = V.components.slice().sort(function (a, b) { return a.auc_without - b.auc_without; });
      h += '<div class="card"><h2>What each component contributes</h2><div class="scroll"><table><thead><tr><th>Component</th><th class="n">Facilities it applies to</th><th class="n">Event rate when it applies</th><th class="n">Event rate when it does not</th><th class="n">Accuracy lost if removed</th></tr></thead><tbody>' +
        comps.map(function (c) {
          var lost = -c.auc_without * 100;
          return '<tr><td class="strong">' + esc(c.label) + '</td><td class="n">' + pc(c.applies) + '</td><td class="n">' + (c.rate_with == null ? NA : pc(c.rate_with)) + '</td><td class="n">' + (c.rate_without == null ? NA : pc(c.rate_without)) + '</td><td class="n">' + (lost >= 0.05 ? fmt(lost, 1) + ' points' : '<span class="muted">None</span>') + '</td></tr>';
        }).join('') + '</tbody></table></div>' +
        '<p class="src">"Accuracy lost if removed" is the drop in ranking accuracy, in percentage points, when that component is taken out of the score. Components showing "None" still mark higher-risk facilities, but the survey score, staffing, and penalties already capture most of what they add. They are kept because the status itself matters to a lender.</p></div>';

      h += '<div class="card"><h2>How to read it</h2><ul style="margin:0;padding-left:18px">' +
        '<li><b>It sorts well, but it is not a forecast for one facility.</b> About ' + pc(1 - V.years[V.years.length - 1].top10_rate, 0) + ' of facilities in the top 10% of scores had no serious event in the following year, and most events happened outside the top 10%.</li>' +
        '<li><b>It is modestly better than CMS\'s own survey score.</b> Most of its power comes from that score plus staffing and penalties.</li>' +
        '<li><b>It measures regulatory risk.</b> It has not been tested against financial or credit outcomes.</li>' +
        '<li><b>The weights are underwriting judgment.</b> Reasonable changes to the points, including those for Special Focus status, severe citations, and staffing, did not change the ranking accuracy in testing. The points reflect how much each item matters to HUD and to a lender.</li>' +
        '<li><b>Older citations count less.</b> Facilities whose most recent immediate jeopardy citation was in the latest inspection cycle had later events more often than those whose only such citation was in an older cycle.</li>' +
        '<li><b>Fines and payment denials count less as they age.</b> A penalty in the last 12 months counts in full, one from 12 to 24 months ago counts half, and an older one counts a quarter. Adding this discount did not change the ranking accuracy.</li>' +
        '<li><b>A single recent severe citation outweighs the repeat flag.</b> The citation is the direct evidence; the repeat is a pattern on top of it.</li>' +
        '<li><b>Star rating trend is not used.</b> Facilities with a recent star decline had later events at the same rate as everyone else.</li></ul></div>';
    } else {
      h += '<div class="card"><h2>How well it works</h2><p style="margin:0">No validation study is on file for ' + esc(R.version) + '. The score should be treated as untested until one is run.</p></div>';
    }

    if (R.backtest && R.backtest.length) {
      h += '<div class="card"><h2>Ongoing check</h2><p style="margin-top:0" class="muted">Rerun at every refresh from the release history. It compares two releases about a year apart, which is a rougher measure than the dated study above: older events roll out of CMS\'s reporting windows, so events are undercounted. Contract staffing and RN coverage are not in the history and are left out.</p>' +
        R.backtest.map(function (b) {
          return '<h2 style="margin-top:16px;font-size:14px">Scored ' + fdate(b.as_of) + ', compared with ' + fdate(b.later) + ' <span class="muted" style="font-weight:400">· ' + b.facilities.toLocaleString() + ' facilities</span></h2><div class="scroll"><table><thead><tr><th>Group</th><th class="n">Score range</th><th class="n">Facilities</th><th class="n">Had a serious event</th></tr></thead><tbody>' +
            b.rows.map(function (r) { return '<tr><td>' + esc(r[0]) + '</td><td class="n">' + r[3] + ' to ' + r[4] + '</td><td class="n">' + r[1].toLocaleString() + '</td><td class="n strong">' + pc(r[2]) + '</td></tr>'; }).join('') + '</tbody></table></div>';
        }).join('') + '</div>';
    }
    app.innerHTML = h;
    setPrintFooter('Bravo Capital · SNF Analytics · Regulatory screening score methodology');
    window.scrollTo(0, 0);
  }

  /* ---------- Lender narrative draft ---------- */
  function narrativeDraft(f) {
    var asof = fdate(S.manifest.processing_date).replace(/^0/, '').replace(/\/0/, '/');
    var R = f.ratings, D = f.deficiencies, P = f.penalties;
    var gplus = D.filter(function (d) { return d[1] === 'H' && 'GHIJKL'.indexOf(d[3]) !== -1; }).length;
    var ij = D.filter(function (d) { return d[1] === 'H' && 'JKL'.indexOf(d[3]) !== -1; }).length;
    var rt = function (r) { return r[0] == null ? 'Not rated' : String(r[0]); };
    var d = function (s) { var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? (+m[2]) + '/' + (+m[3]) + '/' + m[1] : s; };
    var surveys = {};
    (f.surveys || []).forEach(function (x) {
      if (x[1].indexOf('Health') !== 0 && x[1] !== 'Infection Control') return;
      var kind = x[1] === 'Health Standard' ? 'annual' : x[1] === 'Health Complaint' ? 'complaint' : 'infection control';
      (surveys[x[0]] = surveys[x[0]] || []).push(kind);
    });
    // The POC column uses CMS's published correction date for each survey (the latest one when
    // a survey has several), which is what approved Bravo narratives carry in this column.
    var lines = Object.keys(surveys).sort().reverse().map(function (k) {
      var kinds = surveys[k].filter(function (v, i, a) { return a.indexOf(v) === i; });
      var cited = D.filter(function (x) { return x[1] === 'H' && x[0] === k; });
      var fixed = cited.filter(function (x) { return x[10]; }).map(function (x) { return x[10]; }).sort();
      if (!cited.length && kinds.indexOf('annual') === -1) return null;   // complaint or infection control visit with nothing cited
      var poc = !cited.length ? 'No deficiencies cited' : fixed.length ? d(fixed[fixed.length - 1]) :
        '[TBD - source needed: POC date, from the state survey documents; CMS shows no correction date for this survey]';
      return d(k) + ' (' + kinds.join(' and ') + ') | ' + poc;
    }).filter(Boolean);
    var money0 = function (v) { return '$' + Number(v || 0).toLocaleString('en-US', { maximumFractionDigits: 0 }); };
    var pen = (P.fines || 0) + (P.denials || 0) === 0 ?
      'Per CMS data as of ' + asof + ', the subject facility has not received any fines or payment denials within the last three years.' :
      'Per CMS data as of ' + asof + ', the subject facility has received ' + (P.fines || 0) + (P.fines === 1 ? ' fine' : ' fines') + (P.fines ? ' totaling ' + money0(P.fine_total) : '') + ' and ' + (P.denials || 0) + (P.denials === 1 ? ' payment denial' : ' payment denials') + ' within the last three years.';
    // "Has not been cited for abuse" is only true when CMS shows no abuse icon and no abuse-related
    // citation (F600, F602, F603) in the last three cycles. The icon alone has severity thresholds.
    var abuseCites = D.filter(function (x) { return x[1] === 'H' && /^F0?60[023]$/.test(x[2]); });
    var abuseText = f.abuse ? 'has been cited for abuse' : !abuseCites.length ? 'has not received any abuse-related citations during the past three survey cycles, does not currently display the CMS abuse icon,' :
      'does not currently display the CMS abuse icon, although CMS cited it under abuse-related tags within the last three survey cycles (' +
      abuseCites.map(function (x) { return x[2].replace(/^F0/, 'F') + ' on ' + d(x[0]) + ' at scope and severity ' + x[3]; }).join('; ') + '),';
    var sff = f.sff === 'SFF' ? 'is designated as a SFF' : f.sff === 'SFF Candidate' ? 'is listed as an SFF Candidate' : 'is neither designated as a SFF nor listed as an SFF Candidate';
    var summary = (R.overall[0] == null ? 'The subject facility does not currently have an overall CMS star rating.' : 'The subject is a ' + R.overall[0] + '-star facility.') +
      ' Over the last three survey cycles, it has ' + (gplus === 0 ? 'not received any citations at a scope and severity level of G or higher' : 'received ' + gplus + (gplus === 1 ? ' citation' : ' citations') + ' at a scope and severity level of G or higher' + (ij ? ', including ' + ij + ' at the immediate jeopardy level' : '')) + '.' +
      ' The facility ' + abuseText + ' and ' + sff + '.';
    var O = R.overall[0], Q = R.qm[0], anyPen = (P.fines || 0) + (P.denials || 0) > 0;
    var qoc = (O == null ? 'The subject does not currently have an overall CMS star rating' + (Q == null ? '.' : ' and has a Quality Measures rating of ' + Q + '.') :
      Q == null ? 'The subject has an overall CMS star rating of ' + O + '.' :
      O < 3 && Q >= 4 ? 'The subject has an overall CMS star rating of ' + O + '. Although the overall rating is below average, the facility\'s Quality Measures rating is ' + Q + '.' :
      'The subject has an overall CMS star rating of ' + O + ' and a Quality Measures rating of ' + Q + '.') +
      // CMS reports penalties over three years and deficiencies over three inspection cycles, so each keeps its own period.
      ' Over the past three years, the subject has ' + (anyPen ? 'incurred ' + (P.fines || 0) + (P.fines === 1 ? ' fine' : ' fines') + (P.fines ? ' totaling ' + money0(P.fine_total) : '') + ' and ' + (P.denials || 0) + (P.denials === 1 ? ' payment denial' : ' payment denials') : 'not incurred any penalties or payment denials') + '.' +
      ' Over the past three survey cycles, the subject has ' + (gplus === 0 ? 'not received any citations at a scope and severity level of G or higher' : 'received ' + gplus + (gplus === 1 ? ' citation' : ' citations') + ' at a scope and severity level of G or higher' + (ij ? ', including ' + ij + ' at the immediate jeopardy level' : '')) + '.' +
      ' The facility ' + abuseText + ' and ' + sff + '.';
    return ['Subject\'s State Surveys', '',
      'The star ratings for the subject facility, as of ' + asof + ', are as follows:', '',
      'Overall Rating | Health Inspection | Staffing | Quality',
      rt(R.overall) + ' | ' + rt(R.health) + ' | ' + rt(R.staffing) + ' | ' + rt(R.qm), '',
      'The application includes the following state surveys issued on the following dates over the last three (3) years of operations:', '',
      '3 Years of Survey Inspections', 'Date of survey/inspection | Date state issued letter approving POC'].concat(lines.length ? lines : ['[TBD - source needed: survey dates, from the state survey documents]']).concat(['',
      'Penalties:', pen, '', 'Summary:', summary, '', '',
      'Risk Factors bullet', '', 'Subject Quality of Care: ' + qoc]).join('\n');
  }

  /* One shared tooltip for chart marks (hover and keyboard focus). */
  var tip = document.createElement('div');
  tip.id = 'tip';
  document.body.appendChild(tip);
  function showTip(el, x, y) {
    tip.textContent = el.getAttribute('data-tip');
    tip.style.display = 'block';
    var w = tip.offsetWidth, hgt = tip.offsetHeight;
    tip.style.left = Math.max(8, Math.min(window.innerWidth - w - 8, x - w / 2)) + 'px';
    tip.style.top = Math.max(8, y - hgt - 12) + 'px';
  }
  document.addEventListener('mousemove', function (e) {
    var el = e.target.closest && e.target.closest('[data-tip]');
    if (el) showTip(el, e.clientX, e.clientY); else tip.style.display = 'none';
  });
  document.addEventListener('focusin', function (e) {
    var el = e.target.closest && e.target.closest('[data-tip]');
    if (el) { var r = el.getBoundingClientRect(); showTip(el, r.left + r.width / 2, r.top); }
  });
  document.addEventListener('focusout', function () { tip.style.display = 'none'; });

  window.addEventListener('beforeprint', function () {
    Array.prototype.forEach.call(document.querySelectorAll('details.printopen:not([open])'), function (d) { d.setAttribute('open', ''); d.setAttribute('data-printopen', ''); });
  });
  window.addEventListener('afterprint', function () {
    Array.prototype.forEach.call(document.querySelectorAll('details[data-printopen]'), function (d) { d.removeAttribute('open'); d.removeAttribute('data-printopen'); });
  });

  function route() {
    var h = location.hash.replace(/^#\/?/, '');
    tip.style.display = 'none';
    var section = h === 'status' ? 'status' : /^(portfolios|portfolio\/|p\/|chain\/|shared\/|import\/)/.test(h) ? 'portfolios' : /^owner/.test(h) ? 'owners' : h === 'changes' ? 'changes' : h === 'risk' ? 'risk' : h === 'screen' ? 'screen' : /^chow/.test(h) ? 'chow' : h === 'alerts' ? 'alerts' : 'search';
    setPrintFooter('Bravo Capital · SNF Analytics · CMS data as of ' + fdate(S.manifest.processing_date));
    Array.prototype.forEach.call(document.querySelectorAll('.top nav a'), function (a) { a.className = a.dataset.nav === section ? 'on' : ''; });
    if (/^f\/[^/]+\/summary$/.test(h)) renderSummary(decodeURIComponent(h.slice(2, -8)));
    else if (h.indexOf('f/') === 0) renderFacility(decodeURIComponent(h.slice(2)));
    else if (h === 'compare' || h.indexOf('compare/') === 0) renderCompare(decodeURIComponent(h.slice(8)));
    else if (h === 'status') renderStatus();
    else if (h === 'portfolios') renderPortfolios();
    else if (h.indexOf('portfolio/') === 0) renderSaved(decodeURIComponent(h.slice(10)));
    else if (h.indexOf('p/') === 0) drawPortfolio({ title: 'Portfolio', ccns: Rollup.parseCcns(decodeURIComponent(h.slice(2))) });
    else if (h.indexOf('import/') === 0) importPortfolio(h.slice(7));
    else if (h.indexOf('shared/') === 0) renderShared(decodeURIComponent(h.slice(7)));
    else if (h.indexOf('chain/') === 0) renderChain(decodeURIComponent(h.slice(6)));
    else if (h === 'owners') renderOwners();
    else if (h.indexOf('owner/') === 0) renderOwner(decodeURIComponent(h.slice(6)));
    else if (h === 'changes') renderChanges();
    else if (h === 'risk') renderRisk();
    else if (h === 'screen') renderScreen();
    else if (h === 'chow') renderChow();
    else if (h === 'chow/all') renderChowAll();
    else if (h === 'alerts') renderAlerts();
    else renderSearch();
  }

  Promise.all([getJSON('data/index.json'), getJSON('data/lookups.json'), getJSON('data/manifest.json'), getJSON('data/portfolios.json').catch(function () { return []; })]).then(function (r) {
    S.index = r[0]; S.lookups = r[1]; S.manifest = r[2]; S.shared = r[3] || [];
    document.getElementById('asof').textContent = 'CMS data as of ' + fdate(S.manifest.processing_date).replace(/<[^>]+>/g, '');
    window.addEventListener('hashchange', route);
    initTopBar();
    route();
    watchPending();
  }).catch(function (e) {
    app.innerHTML = '<div class="card"><h1>Data could not be loaded</h1><p>' + esc(e.message) + '</p></div>';
  });
})();
