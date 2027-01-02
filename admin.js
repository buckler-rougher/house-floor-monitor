// The admin page. Two jobs: measures added by hand to the weekly schedule, and stages set by hand on the appropriations panel. Signing in is the server's business (functions/_admin-gate.js: nothing reaches this script until the owner has signed in at
// auth.evanhollander.org), and saving goes to /admin/api/schedule on this same site, so the page holds no credential. (The site's server side calls the Worker with the Pages secret SCHEDULE_TOKEN, read at deploy time: set it, then redeploy.) On the staging sites it runs against sample entries kept in memory, so the design can be
// checked without touching the live list.
(function () {
  'use strict';
  const STAGING = /staging|localhost|127\.0\.0\.1/.test(location.hostname);
  const SAVE = '/admin/api/schedule';
  const BILLS = 'https://api.evanhollander.org/house-floor/api/bills';
  const LABEL = { rule: 'Under a rule', suspension: 'Under suspension', may: 'May be considered' };
  const $ = (id) => document.getElementById(id);
  const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

  // This week's Monday (the coming Monday from a weekend), and the next: the two weeks a schedule can be for.
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const nice = (s) => new Date(s + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  const weeks = (() => {
    const d = new Date(); d.setHours(12, 0, 0, 0);
    const dow = d.getDay();
    d.setDate(d.getDate() + (dow === 0 ? 1 : dow === 6 ? 2 : 1 - dow));
    const next = new Date(d); next.setDate(next.getDate() + 7);
    return [iso(d), iso(next)];
  })();

  const state = { week: weeks[0], section: 'rule', entries: [] };

  // the segmented pickers: the site's own control (one option is always on)
  const pick = (group, value, attr) => group.querySelectorAll('.bills-sort-btn').forEach((b) => { const on = b.dataset[attr] === value; b.classList.toggle('active', on); b.setAttribute('aria-pressed', String(on)); });
  weeks.forEach((w, i) => {
    const b = el('button', 'bills-sort-btn' + (i ? '' : ' active'), nice(w));
    b.title = (i ? 'Next week, the week of ' : 'This week, the week of ') + nice(w);
    b.type = 'button'; b.dataset.w = w; b.setAttribute('aria-pressed', String(!i));
    $('wk').appendChild(b);
  });
  $('wk').addEventListener('click', (e) => { const b = e.target.closest('.bills-sort-btn'); if (!b) return; state.week = b.dataset.w; pick($('wk'), state.week, 'w'); });
  $('sec').addEventListener('click', (e) => { const b = e.target.closest('.bills-sort-btn'); if (!b) return; state.section = b.dataset.v; pick($('sec'), state.section, 'v'); });

  const say = (text, kind) => { const s = $('say'); s.textContent = text || ''; s.className = 'adm-say' + (kind ? ' ' + kind : ''); };

  // the list kept by hand: the server's, or in-memory samples on staging
  const sample = [{ week: weeks[0], section: 'rule', id: 'S. 4668', title: 'Protect College Sports Act of 2026' }];
  const call = async (method, body) => {
    if (STAGING) {
      if (body && body.action === 'add') state.entries = state.entries.filter((e) => !(e.week === body.week && e.section === body.section && e.id === body.id)).concat([{ week: body.week, section: body.section, id: body.id.toUpperCase().replace(/^([A-Z.]+?)\.?\s*(\d+)$/, '$1 $2'), title: body.title || 'Title looked up from Congress.gov' }]);
      if (body && body.action === 'remove') state.entries = state.entries.filter((e) => !(e.week === body.week && e.section === body.section && e.id === body.id));
      return state.entries;
    }
    const r = await fetch(SAVE, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    if (r.status === 401) throw new Error('Your sign-in ended. Reload the page to sign in again.');
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ').');
    return j.entries || [];
  };

  const item = (id, title, note, tag, remove) => {
    const row = el('div', 'adm-item');
    const left = el('div');
    const line = el('div');
    line.append(el('span', 'adm-item-id', id), el('span', 'adm-item-title', title));
    if (tag) line.append(el('span', 'adm-tag', tag));
    left.appendChild(line);
    if (note) left.appendChild(el('small', null, note));
    row.appendChild(left);
    if (remove) { const b = el('button', 'adm-remove adm-danger', 'Remove'); b.type = 'button'; b.addEventListener('click', remove); row.appendChild(b); }
    return row;
  };

  const drawHand = () => {
    const box = $('hand'); box.textContent = '';
    if (!state.entries.length) { box.appendChild(el('p', 'adm-empty', 'Nothing yet.')); return; }
    state.entries.slice().sort((a, b) => a.week.localeCompare(b.week)).forEach((e) => {
      box.appendChild(item(e.id, e.title, 'Week of ' + nice(e.week) + ', ' + LABEL[e.section].toLowerCase(), '', async () => {
        try { state.entries = await call('POST', { action: 'remove', week: e.week, section: e.section, id: e.id }); drawHand(); say('Removed.', 'good'); loadNow(); } catch (err) { say(err.message, 'bad'); }
      }));
    });
  };

  // what the site lists this week, with the hand-added ones tagged (the public bills answer)
  const drawNow = (d) => {
    const box = $('now'); box.textContent = '';
    $('now-week').textContent = d.weekDate || '';
    const groups = [['rule', d.ruleBills], ['suspension', d.suspensionBills], ['may', d.mayBeConsideredBills]];
    let any = false;
    groups.forEach(([k, list]) => {
      if (!list || !list.length) return;
      any = true;
      const g = el('div', 'adm-group'); g.appendChild(el('h3', null, LABEL[k] + ' (' + list.length + ')'));
      list.forEach((b) => g.appendChild(item(b.id, b.title, '', b.addedByHand ? 'Added by hand' : '', null)));
      box.appendChild(g);
    });
    if (!any) box.appendChild(el('p', 'adm-empty', 'Nothing is listed for this week yet.'));
  };
  $('now-tog').addEventListener('click', () => {
    const on = !$('now-fold').classList.contains('open');
    $('now-fold').classList.toggle('open', on);
    $('now-tog').setAttribute('aria-expanded', String(on)); $('now-tog').textContent = on ? 'Hide' : 'Show';
  });
  const loadNow = async () => {
    if (STAGING) { drawNow({ weekDate: 'Sample week', ruleBills: state.entries.filter((e) => e.section === 'rule' && e.week === weeks[0]).map((e) => ({ id: e.id, title: e.title, addedByHand: true })), suspensionBills: [{ id: 'H.R. 1964', title: 'A bill considered under suspension' }], mayBeConsideredBills: [] }); return; }
    try { const r = await fetch(BILLS); drawNow(await r.json()); } catch { $('now').textContent = ''; $('now').appendChild(el('p', 'adm-empty', 'The schedule could not be read just now.')); }
  };

  $('form').addEventListener('submit', async (ev) => {
    ev.preventDefault(); say('');
    const bill = $('bill').value.trim(), title = $('ttl').value.trim();
    if (!bill) { say('A bill number is needed.', 'bad'); return; }
    const btn = $('add'); btn.disabled = true;
    try {
      state.entries = await call('POST', { action: 'add', week: state.week, section: state.section, id: bill, title });
      $('bill').value = ''; $('ttl').value = '';
      drawHand(); say('Added. It shows on the site within a few minutes.', 'good');
      setTimeout(loadNow, 1500);
    } catch (err) { say(err.message, 'bad'); } finally { btn.disabled = false; }
  });

  if (STAGING) { state.entries = sample.slice(); $('demo').hidden = false; }
  (async () => {
    try { if (!STAGING) state.entries = await call('GET'); } catch (err) { say(err.message, 'bad'); }
    drawHand(); loadNow();
  })();
  // ── Appropriations stages and subcommittee bills ────────────────────────────
  // The twelve bills come from the public answer (which already has any hand-set stage and any attached bill applied, and keeps what the actions showed as `auto`). A choice is saved to /admin/api/approps; on staging it is kept in memory.
  const AP_URL = 'https://api.evanhollander.org/house-floor/api/appropriations';
  const AP_SAVE = '/admin/api/approps';
  const AP_STEPS = [['', 'Auto', 'Let the board read the stage from Congress.gov'], ['1', 'Sub', 'Subcommittee'], ['2', 'Cmte', 'Committee'], ['3', 'House', 'Passed the House'], ['4', 'Senate', 'Passed the Senate'], ['5', 'Law', 'Law']];
  const apSay = (text, kind) => { const s = $('ap-say'); s.textContent = text || ''; s.className = 'adm-say' + (kind ? ' ' + kind : ''); };
  let apData = null;
  const apOpen = new Set();   // subcommittees whose attach field is open
  const billNo = (id) => String(id).replace(/\D+/g, '');
  const apPost = async (body) => {
    const r = await fetch(AP_SAVE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), credentials: 'same-origin' });
    if (r.status === 401) throw new Error('Your sign-in ended. Reload the page to sign in again.');
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ').');
    return j;
  };
  const apLoad = async () => {
    const r = await fetch(AP_URL, { cache: 'no-store' });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    apData = await r.json();
  };
  const apSet = async (id, stage) => {
    const b = apData.bills.find((x) => x.id === id);
    const o = STAGING ? (stage ? { stage } : null) : ((await apPost(stage ? { action: 'set', id, stage } : { action: 'clear', id })).overrides || {})[id];
    if (o) { if (!b.override) b.auto = b.stage; b.override = { stage: o.stage }; b.stage = o.stage; } else { b.stage = b.auto != null ? b.auto : b.stage; b.override = null; }
  };
  const apAttach = async (b, id) => {
    if (STAGING) { Object.assign(b, { id: 'H.R. ' + billNo(id), attached: true, known: true, override: null, stage: 0, auto: 0, title: null }); return; }
    await apPost(id ? { action: 'attach', short: b.short, id } : { action: 'unattach', short: b.short });
    await apLoad();
  };
  // the funding date: the one read from the continuing resolution, or the one set here (marked, with Auto to go back)
  const fdSay = (text, kind) => { const x = $('fd-say'); x.textContent = text || ''; x.className = 'adm-say' + (kind ? ' ' + kind : ''); };
  const drawFd = () => {
    const f = apData && apData.funding;
    $('fd-now').textContent = f && f.through
      ? '(in effect: ' + nice(f.through) + (f.hand ? ', set by hand; the resolution says ' + (f.auto ? nice(f.auto) : 'nothing') : ', automatic, read from the resolution') + ')'
      : '(none read)';
    $('fd-auto').hidden = !(f && f.hand);
    if (f && f.through) $('fd-date').value = f.through;
  };
  $('fd-form').addEventListener('submit', async (ev) => {
    ev.preventDefault(); fdSay('');
    const v = $('fd-date').value;
    if (!v) { fdSay('Pick a date.', 'bad'); return; }
    try { if (STAGING) apData.funding = { ...(apData.funding || {}), auto: (apData.funding || {}).hand ? apData.funding.auto : (apData.funding || {}).through, through: v, hand: true }; else { await apPost({ action: 'funding-set', through: v }); await apLoad(); } drawFd(); fdSay('Set. The panel shows it within a couple of minutes.', 'good'); } catch (err) { fdSay(err.message, 'bad'); }
  });
  $('fd-auto').addEventListener('click', async () => {
    fdSay('');
    try { if (STAGING) apData.funding = { ...(apData.funding || {}), through: (apData.funding || {}).auto || (apData.funding || {}).through, hand: false }; else { await apPost({ action: 'funding-clear' }); await apLoad(); } drawFd(); fdSay('Back to the date in the resolution.', 'good'); } catch (err) { fdSay(err.message, 'bad'); }
  });
  const drawAp = () => {
    const box = $('ap'), keep = box.scrollTop; box.textContent = '';
    $('ap-fy').textContent = apData.fiscalYear ? 'FY' + apData.fiscalYear : '';
    apData.bills.forEach((b) => {
      const row = el('div', 'adm-ap');
      const left = el('div');
      const line = el('div');
      line.append(el('span', 'adm-item-id', b.id), el('span', 'adm-item-title', b.short));
      if (b.attached) line.append(el('span', 'adm-tag', 'Attached by hand'));
      if (b.override) line.append(el('span', 'adm-tag', 'Set by hand'));
      left.appendChild(line);
      left.appendChild(el('small', null, !b.known ? 'Congress.gov has no such bill' : b.override ? 'Congress.gov shows: ' + apData.stages[b.auto != null ? b.auto : 0] : 'Now: ' + apData.stages[b.stage]));
      const grp = el('div', 'bills-sort-switcher'); grp.setAttribute('role', 'group'); grp.setAttribute('aria-label', b.short + ' stage');
      const cur = b.override ? String(b.override.stage) : '';
      AP_STEPS.forEach(([v, label, tip]) => {
        const on = v === cur;
        const btn = el('button', 'bills-sort-btn' + (on ? ' active' : ''), label);
        btn.type = 'button'; btn.title = tip; btn.setAttribute('aria-pressed', String(on));
        btn.addEventListener('click', async () => {
          if (on) return;
          apSay('');
          try { await apSet(b.id, v ? Number(v) : 0); drawAp(); apSay(b.short + (v ? ': set to ' + tip.toLowerCase() + '.' : ': back to Auto.'), 'good'); } catch (err) { apSay(err.message, 'bad'); }
        });
        grp.appendChild(btn);
      });
      const tog = el('button', 'adm-remove', apOpen.has(b.short) ? 'Close' : 'Bill'); tog.type = 'button';
      tog.title = 'Attach a different bill to this subcommittee'; tog.setAttribute('aria-expanded', String(apOpen.has(b.short)));
      const fold = el('div', 'adm-fold' + (apOpen.has(b.short) ? ' open' : ''));
      const inner = el('form', 'adm-fold-in'); inner.noValidate = true;
      const inp = el('input', 'suggest-input'); inp.type = 'text'; inp.placeholder = 'HR 9495'; inp.autocomplete = 'off'; inp.spellcheck = false; inp.setAttribute('aria-label', 'Bill to attach to ' + b.short);
      const go = el('button', 'adm-add', 'Attach'); go.type = 'submit';
      inner.append(inp, go);
      if (b.attached) { const rs = el('button', 'adm-remove', 'Use the site\u2019s pick'); rs.type = 'button'; rs.addEventListener('click', async () => { apSay(''); try { await apAttach(b, ''); drawAp(); apSay(b.short + ': back to the bill the board found.', 'good'); } catch (err) { apSay(err.message, 'bad'); } }); inner.appendChild(rs); }
      inner.addEventListener('submit', async (ev) => {
        ev.preventDefault(); apSay('');
        const v = inp.value.trim();
        if (!billNo(v)) { apSay('A House bill number is needed.', 'bad'); return; }
        go.disabled = true;
        try { await apAttach(b, v); drawAp(); apSay(b.short + ': HR ' + billNo(v) + ' attached.' + (b.known === false ? ' Congress.gov has no such bill, so check the number.' : ''), b.known === false ? 'bad' : 'good'); } catch (err) { apSay(err.message, 'bad'); go.disabled = false; }
      });
      tog.addEventListener('click', () => { const on = !apOpen.has(b.short); on ? apOpen.add(b.short) : apOpen.delete(b.short); fold.classList.toggle('open', on); tog.textContent = on ? 'Close' : 'Bill'; tog.setAttribute('aria-expanded', String(on)); if (on) inp.focus({ preventScroll: true }); });
      fold.appendChild(inner);
      const top = el('div', 'adm-ap-top'); top.append(left, grp, tog);
      row.append(top, fold);
      box.appendChild(row);
    });
    box.scrollTop = keep;   // an edit or removal redraws the list; stay where you were
  };
  (async () => {
    try { await apLoad(); drawAp(); drawFd(); } catch (e) {
      // staging cannot always reach the live API; show the funding field with a sample date so the change can still be tried
      if (STAGING) { apData = { fiscalYear: 2027, stages: [], bills: [], funding: { through: '2027-03-19' } }; drawAp(); drawFd(); $('ap').appendChild(el('p', 'adm-empty', 'Sample data: the live appropriations bills could not be read from here.')); return; }
      $('ap').textContent = ''; $('ap').appendChild(el('p', 'adm-empty', 'The appropriations bills could not be read just now.')); }
  })();
  // ── What's new ──────────────────────────────────────────────────────────────
  // The whole list is saved at once to /admin/api/whats-new. Until something is saved the site uses the list built into lib/whats-new.js, so the first save starts from that list and nothing disappears.
  const WN_SAVE = '/admin/api/whats-new';
  const wn = { entries: [], board: 'house', editing: null };
  const wnSay = (text, kind) => { const x = $('wn-say'); x.textContent = text || ''; x.className = 'adm-say' + (kind ? ' ' + kind : ''); };
  const wnCall = async (method, body) => {
    const r = await fetch(WN_SAVE, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    if (r.status === 401) throw new Error('Your sign-in ended. Reload the page to sign in again.');
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ').');
    return j.entries;
  };
  const wnSave = async (list) => { wn.entries = STAGING ? list : await wnCall('POST', { entries: list }); drawWn(); };
  const drawWn = () => {
    const box = $('wn'), keep = box.scrollTop; box.textContent = '';
    if (!wn.entries.length) { box.appendChild(el('p', 'adm-empty', 'Nothing is listed.')); return; }
    const today = iso(new Date());
    wn.entries.forEach((e) => {
      const where = e.boards.length === 2 ? 'both sites' : e.boards[0] === 'house' ? 'House' : 'Senate';
      const when = e.date > today ? 'appears ' + nice(e.date) : 'since ' + nice(e.date);
      const note = where + ', ' + when + ', on top of the page for ' + (e.days || 5) + ' legislative day' + ((e.days || 5) === 1 ? '' : 's');
      const row = item(nice(e.date), e.title, note + '. ' + e.text + (e.link ? ' Link: ' + e.link.label + ' (' + e.link.href + ').' : ''), wn.editing === e.id ? 'Editing' : '', async () => {
        try { if (wn.editing === e.id) wnReset(); await wnSave(wn.entries.filter((x) => x.id !== e.id)); wnSay('Removed.', 'good'); } catch (err) { wnSay(err.message, 'bad'); }
      });
      const edit = el('button', 'adm-remove', 'Edit'); edit.type = 'button';
      edit.addEventListener('click', () => {
        wn.editing = e.id;
        $('wn-title').value = e.title; $('wn-text').value = e.text; $('wn-date').value = e.date; $('wn-days').value = e.days || 5;
        $('wn-link').value = e.link ? e.link.href : ''; $('wn-link-label').value = e.link ? e.link.label : '';
        wn.board = e.boards.length === 2 ? 'both' : e.boards[0]; pick($('wn-b'), wn.board, 'v');
        $('wn-add').textContent = 'Save changes'; $('wn-cancel').hidden = false; wnSay(''); drawWn();
        $('wn-title').focus();
      });
      const btns = el('div', 'adm-btns'); btns.append(edit, row.lastElementChild); row.appendChild(btns);   // both buttons in one group, flush right whatever the text beside them
      row.dataset.key = e.id || e.title;   // ClampList counts rows by their key
      box.appendChild(row);
    });
    if (!box._clamp) ClampList.mount(box, { keep: 2 });
  };
  const wnReset = () => {
    wn.editing = null;
    $('wn-title').value = ''; $('wn-text').value = ''; $('wn-link').value = ''; $('wn-link-label').value = ''; $('wn-days').value = 5; $('wn-date').value = iso(new Date());
    $('wn-add').textContent = 'Add entry'; $('wn-cancel').hidden = true;
  };
  $('wn-cancel').addEventListener('click', () => { wnReset(); wnSay(''); drawWn(); });
  $('wn-b').addEventListener('click', (e) => { const b = e.target.closest('.bills-sort-btn'); if (!b) return; wn.board = b.dataset.v; pick($('wn-b'), wn.board, 'v'); });
  $('wn-date').value = iso(new Date()); $('wn-days').value = 5;
  $('wn-form').addEventListener('submit', async (ev) => {
    ev.preventDefault(); wnSay('');
    const title = $('wn-title').value.trim(), text = $('wn-text').value.trim(), date = $('wn-date').value, days = $('wn-days').value.trim();
    if (!title || !text) { wnSay('A title and text are needed.', 'bad'); return; }
    const entry = { title, text, date, boards: wn.board === 'both' ? ['house', 'senate'] : [wn.board], days: Number(days) || 5 };
    const href = $('wn-link').value.trim(), label = $('wn-link-label').value.trim();
    if (href || label) { if (!href || !label) { wnSay('A link needs both an address and the words to show.', 'bad'); return; } entry.link = { href, label }; }
    const editing = wn.editing;
    const btn = $('wn-add'); btn.disabled = true;
    try {
      await wnSave(editing ? wn.entries.map((x) => (x.id === editing ? { ...entry, id: editing } : x)) : wn.entries.concat([entry]));
      wnReset(); drawWn();
      wnSay(editing ? 'Saved. It shows on the site within a minute or two.' : 'Added. It shows on the site within a minute or two.', 'good');
    } catch (err) { wnSay(err.message, 'bad'); } finally { btn.disabled = false; }
  });
  (async () => {
    const builtIn = ((window.WhatsNew && window.WhatsNew.ENTRIES) || []).map((e) => ({ ...e, days: e.days || 5 }));
    try { wn.entries = STAGING ? builtIn.slice() : (await wnCall('GET')) || builtIn.slice(); } catch (err) { wnSay(err.message, 'bad'); wn.entries = builtIn.slice(); }
    drawWn();
  })();
  // ── Committee marks ─────────────────────────────────────────────────────────
  // The saved marks are one list at /admin/api/committee-marks; a saved mark takes the place of the built-in one (lib/committees.js) for the same committee. A logo is saved by giving the Worker an
  // image address: it fetches the image once and serves its own copy. On staging nothing is saved: the marks live in this page only, and a logo shows from the address typed.
  const CM_SAVE = '/admin/api/committee-marks';
  const CM_API = 'https://api.evanhollander.org/house-floor/api';
  const cm = { saved: [], editing: null, chamber: '', logoNow: null, logoLocal: null };
  const cmSay = (text, kind) => { const x = $('cm-say'); x.textContent = text || ''; x.className = 'adm-say' + (kind ? ' ' + kind : ''); };
  const cmCall = async (body) => {
    const r = await fetch(CM_SAVE, { method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    if (r.status === 401) throw new Error('Your sign-in ended. Reload the page to sign in again.');
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ').');
    return j;
  };
  const CMK = (n) => Committees.committeeKey(n);
  const cmId = (key, chamber) => String(key).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50) + (chamber ? '-' + chamber.toLowerCase() : '');
  const cmLogoSrc = (e) => (e.logoLocal || (e.logo ? CM_API + '/committee-logo/' + e.id + '?v=' + e.logo : null) || e.builtSrc || null);
  const cmChip = (name, abbr, color, logoSrc) => {
    const chip = el('span', 'bill-modal-committee'); chip.style.setProperty('--mark', color);
    if (logoSrc) { const im = el('img', 'committee-chip-logo'); im.alt = ''; im.src = logoSrc; chip.appendChild(im); }
    else chip.appendChild(el('span', 'committee-chip-mark', abbr));
    if (name) chip.appendChild(el('span', 'committee-chip-name', name));
    return chip;
  };
  const cmPreview = () => {
    const box = $('cm-preview'); box.textContent = '';
    const typed = $('cm-logo').value.trim();
    box.appendChild(cmChip($('cm-name').value.trim() || 'Committee name', ($('cm-abbr').value.trim() || '??').toUpperCase(), $('cm-color').value, /^https:\/\//.test(typed) ? typed : cm.logoLocal || (cm.logoNow ? CM_API + '/committee-logo/' + cmId(CMK($('cm-name').value), cm.chamber) + '?v=' + cm.logoNow : null)));
    $('cm-clearlogo').hidden = !(cm.logoNow || cm.logoLocal);
  };
  // every committee the built-in table knows, then the saved ones that are not in it
  const cmRows = () => {
    const src = (key, chamber) => (chamber !== 'Senate' && Committees.COMMITTEE_LOGOS[key] ? 'committees/' + Committees.COMMITTEE_LOGOS[key] + '.png' : null);
    const title = (key) => key.replace(/\b(?!(?:and|of|the)\b)\w/g, (c) => c.toUpperCase());
    const built = [];
    Object.entries(Committees.HOUSE_MARKS).forEach(([key, v]) => built.push({ key, name: title(key), chamber: Committees.SHARED_KEYS.includes(key) ? '' : 'House', abbr: v[0], color: v[1], names: [], logo: null }));
    Object.entries(Committees.SENATE_MARKS).forEach(([key, v]) => built.push({ key, name: title(key), chamber: 'Senate', abbr: v[0], color: v[1], names: [], logo: null }));
    built.forEach((b) => { b.builtSrc = src(b.key, b.chamber); });
    const rows = built.map((b) => { const s = cm.saved.find((x) => x.key === b.key); return s ? { ...s, builtIn: true, changed: true, builtSrc: b.builtSrc } : { ...b, builtIn: true }; });
    cm.saved.filter((x) => !built.some((b) => b.key === x.key)).forEach((x) => rows.push({ ...x, builtIn: false, changed: true }));
    return rows;
  };
  const drawCm = () => {
    const box = $('cm'), keep = box.scrollTop; box.textContent = '';
    cmRows().forEach((e) => {
      const tag = !e.builtIn ? 'Added' : e.changed ? 'Changed' : '';
      const note = (e.chamber || 'House and Senate') + ', ' + e.abbr + ', ' + e.color + (e.names && e.names.length ? '. Was: ' + e.names.join(', ') : '') + (e.logoLocal || e.logo ? '. Has a saved logo' : e.builtSrc ? '. Has the built-in seal' : '');
      const row = item('', e.name, note, tag, e.changed ? async () => {
        try { cm.saved = STAGING ? cm.saved.filter((x) => x.id !== e.id) : (await cmCall({ entries: cm.saved.filter((x) => x.id !== e.id) })).entries; cmReset(); drawCm(); cmSay(e.builtIn ? 'Reset to the built-in mark.' : 'Removed.', 'good'); } catch (err) { cmSay(err.message, 'bad'); }
      } : null);
      if (e.changed && e.builtIn) row.lastElementChild.textContent = 'Reset';
      row.querySelector('.adm-item-id').remove();
      row.firstElementChild.firstElementChild.prepend(cmChip('', e.abbr, e.color, cmLogoSrc(e)));
      const edit = el('button', 'adm-remove', 'Edit'); edit.type = 'button';
      edit.addEventListener('click', () => {
        cm.editing = e.id || cmId(e.key, e.chamber); cm.chamber = e.chamber; cm.logoNow = e.logo || null; cm.logoLocal = e.logoLocal || e.builtSrc || null;
        $('cm-name').value = e.name; $('cm-old').value = (e.names || []).join(', '); $('cm-abbr').value = e.abbr; $('cm-color').value = e.color; $('cm-logo').value = '';
        pick($('cm-c'), cm.chamber, 'v'); $('cm-add').textContent = 'Save changes'; $('cm-cancel').hidden = false; cmSay(''); cmPreview(); $('cm-name').focus();
      });
      if (e.changed) { const btns = el('div', 'adm-btns'); btns.append(edit, row.lastElementChild); row.appendChild(btns); } else row.appendChild(edit);
      row.dataset.key = e.key + '|' + e.chamber;
      box.appendChild(row);
    });
    box.scrollTop = keep;
    if (!box._clamp) ClampList.mount(box, { keep: 4 });
  };
  const cmReset = () => {
    cm.editing = null; cm.chamber = ''; cm.logoNow = null; cm.logoLocal = null; pick($('cm-c'), '', 'v');
    ['cm-name', 'cm-old', 'cm-abbr', 'cm-logo'].forEach((i) => { $(i).value = ''; }); $('cm-color').value = '#1d4ed8';
    $('cm-add').textContent = 'Save mark'; $('cm-cancel').hidden = true; cmPreview();
  };
  $('cm-cancel').addEventListener('click', () => { cmReset(); cmSay(''); });
  $('cm-c').addEventListener('click', (e) => { const b = e.target.closest('.bills-sort-btn'); if (!b) return; cm.chamber = b.dataset.v; pick($('cm-c'), cm.chamber, 'v'); cmPreview(); });
  ['cm-name', 'cm-abbr', 'cm-color', 'cm-logo'].forEach((i) => $(i).addEventListener('input', cmPreview));
  $('cm-clearlogo').addEventListener('click', () => { cm.logoNow = null; cm.logoLocal = null; $('cm-logo').value = ''; cmPreview(); });
  $('cm-form').addEventListener('submit', async (ev) => {
    ev.preventDefault(); cmSay('');
    const name = $('cm-name').value.trim(), abbr = $('cm-abbr').value.trim().toUpperCase(), color = $('cm-color').value, url = $('cm-logo').value.trim();
    if (!name || !abbr) { cmSay('A committee name and a monogram are needed.', 'bad'); return; }
    const key = CMK(name), chamber = cm.chamber, id = cmId(key, chamber);
    const old = $('cm-old').value.split(',').map((x) => x.trim()).filter(Boolean);
    const btn = $('cm-add'); btn.disabled = true;
    try {
      let logo = cm.logoNow, logoLocal = cm.logoLocal;
      if (url) {
        if (STAGING) { logoLocal = url; logo = null; }
        else { cmSay('Saving the image…'); logo = (await cmCall({ logo: { key, chamber, url } })).hash; logoLocal = null; }
      }
      const entry = { id, key, name, chamber, abbr, color, names: old, logo };
      if (STAGING && logoLocal) entry.logoLocal = logoLocal;
      const list = cm.saved.filter((x) => x.id !== id && x.id !== cm.editing).concat([entry]);
      cm.saved = STAGING ? list : (await cmCall({ entries: list })).entries;
      cmReset(); drawCm();
      cmSay('Saved. It shows on the site within a minute or two.', 'good');
    } catch (err) { cmSay(err.message, 'bad'); } finally { btn.disabled = false; }
  });
  (async () => {
    try { cm.saved = STAGING ? [] : ((await cmCall()).entries || []); } catch (err) { cmSay(err.message, 'bad'); }
    drawCm(); cmPreview();
  })();
  // ── Hide or fix a bill ──────────────────────────────────────────────────────
  // The map is kept by the Worker (/admin/api/bills); the site applies it to the bills it draws. On staging nothing is saved.
  const BO_SAVE = '/admin/api/bills';
  const bo = { map: {}, verb: 'hidden', place: 'house:calendar' };
  const boSay = (text, kind) => { const x = $('bo-say'); x.textContent = text || ''; x.className = 'adm-say' + (kind ? ' ' + kind : ''); };
  const boCall = async (method, body) => {
    const r = await fetch(BO_SAVE, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    if (r.status === 401) throw new Error('Your sign-in ended. Reload the page to sign in again.');
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ').');
    return j.overrides || {};
  };
  const normBill = (s) => String(s || '').toUpperCase().replace(/[.\s]/g, '');
  const prettyBill = (k) => k.replace(/^(HCONRES|HJRES|HRES|HR|SCONRES|SJRES|SRES|S)(\d+)$/, (m, t, n) => ({ HR: 'HR', HRES: 'H.Res.', HJRES: 'H.J.Res.', HCONRES: 'H.Con.Res.', S: 'S', SRES: 'S.Res.', SJRES: 'S.J.Res.', SCONRES: 'S.Con.Res.' }[t]) + ' ' + n);
  const PLACE_NAMES = { 'house:calendar': 'House: reported by committees', 'house:from': 'House: from the Senate', 'senate:calendar': 'Senate: on the calendar', 'senate:from': 'Senate: from the House', off: 'not waiting' };
  const boNote = (o) => [o.hidden && 'Hidden from the boards', o.status && 'Marked ' + o.status, o.place && 'Waiting for the floor: ' + PLACE_NAMES[o.place], o.title && 'Title: ' + o.title].filter(Boolean).join(' \u00b7 ');
  const drawBo = () => {
    const box = $('bo'); box.textContent = '';
    const keys = Object.keys(bo.map);
    if (!keys.length) { box.appendChild(el('p', 'adm-empty', 'No bill is hidden or set by hand.')); return; }
    keys.forEach((k) => {
      const o = bo.map[k];
      const row = item(prettyBill(k), boNote(o), o.at ? 'Since ' + nice(o.at) : '', '', async () => {
        try { bo.map = STAGING ? (delete bo.map[k], bo.map) : await boCall('POST', { action: 'clear', id: k }); drawBo(); boSay('Cleared. The site goes back to its own reading.', 'good'); } catch (err) { boSay(err.message, 'bad'); }
      });
      const rm = row.lastElementChild; rm.textContent = 'Clear'; rm.classList.remove('adm-danger');
      box.appendChild(row);
    });
  };
  // the Move and Title rows slide open and shut (.adm-collapse)
  const boRows = () => {
    const place = bo.verb === 'place', title = bo.verb === 'title';
    if (place || title) { $('bo-place-row').hidden = !place; $('bo-title-row').hidden = !title; }   // switch which row the fold holds only while it is open, so closing keeps its height
    $('bo-more').classList.toggle('open', place || title);
  };
  $('bo-v').addEventListener('click', (e) => { const b = e.target.closest('.bills-sort-btn'); if (!b) return; bo.verb = b.dataset.v; pick($('bo-v'), bo.verb, 'v'); boRows(); });
  $('bo-p').addEventListener('click', (e) => { const b = e.target.closest('.bills-sort-btn'); if (!b) return; bo.place = b.dataset.v; pick($('bo-p'), bo.place, 'v'); });
  $('bo-form').addEventListener('submit', async (ev) => {
    ev.preventDefault(); boSay('');
    const id = normBill($('bo-bill').value);
    if (!id) { boSay('A bill number is needed.', 'bad'); return; }
    const title = $('bo-title').value.trim();
    if (bo.verb === 'title' && !title) { boSay('A title is needed.', 'bad'); return; }
    const body = bo.verb === 'hidden' ? { action: 'set', id, hidden: true } : bo.verb === 'place' ? { action: 'set', id, place: bo.place } : bo.verb === 'title' ? { action: 'set', id, title } : { action: 'set', id, status: bo.verb };
    const btn = $('bo-add'); btn.disabled = true;
    try {
      if (STAGING) { const e = { ...(bo.map[id] || {}), at: iso(new Date()) }; if (body.hidden) { e.hidden = true; delete e.status; } else if (body.status) { e.status = body.status; delete e.hidden; } else if (body.place) e.place = body.place; else e.title = body.title; bo.map[id] = e; }
      else bo.map = await boCall('POST', body);
      $('bo-bill').value = ''; $('bo-title').value = ''; drawBo();
      boSay(bo.verb === 'hidden' ? 'Hidden. It leaves the boards within a couple of minutes.' : bo.verb === 'place' ? 'Moved. It shows within a minute.' : bo.verb === 'title' ? 'Title set. It shows within a couple of minutes.' : 'Marked ' + bo.verb + '. It shows within a couple of minutes.', 'good');
    } catch (err) { boSay(err.message, 'bad'); } finally { btn.disabled = false; }
  });
  (async () => { try { if (!STAGING) bo.map = await boCall('GET'); } catch (err) { boSay(err.message, 'bad'); } drawBo(); })();
  // ── Congress.gov quota ──────────────────────────────────────────────────────
  // Read only: the requests left this hour, as the API last reported them (the Worker keeps them; see cgFetch in worker.js).
  const cqSay = (text, kind) => { const x = $('cq-say'); x.textContent = text || ''; x.className = 'adm-say' + (kind ? ' ' + kind : ''); };
  const cqClock = (ms) => new Date(ms).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }).replace(' ', '\u00a0') + ' ET';
  const cqDraw = (j) => {
    const n = (v) => (typeof v === 'number' ? v.toLocaleString('en-US') : 'unknown');
    if (j.keyPresent === false) { $('cq-now').textContent = 'No Congress.gov key is set on this Worker.'; $('cq-more').textContent = ''; return; }
    $('cq-now').textContent = typeof j.remaining === 'number' ? n(j.remaining) + ' of ' + n(j.limit || 5000) + ' requests left, as of ' + cqClock(j.at) + '.' : 'No reading yet: the Worker has not made a Congress.gov request since it started.';
    const parts = ['Sent by the busiest instance in the last hour: ' + n(j.sentLastHour) + '.'];
    if (j.pausedUntil && j.pausedUntil > Date.now()) parts.push('Background reads are paused until ' + cqClock(j.pausedUntil) + '.');
    else if (typeof j.remaining === 'number' && j.remaining < j.reserve) parts.push('Background reads are paused while fewer than ' + n(j.reserve) + ' are left.');
    if (j.last429) parts.push('The last refusal was at ' + cqClock(j.last429) + '.');
    if (j.staging) parts.push('This is the staging Worker.');
    if (j.build) parts.push('Worker build: ' + j.build + '.');
    if (j.data) parts.push('GovInfo snapshot: ' + (j.data.snapshotAt ? j.data.snapshotAt.slice(0, 16).replace('T', ' ') + ' UTC, ' + j.data.snapshotAgeMinutes + ' minutes old' : 'none found') + '. Live-bills list: ' + (j.data.liveList && j.data.liveList.present ? j.data.liveList.house + ' House, ' + j.data.liveList.senate + ' Senate' : 'not written yet (every bill counts as live)') + '.');
    $('cq-more').textContent = parts.join(' ');
    const rows = (list) => (list || []).map((t) => String(t.name).padEnd(34) + String(t.n).padStart(6) + String(t.avg).padStart(8) + String(t.max).padStart(8) + String(t.last).padStart(8)).join('\n') || '(nothing yet)';
    $('cq-t').textContent = 'Background (Durable Object)\n' + rows(j.timings) + '\n\nThis instance (page requests)\n' + rows(j.timingsHere);
  };
  const cqLoad = async () => {
    cqSay('');
    try {
      const r = await fetch('/admin/api/quota', { credentials: 'same-origin' });
      if (r.status === 401) throw new Error('Your sign-in ended. Reload the page to sign in again.');
      const j = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ').');
      cqDraw(j);
    } catch (err) { $('cq-now').textContent = ''; cqSay(err.message, 'bad'); }
  };
  $('cq-refresh').addEventListener('click', cqLoad);
  cqLoad();
  // ── Fast path ───────────────────────────────────────────────────────────
  // The switch for the speed-up (default off); the state of the last bills rebuild is shown beside it so a bad flip shows at once.
  const FP = '/admin/api/fast-path';
  const fpSay = (text, kind) => { const x = $('fp-say'); x.textContent = text || ''; x.className = 'adm-say' + (kind ? ' ' + kind : ''); };
  const fpCall = async (method, body) => {
    const r = await fetch(FP, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    if (r.status === 401) throw new Error('Your sign-in ended. Reload the page to sign in again.');
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ').');
    return j;
  };
  const fpShow = (j) => {
    pick($('fp-m'), j.on ? 'on' : 'off', 'v');
    const b = j.billsBuild;
    $('fp-now').textContent = (j.on ? 'On.' : 'Off.') + ' Build ' + j.build + '. ' + (b ? (b.ok ? 'The last bills rebuild worked' : 'The last bills rebuild FAILED: ' + b.error) + ' (' + new Date(b.at).toLocaleString() + ').' : 'No bills rebuild has been recorded yet.');
  };
  $('fp-m').addEventListener('click', async (e) => {
    const b = e.target.closest('.bills-sort-btn'); if (!b) return; fpSay('');
    try { fpShow(await fpCall('POST', { on: b.dataset.v === 'on' })); fpSay('Saved. It reaches every page and the Worker within a minute.', 'good'); } catch (err) { fpSay(err.message, 'bad'); }
  });
  (async () => { try { fpShow(await fpCall('GET')); } catch (err) { fpSay(err.message, 'bad'); } })();
  // ── Whip label ──────────────────────────────────────────────────────────────
  // Automatic, or forced to the old wording (the kill switch) or the new one; an optional switch time (typed in Eastern time) replaces 12 noon on 03 January 2027. The saved setting is read by every open page (lib/whip-label.js).
  const WL_SAVE = '/admin/api/whip-label';
  const wl = { mode: 'auto', switchAt: null, title: 'leader' };
  const wlSay = (text, kind) => { const x = $('wl-say'); x.textContent = text || ''; x.className = 'adm-say' + (kind ? ' ' + kind : ''); };
  const wlCall = async (method, body) => {
    const r = await fetch(WL_SAVE, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    if (r.status === 401) throw new Error('Your sign-in ended. Reload the page to sign in again.');
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ').');
    return j;
  };
  // Eastern wall-clock "2027-01-03T12:00" <-> an ISO moment, by asking Intl what Eastern time it is (no offset table to get wrong)
  const etParts = (ms) => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(ms)).map((p) => [p.type, p.value]));
  const toEt = (iso) => { if (!iso) return ''; const p = etParts(Date.parse(iso)); return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`; };
  const fromEt = (local) => {
    if (!local) return null;
    const asUtc = Date.parse(local + ':00Z');
    let guess = asUtc;
    for (let i = 0; i < 2; i++) { const p = etParts(guess); guess += asUtc - Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`); }
    return new Date(guess).toISOString();
  };
  // the SHOW control: Automatic and Democratic Whip are modes; Majority Leader and Majority Whip force the new wording with that title
  const wlPick = () => { pick($('wl-m'), wl.mode === 'majority' ? wl.title : wl.mode, 'v'); pick($('wl-t'), wl.title, 'v'); };
  const wlShow = (j) => {
    wl.mode = j.mode; wl.switchAt = j.switchAt || null; wl.title = j.title === 'whip' ? 'whip' : 'leader';
    wlPick(); $('wl-at').value = toEt(wl.switchAt);
    const w = globalThis.WhipLabel.resolve(wl, Number.isFinite(j.now) ? j.now : Date.now());
    $('wl-now').textContent = 'Showing now: ' + globalThis.WhipLabel.LABELS[globalThis.WhipLabel.keyOf(w, wl)].name + (wl.mode === 'auto' ? ' (Automatic)' : ' (forced)') + '.';
  };
  $('wl-m').addEventListener('click', (e) => { const b = e.target.closest('.bills-sort-btn'); if (!b) return; const v = b.dataset.v; if (v === 'leader' || v === 'whip') { wl.mode = 'majority'; wl.title = v; } else wl.mode = v; wlPick(); });
  $('wl-t').addEventListener('click', (e) => { const b = e.target.closest('.bills-sort-btn'); if (!b) return; wl.title = b.dataset.v; wlPick(); });
  $('wl-form').addEventListener('submit', async (ev) => {
    ev.preventDefault(); wlSay('');
    const btn = $('wl-add'); btn.disabled = true;
    try {
      wlShow(await wlCall('POST', { mode: wl.mode, switchAt: fromEt($('wl-at').value), title: wl.title }));
      wlSay('Saved. Open pages follow within a minute.', 'good');
    } catch (err) { wlSay(err.message, 'bad'); } finally { btn.disabled = false; }
  });
  (async () => { try { wlShow(await wlCall('GET')); } catch (err) { wlSay(err.message, 'bad'); } })();
  // ── Panel notices ───────────────────────────────────────────────────────────
  // The panels to choose from are read off the two pages themselves (each panel with a heading and an id), so a new panel shows up here without a change to this file.
  const PN_SAVE = '/admin/api/notices';
  const pn = { map: {}, site: 'house', panels: { house: [], senate: [] } };
  const pnSay = (text, kind) => { const x = $('pn-say'); x.textContent = text || ''; x.className = 'adm-say' + (kind ? ' ' + kind : ''); };
  const pnCall = async (method, body) => {
    const r = await fetch(PN_SAVE, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin' });
    if (r.status === 401) throw new Error('Your sign-in ended. Reload the page to sign in again.');
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ').');
    return j.notices || {};
  };
  const titleCase = (s) => String(s).toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
  const readPanels = async (url) => {
    const doc = new DOMParser().parseFromString(await (await fetch(url)).text(), 'text/html');
    const out = [];
    doc.querySelectorAll('.panel-header').forEach((hd) => {
      const p = hd.parentElement;
      const id = p && (p.id || (p.classList.contains('vote-display') ? 'happening-now' : ''));
      const label = hd.querySelector('.panel-label');
      if (!id || !label || !label.textContent.trim() || out.some((o) => o.id === id)) return;
      out.push({ id, label: titleCase(label.textContent.trim()) });
    });
    return out;
  };
  const panelName = (key) => { const [s, id] = key.split(':'); const f = (pn.panels[s] || []).find((x) => x.id === id); return (s === 'house' ? 'House' : 'Senate') + ': ' + (f ? f.label : id); };
  const fillPanels = () => {
    const sel = $('pn-panel'); sel.textContent = '';
    (pn.panels[pn.site] || []).forEach((p) => { const o = el('option', null, p.label); o.value = p.id; sel.appendChild(o); });
  };
  const drawPn = () => {
    const box = $('pn'); box.textContent = '';
    const keys = Object.keys(pn.map);
    if (!keys.length) { box.appendChild(el('p', 'adm-empty', 'No panel has a notice.')); return; }
    keys.forEach((k) => {
      const o = pn.map[k];
      const row = item(panelName(k), o.text, (o.from || o.to ? (o.from ? 'From ' + nice(o.from) : '') + (o.from && o.to ? ' ' : '') + (o.to ? 'to ' + nice(o.to) : '') : o.at ? 'Set ' + nice(o.at) : ''), '', async () => {
        try { pn.map = await pnCall('POST', { action: 'clear', key: k }); drawPn(); pnSay('Cleared.', 'good'); } catch (err) { pnSay(err.message, 'bad'); }
      });
      const rm = row.lastElementChild; rm.textContent = 'Clear'; rm.classList.remove('adm-danger');
      const edit = el('button', 'adm-remove', 'Edit'); edit.type = 'button';
      edit.addEventListener('click', () => {
        const [s, id] = k.split(':');
        pn.site = s; pick($('pn-s'), s, 'v'); fillPanels(); $('pn-panel').value = id; $('pn-text').value = o.text; $('pn-from').value = o.from || ''; $('pn-to').value = o.to || ''; grow(); $('pn-text').focus();
      });
      const btns = el('div', 'adm-btns'); btns.append(edit, rm); row.appendChild(btns);
      box.appendChild(row);
    });
  };
  // the box grows with what is typed, so all of it can be seen
  const grow = () => { const t = $('pn-text'); t.style.height = 'auto'; t.style.height = t.scrollHeight + 2 + 'px'; };
  $('pn-text').addEventListener('input', grow);
  $('pn-s').addEventListener('click', (e) => { const b = e.target.closest('.bills-sort-btn'); if (!b) return; pn.site = b.dataset.v; pick($('pn-s'), pn.site, 'v'); fillPanels(); });
  $('pn-form').addEventListener('submit', async (ev) => {
    ev.preventDefault(); pnSay('');
    const id = $('pn-panel').value, text = $('pn-text').value.trim();
    if (!id || !text) { pnSay('A panel and some text are needed.', 'bad'); return; }
    const key = pn.site + ':' + id;
    const btn = $('pn-add'); btn.disabled = true;
    try {
      pn.map = await pnCall('POST', { action: 'set', key, text, from: $('pn-from').value, to: $('pn-to').value });
      $('pn-text').value = ''; $('pn-from').value = ''; $('pn-to').value = ''; grow(); drawPn(); pnSay('Shown. It appears under the heading within a couple of minutes.', 'good');
    } catch (err) { pnSay(err.message, 'bad'); } finally { btn.disabled = false; }
  });
  (async () => {
    try { pn.panels.house = await readPanels('/index.html'); } catch { /* an empty list says so below */ }
    try { pn.panels.senate = await readPanels('/senate.html'); } catch { /* the same */ }
    fillPanels();
    try { pn.map = await pnCall('GET'); } catch (err) { pnSay(err.message, 'bad'); }
    drawPn();
  })();
})();
