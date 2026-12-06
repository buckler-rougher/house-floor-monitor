// A long list shown as its first few items and the top of the next, faded out along the bottom edge, with a + / - to open the rest: the Orders card's motif
// (`.calendar-card`) for a list of cards, in place of a "Show 8 more" button.
//
//   const c = ClampList.mount(listEl, { keep: 3, peek: 56, count: true })    keep: how many items are shown whole (a number, or a function that says); peek: px of the next one left under the fade;
//                                                  count: the button is a pill that says how many are hidden ("+ Show 8 more" / "Show less"); false is the plain round + / -, for a short inline list where a count means nothing
//                                                  words: ['More', 'Less'] puts those words on the pill in place of the count (a block of text, where "7 more" would not say what)
//   c.refresh()                                        after the items change (it also watches for them by itself)
//   c.close()                                          shut it (a new sort starts shut)
//
// `listEl` stays what it was (a ListSync list); it is moved into a wrapper that clips it. The clip is the height of the first `keep` items plus a slice (PEEK px) of the
// next one, so there is always something to see under the fade; with `keep` or fewer items there is no clip, no fade and no button. Opening grows the clip to the
// list's own height and lets it go (so the list follows later changes); closing sets it back. The fade is an overlay whose opacity changes, as the card's is.
//
//   ClampList.clampPx(tops, keep, peek, total)  pure: the clip height, or null when everything fits   (test/clamp-list.test.js)

(function (root) {
  const PEEK = 56;   // px of the next item left showing under the fade

  function clampPx(tops, keep, peek = PEEK, total = Infinity) {
    if (!tops || tops.length <= keep) return null;
    return Math.min(tops[keep] + peek, total);
  }

  function mount(list, { keep = 3, peek = PEEK, count = true, words = null } = {}) {
    if (!list || typeof document === 'undefined') return null;
    if (list._clamp) return list._clamp;
    const reduce = root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const wrap = document.createElement('div');
    wrap.className = 'clamp is-short';
    const body = document.createElement('div');
    body.className = 'clamp-body';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'clamp-toggle';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-label', 'Show all');
    btn.innerHTML = '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M1.5 6h9" /><path class="v" d="M6 1.5v9" /></svg>';
    if (count) { btn.classList.add('has-count'); btn.insertAdjacentHTML('beforeend', '<span class="clamp-count"></span>'); wrap.classList.add('has-count'); }
    list.before(wrap);
    wrap.append(body, btn);
    body.append(list);

    let open = false, busy = false, settle = null, frame = 0;
    const keepN = () => (typeof keep === 'function' ? keep() : keep);
    const items = () => [...list.children].filter((el) => el.dataset && el.dataset.key && !el.dataset.leaving && el.offsetParent !== null);   // not a row a filter has hidden (display: none)
    const height = () => { const tops = items().map((el) => el.offsetTop); return clampPx(tops, keepN(), peek, list.scrollHeight); };

    // the pill's words: how many rows are still hidden (every row from the first one under the clip), or "Show less" once it is open
    function label(tops) {
      if (!count) return;
      const hidden = tops && tops.length > keepN() ? tops.filter((t) => t >= tops[keepN()]).length : 0;
      const w = btn.querySelector('.clamp-count');
      const said = words ? (open ? words[1] : words[0]) : (open ? 'Show less' : `Show ${hidden} more`);
      if (w) w.textContent = said;
      btn.setAttribute('aria-label', words ? (open ? 'Show less' : `Show ${hidden} more`) : said);
    }
    function refresh() {
      if (busy) return;
      const px = height();
      label(items().map((el) => el.offsetTop));
      wrap.classList.toggle('is-short', px === null);
      if (px === null) { body.style.maxHeight = ''; if (open) setOpen(false, true); return; }
      body.style.maxHeight = open ? 'none' : px + 'px';
    }
    function setOpen(next, quiet) {
      open = next;
      wrap.classList.toggle('is-open', open);
      btn.setAttribute('aria-expanded', String(open));
      if (count) label(items().map((el) => el.offsetTop)); else btn.setAttribute('aria-label', open ? 'Show less' : 'Show all');
      if (quiet) return;
      clearTimeout(settle);
      busy = true;
      if (open) {
        body.style.maxHeight = body.scrollHeight + 'px';
        settle = setTimeout(() => { body.style.maxHeight = 'none'; busy = false; }, reduce ? 0 : 360);
      } else {
        body.style.maxHeight = body.scrollHeight + 'px';
        void body.offsetHeight;                      // commit that height before changing it (a transition cannot start from `none`)
        const px = height();
        body.style.maxHeight = px === null ? '' : px + 'px';
        settle = setTimeout(() => { busy = false; refresh(); }, reduce ? 0 : 360);
      }
    }
    btn.addEventListener('click', () => setOpen(!open));
    const soon = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(refresh); };
    if (root.ResizeObserver) new ResizeObserver(soon).observe(list);
    if (root.MutationObserver) new MutationObserver(soon).observe(list, { childList: true });

    const api = { refresh, close: () => { if (open) setOpen(false); }, wrap };
    list._clamp = api;
    refresh();
    return api;
  }

  // A block opening or closing inside a clamped list (a meeting's witnesses, an appropriations bill's steps): ListSync grows or shrinks the item that holds it, and for
  // that long the clip follows the list frame by frame with no transition of its own, so the clip, the item and the button above it move as one.
  function follow(list, ms = 340) {
    const wrap = list && list._clamp && list._clamp.wrap;
    if (!wrap || (root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    wrap.classList.add('is-following');
    const end = performance.now() + ms;
    const tick = () => {
      list._clamp.refresh();
      if (performance.now() < end) requestAnimationFrame(tick);
      else setTimeout(() => { wrap.classList.remove('is-following'); list._clamp.refresh(); }, 120);   // transition-free through the settling, so nothing twitches at the end
    };
    tick();
  }

  root.ClampList = { mount, clampPx, follow };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.ClampList;
})(typeof globalThis !== 'undefined' ? globalThis : this);
