// The Members and Committees windows on a bill's own page (/bill/...), the same ones the board and the bill modal open: a Member's face or name, or a House committee's chip, opens it on the spot.
// The board's app.js gives them their data (the Clerk's Member file, the stats snapshot, the calendar); a bill page has no app.js, so the same requests are made here, and nothing else about the windows
// differs (lib/members.js and lib/committee-window.js do the drawing, the stacking and the closing). The Worker's address is the production one: lib/api-base.js points it at staging on a staging host.
(function () {
  'use strict';
  const API = 'https://api.evanhollander.org/house-floor/api';
  const get = (path) => fetch(`${API}/${path}`).then((r) => (r.ok ? r.json() : null));
  let xml = null;
  // the Clerk's Member file, read once
  const memberXml = () => (xml = xml || fetch(`${API}/member-data`).then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); }).then((d) => { if (!d || !d.xmlData) throw new Error('No xmlData in response'); return d.xmlData; }).catch((e) => { xml = null; throw e; }));
  const members = async () => {
    const doc = new DOMParser().parseFromString(await memberXml(), 'text/xml');
    return [...doc.querySelectorAll('member')].map((el) => {
      const t = (sel) => { const n = el.querySelector(sel); return n ? n.textContent.trim() : ''; };
      const st = el.querySelector('state');
      const sd = (t('statedistrict').match(/^[A-Z]{2}(\d\d)$/) || [])[1] || '';
      const assign = (sel, code) => [...el.querySelectorAll(`committee-assignments > ${sel}`)].map((c) => ({ code: c.getAttribute(code), rank: Number(c.getAttribute('rank')) || 0, lead: c.getAttribute('leadership') || '' }));
      const sworn = el.querySelector('sworn-date'), swornOn = sworn && /^\d{8}$/.test(sworn.getAttribute('date') || '') ? sworn.getAttribute('date') : '';
      const HOB = { CHOB: 'Cannon', LHOB: 'Longworth', RHOB: 'Rayburn' };
      return {
        id: t('bioguideID'), first: t('firstname'), last: t('lastname'), party: t('party'), state: st ? st.getAttribute('postal-code') : '', town: t('townname'),
        district: sd.replace(/^00$/, 'AL'), official: t('official-name'), phone: t('phone'),
        office: t('office-room') ? `${t('office-room')} ${HOB[t('office-building')] || t('office-building')}` : '',
        committees: assign('committee', 'comcode'), subcommittees: assign('subcommittee', 'subcomcode'),
        sworn: swornOn ? new Date(+swornOn.slice(0, 4), +swornOn.slice(4, 6) - 1, +swornOn.slice(6)).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' }) : '',
      };
    }).filter((m) => m.id);
  };
  let crec = null;
  const start = () => {
    if (window.CommitteeWindow) window.CommitteeWindow.init({
      roster: async () => (await members()).filter((m) => m.state !== 'XX'),
      today: () => null,
      calendar: () => get('calendar-committees'),
      site: (code) => get(`committee-site?code=${encodeURIComponent(code)}`),
      known: () => {},
      day: (date) => get(`committee-meetings?date=${encodeURIComponent(date)}`),
      bills: () => [],
    });
    if (window.Members) window.Members.init({
      meetings: () => null,
      floor: () => null,
      record: () => (crec = crec || get('crec').catch(() => null)),
      profile: (id) => get(`member-profile?id=${encodeURIComponent(id)}`).catch(() => null),
      snapshot: (congress) => get(`member-stats?congress=${congress}`),
      rolls: (congress, after) => get(`member-rolls?congress=${congress}&after=${encodeURIComponent(after || '')}`),
      roster: async () => new Map((await members()).map((m) => [m.id, m])),
    });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
