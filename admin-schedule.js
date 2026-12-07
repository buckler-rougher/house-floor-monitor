// The admin page for measures added to the weekly schedule by hand (admin-schedule.html). It talks to the Worker's /api/admin/schedule-additions with a bearer token, kept in this browser only.
(function () {
  'use strict';
  const API = 'https://api.evanhollander.org/house-floor/api/admin/schedule-additions';
  const $ = (id) => document.getElementById(id);
  const LABEL = { rule: 'Under a rule', suspension: 'Under suspension', may: 'May be considered' };
  const KEY = 'adminToken';
  const keep = (v) => { try { v ? localStorage.setItem(KEY, v) : localStorage.removeItem(KEY); } catch { /* not remembered */ } };
  const kept = () => { try { return localStorage.getItem(KEY) || ''; } catch { return ''; } };

  // This week's Monday (the coming Monday from a weekend), and the next: the two weeks a schedule can be for.
  const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const mondays = () => {
    const d = new Date(); d.setHours(12, 0, 0, 0);
    const dow = d.getDay();
    d.setDate(d.getDate() + (dow === 0 ? 1 : dow === 6 ? 2 : 1 - dow));
    const next = new Date(d); next.setDate(next.getDate() + 7);
    return [d, next];
  };
  const nice = (s) => new Date(s + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  mondays().forEach((d) => { const o = document.createElement('option'); o.value = iso(d); o.textContent = 'Week of ' + nice(iso(d)); $('wk').appendChild(o); });

  const say = (text, kind) => { const s = $('say'); s.textContent = text || ''; s.className = 'say' + (kind ? ' ' + kind : ''); };
  const call = async (method, body) => {
    const token = $('tok').value.trim();
    if (!token) throw new Error('Paste the admin token first.');
    const r = await fetch(API, { method, headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 404) throw new Error('The token was not accepted.');
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error || 'Something went wrong (' + r.status + ').');
    keep(token);
    return j.entries || [];
  };

  const show = (entries) => {
    const ul = $('list'); ul.textContent = '';
    entries.slice().sort((a, b) => a.week.localeCompare(b.week)).forEach((e) => {
      const li = document.createElement('li');
      const t = document.createElement('div');
      t.textContent = e.id + ': ' + e.title;
      const small = document.createElement('small');
      small.textContent = 'Week of ' + nice(e.week) + ', ' + LABEL[e.section].toLowerCase();
      t.appendChild(small);
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'quiet'; b.textContent = 'Remove';
      b.addEventListener('click', async () => {
        try { show(await call('POST', { action: 'remove', week: e.week, section: e.section, id: e.id })); say('Removed.', 'good'); } catch (err) { say(err.message, 'bad'); }
      });
      li.append(t, b); ul.appendChild(li);
    });
    $('none').hidden = entries.length > 0;
  };

  $('add').addEventListener('click', async () => {
    say('');
    try {
      show(await call('POST', { action: 'add', week: $('wk').value, section: $('sec').value, id: $('bill').value, title: $('ttl').value }));
      $('bill').value = ''; $('ttl').value = '';
      say('Added. It shows on the site within a few minutes.', 'good');
    } catch (err) { say(err.message, 'bad'); }
  });
  $('forget').addEventListener('click', () => { keep(''); $('tok').value = ''; $('list').textContent = ''; say('Forgotten.'); });

  $('tok').value = kept();
  if ($('tok').value) call('GET').then(show).catch((e) => say(e.message, 'bad'));
})();
