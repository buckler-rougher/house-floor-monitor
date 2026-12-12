# Dev harness

Makes the site renderable and **reproducible off-network**, which is the
precondition for touching `styles.css`. Nothing here loads on a normal page view.

## Why this exists

Two things made CSS work on this site unverifiable:

1. **You can't run it locally.** The worker's CORS allowlist is
   `house-floor.evanhollander.org` and `monitor-a6i.pages.dev` only, so every API
   call from `localhost` fails and the page renders empty.
2. **You can’t see 21 of the 23 floor modes.** `prayer`, `sine-die`, `tellers`,
   `joint-meeting` and the rest only appear when the House is actually in that
   state. Refactoring their CSS blind means finding out weeks later, live.

## Usage

```bash
npm run dev                 # http://localhost:3456
```

| URL | What it does |
|---|---|
| `/?fixtures` | serve every API call from `dev/fixtures/`, off-network |
| `/?fixtures&mode=prayer` | …and drive the app into one floor mode |
| `/dev/screens.html` | all 23 modes on one page + snapshot capture |
| `/?fixtures&freeze=0` | fixtures, but with a live clock |
| `/?fixtures&mismatch` | …and every other closed vote in the roll log has the Clerk's count one above DomeWatch's, to show the (!) beside the Vote Series counts |

Mode names are in `fixtures/modes/index.json`. `?mode=` also works without
`?fixtures` (it just calls the existing `window.lockMode`), but then the panels
are empty unless the House happens to be sitting.

## How mode selection works

The harness does **not** force the body class. It feeds the app crafted
proceedings and lets the real `autoSwitchModeFromProceedings()` in `app.js`
choose, then pins the result. So a fixture that stops selecting its own mode is
itself a regression signal — the console warns when the app lands somewhere
other than the mode you asked for.

`node dev/check-modes.mjs` re-checks all 23 statically, without a browser.

## Snapshots

The baseline for a CSS refactor is a **computed-style dump**, not screenshots:
deterministic, diffs as text, no headless browser, and no antialiasing noise.

```bash
# 1. before touching CSS
open http://localhost:3456/dev/screens.html   # → "Capture snapshots"
node dev/save-snapshot.mjs before ~/Downloads/snapshots.json

# 2. make the CSS change, re-capture
node dev/save-snapshot.mjs after ~/Downloads/snapshots.json

# 3. diff — exits 1 if anything moved
node dev/compare.mjs before after
node dev/compare.mjs before after --verbose --mode prayer
```

`compare.mjs` groups by property, so "letter-spacing changed on 86 elements"
reads as one line rather than 86.

Snapshot sets are gitignored — they're large and machine-specific.

### The capture protocol matters

Four things had to be fixed before before/after captures agreed with each other
on an *unchanged* stylesheet. Skip any of them and the diff reports a different
random handful of modes each run:

1. **Bust the stylesheet, not just the page.** `styles.css?v=NNN` is its own URL,
   so cache-busting the page URL still serves the cached CSS. Frames then render
   a mix of old and new. `harness.js` now re-points every stylesheet link at a
   unique URL on each harness load. This was the single biggest source of
   phantom diffs.
2. **Wait for the DOM to stop growing.** Panels are built asynchronously as
   fixture data arrives; under load that runs well past any fixed delay, and an
   early capture yields a half-built page (the tell is an element count far
   below the ~3157 steady state). `__ready()` polls for a stable element count.
3. **Don't depend on `requestAnimationFrame`.** It does not fire in a hidden or
   background document, so a bare rAF await hangs whenever the pane isn't
   visible. `__ready()` races it against a timer.
4. **Exclude used-value geometry.** `width`, `height`, `margin` (which resolves
   `auto` to px) and the bounding box settle at slightly different moments
   depending on when async content lands. `__digest()` drops them by default;
   pass `{geometry: true}` when geometry is what you're testing. Any real layout
   change still shows up, because it must first change one of the *inputs* to
   layout — display, padding, border, font — which stay in the digest.

Always capture as: **fresh cache-busted load → `__ready()` → `__digest()`**, and
never compare a frame that has been sitting idle against a freshly loaded one.

### The SSE stub replays two events

The `EventSource` stub is not silent. In normal operation the Durable Object
pushes most panel data, so a stub that only reports "open" leaves whole panels
empty and untestable:

- **`connected`** — app.js only fetches the cold-start bundle (which carries
  `rollLog`) when the stream announces cold server caches. Without it the
  roll-call path never runs at all.
- **`bills`** — the bills panel is populated by this push;
  `fetchBillsThisWeek()` is reached only for date overrides. Without it the panel
  renders "No bills subject to a rule".

Adding these raised the steady-state element count from ~3157 to ~4053, so any
digest baseline captured before them is not comparable to one captured after.

### Known residual nondeterminism

Two known races produce digest diffs with an *unchanged* stylesheet. Both are
app-level, not CSS:

- **Chamber seats.** `#floor-arch` children 406 and 439 flip between
  `class="seat vacant"` and `class="seat"` — the vacancy list races member data.
  Expect `recess` to report 2 changed elements.
- **Proceedings bill links.** `linkifyBillNumbers()` emits `proc-bill-link` (a
  button opening the modal) when `billDataMap` already holds the bill, and
  `proc-bill-external` (an anchor to congress.gov) when it does not — so whether
  bills loaded before proceedings rendered changes the class. Usually shows up
  in `debate`.

A third source is transient UI state: a batch capture can catch a hover- or
focus-revealed element open (`#connection-dashboard`, `#weather-panel`), which
shows up as a large diff — ~90 elements — on one arbitrary mode.

Anything beyond those is a real change. **When a mode differs, re-check that one
mode alone, with the old and the new stylesheet back to back, before believing
it.** Every diff investigated so far has turned out to be capture noise, and the
single-mode re-check settles it in under a minute:

    old CSS, run twice  -> same hash?   (is the mode itself stable)
    new CSS, run twice  -> same hash?
    old vs new          -> differ?      (only now is it real)

## Files

| | |
|---|---|
| `harness.js` | `fetch`/`EventSource`/`Hls` interception, frozen clock, mode pinning |
| `fixtures/base/` | captured API payloads (public, unauthenticated) |
| `fixtures/modes/` | **generated** per-mode overrides |
| `make-mode-fixtures.mjs` | regenerates `fixtures/modes/` from one table |
| `capture-fixtures.sh` | re-captures `fixtures/base/` from production |
| `check-modes.mjs` | static check that each fixture selects its own mode |
| `screens.html` | all-modes review page + snapshot capture |
| `snapshot.js` | computed-style snapshotter (runs in the page) |
| `save-snapshot.mjs` / `compare.mjs` | file and diff snapshot sets |

### Probes and one-offs

Not part of the harness. Each answers one question about a source and is run by
hand; none are asserted and none run in CI. Every one carries its own usage line
at the top of the file.

| | |
|---|---|
| `caption-lead.mjs` | does the caption stream see morning business before the Clerk records it? |
| `proceedings-lag.mjs` | how long after a floor action does it reach the board? |
| `senate-rollcall-probe.mjs` | does the Senate caption track carry a roll call vote, or go silent through it? |
| `grade.mjs` | grades caption-derived speaker attribution against the Congressional Record (the only consumer of `lib/crec.js` outside its test) |
| `make-demo-aca.mjs` | builds the demo from the real 21 March 2010 session |
| `make-demo-debate.mjs` | builds the demo's debate mode from H.R. 3684 (117th) |
| `make-tally-replay.mjs` | builds the tally sequence the demo replays over SSE |

## Known limitations

- **`screens.html` is local-only.** Production sends `X-Frame-Options: DENY`
  (`_headers`), so the iframes only work against `npm run dev`.
- **The live video is deliberately dead.** `<video src>` and hls.js bypass
  `window.fetch`, so `hls-url.json` is blanked and `window.Hls` is stubbed. The
  PiP renders as an empty black box on purpose — that keeps snapshots stable.
- **`serve` drops query strings on `/index.html`.** It 301s to `/index`. Always
  link to `/?…`, never `/index.html?…`.
- Loading all 23 modes at once in `screens.html` is slow (23 app instances);
  leave "load on scroll" checked for browsing, uncheck only to capture.

## Finding: two chamber seats race on load

See "Known residual nondeterminism" above — `#floor-arch` children 406 and 439
sometimes render as vacant and sometimes not, with identical inputs. Harmless
visually, but it is a real race in app.js worth a look.

## Finding: `sine-die` mode looks unreachable in production

Not a harness bug — worth fixing separately. The recess branch
(`app.js:5745`) returns on any `items[0]` containing `"adjourn"`, and it runs ~90
lines before the sine-die check at `app.js:5835`. Every realistic Clerk phrasing
of a sine die adjournment contains "adjourn" — including app.js's own fallback
string at `:7479`, *"The House stands adjourned sine die."* So the sine-die
branch can probably never be reached, and `body.sine-die-mode` never applies.

`fixtures/modes/sine-die/` deliberately avoids the word "adjourn" so the mode is
reachable and its CSS can still be baselined.

## The Senate board, offline

`/senate?fixtures&state=vote` (use the clean `/senate`: the dev server drops the query string when
it redirects `/senate.html`). `dev/senate-harness.js` serves every API call from `dev/fixtures/senate/`
(a point-in-time capture of the live endpoints, with the nominations list cut to 80), pins the clock
at 2026-09-30T14:00:00Z (`?freeze=0` to unpin), clears the saved call and view from localStorage, and
puts the board in a state: `idle` `prayer` `pledge` `morning-business` `wrap-up` `leader` `quorum`
`vote` `ended`. The floor mode and the call go through the real code paths (`/senate/quorum` is
stubbed; `lib/senate-call.js` builds the call from captions).

`dev/css-compare.js` is the check for a stylesheet change: it digests every element's complete
computed style under the page's stylesheet, swaps the link for another, digests again and reports
every difference.

```js
// in the page console, or via a script tag
await __cssCompare('/styles.senate.css')   // { elements: 5211, same: true, diffs: 0, first: [] }
await __cssCompare('/styles.house.css')    // on the House harness, /?fixtures&mode=vote
```

Animations are paused at their start so a pulse caught mid-cycle is not a difference, and the page is
waited for until its height and element count have been still for 3 seconds (`__cssSettle`): a page
that is still settling changes between the two digests whatever the CSS is. If a result looks wrong,
run the control `await __cssCompare('/styles.css')` (the page's own stylesheet against itself); it
must be SAME, and whatever it reports is noise, not the stylesheet. Use a timer,
never `requestAnimationFrame`, in anything run through the browser pane: it does not fire when the
pane is hidden.

## Are the other people's servers still there?

`npm run check-upstreams` (`dev/check-upstreams.mjs`) looks at everything the boards read from
outside, in two groups: the deployed Worker's routes (shape checked, not just a 200) and the pages
and feeds the Worker scrapes, read with the same parsers the Worker uses. It exits 1 on a FAIL; a
warning is something that can be legitimately empty (no bills this week while the House is out). A 5xx
or dropped connection is retried once, and a pass on the retry is reported as a warning rather than
hidden. `--worker` and `--direct` run one group. It exists because the House Clerk deleted
`evs/<year>/index.asp` without notice and the live board showed "--" until somebody pasted a console
log. It deliberately does not check the FAA feed directly: its WAF refuses any non-browser client
outside Cloudflare.

## Staging (several threads share one `staging` branch)

`dev/ship.sh --staging "message"` no longer force-pushes. It commits on a feature branch, then `dev/staging.sh add` merges that branch onto the **latest** staging and pushes normally, retrying if another thread pushed first. A real clash with another branch stops with the file names and changes nothing. `dev/ship.sh --staging-list` (or `dev/staging.sh list`) shows which branches are on staging; `dev/staging.sh remove BRANCH` takes one off. Never `git push --force` to staging by hand.
