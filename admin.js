// The admin page. Today it has one job: measures added by hand to the weekly schedule. Signing in is the server's business (functions/_admin-gate.js: nothing reaches this script until the owner has signed in at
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
    if (remove) { const b = el('button', 'adm-remove', 'Remove'); b.type = 'button'; b.addEventListener('click', remove); row.appendChild(b); }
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
})();
