// Your own notes on a bill. A small pencil beside the track star on any bill card (House and Senate) opens a grey strip that continues the card downward; the bill's modal has the same note under its title; what you type is kept in
// this browser only (localStorage, key `bill-notes-v1`, one entry per bill, keyed by the normalized id so "H.R. 1" and "HR 1" are one note). Nothing is sent anywhere.
//
// It decorates the cards the page draws, whenever it draws them (a MutationObserver), so no card template has to know about notes. A card with a note shows the strip open; a card
// without one shows nothing until the pencil is used. Clearing a note and leaving the field closes the strip.
(function (root) {
  'use strict';
  const KEY = 'bill-notes-v1';
  const MAX = 2000;

  const norm = (id) => (root.BillId && root.BillId.normalizeBillId ? root.BillId.normalizeBillId(id) : String(id || '').toUpperCase().replace(/[.\s]/g, ''));
  let notes = {};
  function load() { try { const m = JSON.parse(root.localStorage.getItem(KEY) || '{}'); notes = m && typeof m === 'object' && !Array.isArray(m) ? m : {}; } catch { notes = {}; } }
  function save() { try { root.localStorage.setItem(KEY, JSON.stringify(notes)); } catch { /* storage full or blocked: the note lasts until the page closes */ } }

  const PENCIL = '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.14" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4z"/></svg>';
  const open = new Set();   // keys whose strip is open although empty, so a redraw of the list does not close the one being typed in
  let focusKey = null;

  const grow = (ta) => { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; };

  function setOpen(wrap, on) {
    const fold = wrap.querySelector('.bill-note');
    const btn = wrap.querySelector('.bill-note-btn');
    if (!fold) return;
    fold.classList.toggle('open', on);
    fold.setAttribute('aria-hidden', String(!on));
    fold.inert = !on;
    if (btn) { btn.classList.toggle('has-note', !!notes[wrap.dataset.noteKey]); btn.setAttribute('aria-expanded', String(on)); }
  }

  // `wrap` is a bill card's wrapper (the pencil sits on its corner and the strip continues the card) or the top of a bill's modal (the pencil sits in the header row, the strip under the title)
  function decorate(wrap, animate) {
    const modal = wrap.classList.contains('bill-modal-top');
    const card = modal ? null : wrap.querySelector(':scope > .bill-card[data-bill-id]');
    const label = modal ? ((wrap.querySelector('.bill-modal-id') || {}).textContent || '').trim() : card && card.dataset.billId;
    const key = label && norm(label);
    if (!key) return;
    if (wrap.dataset.noteKey === key && wrap.querySelector('.bill-note')) return;
    wrap.dataset.noteKey = key;
    const has = !!notes[key];

    const btn = root.document.createElement('button');
    btn.type = 'button';
    btn.className = 'bill-note-btn' + (has ? ' has-note' : '') + (modal ? ' in-modal' : '');
    btn.setAttribute('aria-label', has ? 'Edit your note on this bill' : 'Add a note to this bill');
    btn.dataset.tooltip = has ? 'Edit your note' : 'Add a note';
    btn.innerHTML = PENCIL;

    const fold = root.document.createElement('div');
    fold.className = 'bill-note' + (modal ? ' in-modal' : '');
    const inner = root.document.createElement('div');
    inner.className = 'bill-note-in';
    const ta = root.document.createElement('textarea');
    ta.className = 'bill-note-text';
    ta.rows = 1; ta.maxLength = MAX; ta.spellcheck = true;
    ta.placeholder = 'Your note. Kept in this browser only.';
    ta.setAttribute('aria-label', 'Your note on ' + label);
    ta.value = notes[key] || '';
    const pad = root.document.createElement('div');
    pad.className = 'bill-note-pad';
    pad.appendChild(ta); inner.appendChild(pad); fold.appendChild(inner);
    if (modal) { const h = wrap.querySelector('.bill-modal-header'); if (!h) return; h.appendChild(btn); wrap.appendChild(fold); } else wrap.append(btn, fold);

    const on = has || open.has(key);
    if (animate && on) { setOpen(wrap, false); root.requestAnimationFrame(() => root.requestAnimationFrame(() => { setOpen(wrap, true); grow(ta); })); } else { setOpen(wrap, on); }
    if (on) root.requestAnimationFrame(() => grow(ta));
    if (focusKey === key) { ta.focus({ preventScroll: true }); }

    btn.addEventListener('click', () => {
      const now = !fold.classList.contains('open');
      if (now) open.add(key); else if (!ta.value.trim()) open.delete(key);
      if (!now && ta.value.trim()) { setOpen(wrap, false); open.delete(key); } else setOpen(wrap, now);
      if (now) { grow(ta); ta.focus({ preventScroll: true }); }
    });
    ta.addEventListener('focus', () => { focusKey = key; });
    ta.addEventListener('input', () => {
      grow(ta);
      const v = ta.value.slice(0, MAX);
      if (v.trim()) notes[key] = v; else delete notes[key];
      save();
      btn.classList.toggle('has-note', !!notes[key]);
      btn.dataset.tooltip = notes[key] ? 'Edit your note' : 'Add a note';
      // the same bill can be on the page twice (a week's list and a panel): keep the copies equal
      root.document.querySelectorAll('[data-note-key="' + key + '"] .bill-note-text').forEach((o) => { if (o !== ta && o.value !== ta.value) { o.value = ta.value; grow(o); } });
    });
    ta.addEventListener('blur', () => {
      if (focusKey === key) focusKey = null;
      if (!ta.value.trim()) { open.delete(key); setOpen(wrap, false); ta.value = ''; }
    });
    ta.addEventListener('keydown', (e) => { if (e.key === 'Escape') ta.blur(); e.stopPropagation(); });
  }

  let queued = false;
  function sweep(animate) {
    queued = false;
    root.document.querySelectorAll('.bill-card-wrap, .bill-modal-top').forEach((w) => decorate(w, animate));
  }
  function start() {
    load();
    sweep(false);
    new root.MutationObserver(() => { if (!queued) { queued = true; root.requestAnimationFrame(() => sweep(false)); } }).observe(root.document.body, { childList: true, subtree: true });
    // another tab of this site changed a note
    root.addEventListener('storage', (e) => {
      if (e.key !== KEY) return;
      load();
      root.document.querySelectorAll('[data-note-key]').forEach((w) => {
        const k = w.dataset.noteKey, ta = w.querySelector('.bill-note-text');
        if (!ta || root.document.activeElement === ta) return;
        ta.value = notes[k] || ''; setOpen(w, !!notes[k] || open.has(k)); grow(ta);
      });
    });
  }
  if (root.document) { if (root.document.readyState === 'loading') root.document.addEventListener('DOMContentLoaded', start); else start(); }
  root.BillNotes = { _norm: norm };
})(typeof globalThis !== 'undefined' ? globalThis : window);
