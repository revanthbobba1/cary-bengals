# End-of-Season Features — Plan

Living document for the features that wrap up a season: championship share card, season wrapped,
season awards ballot, offseason mode, and a public explainer of the playoff odds feature. Written
to be picked up across several sessions; update the status table as work lands.

Last reviewed: 2026-12-20. The league final is **week 17**. Everything here ships as **one batched
release** (`develop` → `main`) after week 17 settles, per the Netlify credit constraint in
`AGENTS.md`. Each workstream is its own PR into `develop`.

## 1. What already exists (do not rebuild)

| Feature                          | Where                                                                                     |
| -------------------------------- | ----------------------------------------------------------------------------------------- |
| Playoff bracket, consolation     | `lib/playoffs/bracketView.ts`, `components/PlayoffBracket.tsx`                            |
| The Loser rule + home banner     | `lib/playoffs/consolation.ts`, `currentLoser.ts`, `app/Main.tsx`                          |
| Playoff odds, clinch/elimination | `lib/playoffs/odds.ts`; shown in the home standings (Playoff %, Bye %, Last %, badges)    |
| Champion banner on home          | `app/Main.tsx` (`champion`); shows once the final is decided, until the season rollover   |
| Owner trophy case                | `app/history/owner/[slug]/page.tsx`: titles, runner-ups, Loser years, weekly award badges |
| League history tabs              | `components/history/HistoryTabs.tsx`; **`Seasons` is already the default tab**            |
| Share images                     | `lib/og/card.tsx` + `app/og/{owner,rivalry,article}/…` (image routes, not pages)          |
| Report card, records, rivalry    | `lib/history/{reportCard,recordsData,rivalry}.ts`                                         |
| Poll reminders, admin patterns   | `supabase/migrations/054_poll_reminders.sql`, `app/admin/commissioner`, `app/admin/poll`  |

Only gap in the trophy case: titles are not shown on the league-members page (small, see §3.5).

## 2. Decisions (settled)

- **No new top-level tab or route for wrapped.** It lives on the existing `/history?tab=seasons`
  view, for the selected season. The home page gets a compact "Season wrapped" section under the
  champion banner that links into it.
- **No new page for share cards.** `/og/...` is the existing convention for _image_ endpoints
  (`/og/owner/[slug]` etc.). A card is an image a page points at from its metadata. We add image
  routes only. Both cards unfurl from the same page (`/history?tab=seasons&season=2026`):
  `generateMetadata` picks the image from a `card` query param (`champion` by default, `wrapped`
  for `&card=wrapped`). Share buttons copy the matching link.
- **Ballot voting rules:** self-votes are allowed. Ballots are anonymous; the commissioner reveals
  results manually.
- **Voting window:** opens when the final is decided; the close time is **editable by the
  commissioner** (default about one week out). Reuse the poll deadline editing and the reminder job
  (054).
- **Offseason countdown:** yes. It needs an NFL kickoff date in config, updated once a year via the
  `season-rollover` skill.
- **Every external-facing thing stays free** (Supabase, Netlify, GitHub Actions only).

- **Ballot categories (agreed 2026-12-20):** MVP, Manager of the Year, Best Trade, Worst Trade, Best
  Waiver Pickup, Biggest Heartbreak, plus one commissioner-defined custom category. Categories are
  rows the commissioner can edit, not hard-coded.
- **Where members vote (agreed 2026-12-20):** a section on the existing `/poll` page (members
  already go there), not a new route. Still verify that page's layout when building it.

### Still open

None. Revisit if the `/poll` layout turns out not to fit.

## 3. Workstreams

### 3.1 Season awards ballot (build first)

Largest piece and the only one needing a migration, and the final is days away, so start here.

- Migration `061_season_awards_ballot.sql`: ballot (season, opens_at, closes_at, results_revealed_at),
  categories (editable rows), votes (one row per voter per category, unique), results. RLS: members
  insert/update their own vote while the ballot is open; nobody but the commissioner reads votes
  (anonymity); results are public only after reveal. Check the live DB for existing triggers on any
  table touched before applying (the lesson from migrations 036/037).
- Commissioner screen in `/admin/commissioner`: open/close ballot, **edit close time**, edit
  categories, reveal results.
- Member voting UI (see "Where members vote" above). **Reminder email deferred**: the 054 reminder job is unmerged (`feature/poll-reminders-hold`), so there is no job to reuse; the reminder columns and `get_unvoted_award_voters` in 061 stay dormant until it ships.
- Winners feed the owner trophy case (new rows next to the weekly award badges), the Seasons-tab
  wrapped section, and the home page.
- **Gate:** do not start the voting UI until the migration is merged **and applied**.

### 3.2 Season wrapped

- `lib/season/wrapped.ts`: pure functions over data we already load. Champion and runner-up, highest
  and lowest score, biggest blowout, closest game, luckiest and unluckiest (from `reportCard.ts`),
  best waiver pickup and most active trader (transactions data). Reuse, don't re-derive.
- UI at the top of the Seasons tab for the selected season (`SeasonView`), and a compact section on
  the home page under the champion banner linking to
  `/history?tab=seasons&season=<year>`.
- Check how `SeasonView` handles an in-progress season (it has an `inProgress` flag); wrapped must
  only show for a decided final.
- Until the final is decided there is no real data, so build against the local fixture path
  (`NEXT_PUBLIC_SUPABASE_URL` containing `your-project-ref`); confirm fixtures include a finished
  final or add one.
- **As built (for 3.3):** `lib/season/wrapped.ts` (`buildWrapped`, pure) and `wrappedData.ts`
  (`loadWrapped(base, season)`, returns null until the final is decided) feed
  `components/history/SeasonWrapped.tsx` and the swipeable `OwnerRecap.tsx`. Fixture mode never
  reaches `/history` (`loadHistoryBase` returns null), so it was checked on a deploy preview with
  real data. "Best waiver pickup" became "Biggest waiver bid" (no points-after-pickup data).
  Playoff games are left out of score highlights before 2021. Per-card share images were left for
  3.3. Trades are stored once, under one team; `wrappedData.ts` and view `062` credit both sides.

### 3.3 Share cards

Depends on 3.2 (the page the links point at).

- `app/og/champion/[year]/route.tsx`: champion logo and name, final score, road to the title (reuse
  the logic in `ChampionshipSpotlight.tsx`).
- `app/og/wrapped/[year]/route.tsx`: the wrapped highlights.
- Both built on `lib/og/card.tsx` (`ogCard`, `Logo`, `loadLogo`). Satori only supports flexbox: every
  element with more than one child needs `display: 'flex'`. Follow the existing caching headers.
- `generateMetadata` on `app/history/page.tsx` (currently static `genPageMetadata`) chooses the image
  from `season` and `card`. Share buttons on the home banner and the wrapped section copy the link.
- Update CSP in `next.config.js` only if something external is added (it should not be).

### 3.4 Offseason mode

- After the final is decided, the home page drops weekly content (matchups, standings odds, this
  week's awards) and shows: champion banner, wrapped, the Loser, the ballot, and a "next season
  starts in N days" line.
- Kickoff date lives in config (`data/siteMetadata.js` or a small new constants file); add updating
  it to the **`season-rollover`** skill, and make the rollover reset offseason state.
- The champion banner already lasts until the rollover bumps `currentSeason`; offseason mode should
  use the same switch, not a second one.

### 3.5 Trophy case touch-up

Small. Show title counts (🏆 ×N) on the league-members page next to each member, linking to their
owner page. Add ballot winners to the owner trophy case once 3.1 lands.

### 3.6 Public explainer: how the playoff odds work

You asked for a write-up others can read about how the clinch/elimination feature is built.

- **User-visible:** a short plain-English "How are these odds calculated?" disclosure
  (`<details>`) under the home standings, no new page or tab. Covers: Monte Carlo simulation of the
  remaining games (5,000 runs), each team's score drawn from a normal distribution around its
  shrunk-toward-league average, ties broken by points for, and why clinch/elimination is _not_ read
  off the simulation (a 100% in 5,000 runs is not a proof).
- **Technical:** `docs/PLAYOFF_ODDS.md`, linked from `README.md`. Covers: win-count bounds (a team has
  clinched when at most N−1 others can still finish at or above its wins; eliminated when N or more
  already sit strictly above its best possible finish), the conservative treatment of ties, the
  deliberate omission of ESPN's tiebreakers, the 12-team/6-playoff/2-bye league shape, and the
  pure-function, no-I/O design. Source the content from the header comment of `lib/playoffs/odds.ts`
  and verify each claim against the code before writing it.

## 4. Order and gating

1. 3.1 Ballot (migration first; gate its UI on the migration being applied).
2. 3.2 Wrapped, then 3.3 Share cards (3.3 needs 3.2's page).
3. 3.4 Offseason mode, 3.5 touch-up, 3.6 explainer (independent; can go any time).
4. One release PR `develop` → `main` after week 17 settles (add the commissioner summary with the
   `release-summary` skill; merge still needs explicit approval).

## 5. Status

| Workstream            | Status                                                   | PR         |
| --------------------- | -------------------------------------------------------- | ---------- |
| 3.1 Awards ballot     | merged, 061 applied; reminder email deferred             | #270-#272  |
| 3.2 Season wrapped    | completed (includes #231 owner recap; 062 applied, #274) | #273, #275 |
| 3.3 Share cards       | not started                                              |            |
| 3.4 Offseason mode    | not started                                              |            |
| 3.5 Trophy case touch | not started                                              |            |
| 3.6 Odds explainer    | not started                                              |            |

## 6. Per-workstream checklist

Branch from `origin/develop`; run `yarn lint` and `yarn build` (the exact Netlify command) before
opening the PR; PR into `develop` with `Closes #N`; after merge close the issue by hand and delete
the Netlify preview; stop any local server you started.
