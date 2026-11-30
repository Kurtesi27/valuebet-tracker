# ValueBet Tracker & Market Discrepancy Engine

![Status: Active Development](https://img.shields.io/badge/status-active%20development-orange)
![TypeScript](https://img.shields.io/badge/TypeScript-blue?logo=typescript&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-black?logo=next.js&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?logo=prisma&logoColor=white)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-4169E1?logo=postgresql&logoColor=white)
![Work in Progress](https://img.shields.io/badge/WIP-in%20progress-yellow)

An odds-filtering and bet-tracking application that caches football markets from The Odds API, compares prices with configurable filters, and records bets in a Next.js dashboard.

> **Work in Progress:** Supported markets, leagues, and analysis features may change.

## Overview

The app loads football fixtures and bookmaker odds from The Odds API and provides:

1. A server-side API route fetches selected leagues and stores responses in a PostgreSQL cache for 30 minutes.
2. The `/odds` page filters cached `h2h` markets in the browser, without making API requests for each filter change.
3. The `/odds` page estimates the selected outcome's probability from de-vigged
   market odds, current Elo ratings, and recent results when available.
4. A daily server-side API-Football job stores finished results and Elo snapshots
   in separate tables, leaving existing bet records untouched.
5. The dashboard and bankroll tracker present existing match data and recorded bets.

Comparing raw odds alone can be misleading: bookmaker prices include a margin, and prices from different markets or timestamps are not directly comparable. Estimates depend on data freshness and market comparability and are not guarantees of profit.

The application does not scrape bookmaker websites or use headless browsers.

## Public bankroll with administrator access

The bankroll dashboard is publicly readable, but changing, importing, resolving,
or deleting bets requires the administrator session. Configure
`BANKROLL_ADMIN_PASSWORD` (at least 12 characters) and
`BANKROLL_SESSION_SECRET` (at least 32 characters) in `.env` for local
development and in the deployment platform's server-side environment variables
for production. Use unique, randomly generated values and never expose them with
a `NEXT_PUBLIC_` prefix.

Open `/login` to sign in. The HttpOnly session cookie expires after seven days.
There is no public registration: this single-admin setup keeps the existing
shared bankroll intact while preventing visitors from changing it. The data
remains visible to visitors by design.

## Auditing team-name matches

To compare bookmaker names in the local odds cache with Elo team names without
calling any provider or changing the database, run this from PowerShell:

```powershell
node --env-file=.env --import tsx scripts/report-team-name-matches.ts |
  Set-Content -Encoding utf8 "$env:TEMP\team-name-report.csv"
Invoke-Item "$env:TEMP\team-name-report.csv"
```

The CSV marks Elo resolutions as `associado` and includes the raw names found
in cached match history. Unresolved rows include candidate Elo names for manual
review. Candidate suggestions are not applied automatically. The report only
contains teams already present in the local odds cache, match-history cache,
and Elo database.

## Architecture & Tech Stack

- **Frontend:** Next.js App Router and TypeScript for the dashboard, with modular CSS and shared global theme tokens.
- **Odds provider:** The Odds API, called only from server-side routes.
- **Results provider:** API-Football v3, called by an authenticated server-side
  daily job.
- **Data layer:** Prisma ORM with PostgreSQL, storing normalized fixture data, bankroll entries, and API response cache.
- **Analysis layer:** TypeScript calculations for market probabilities, seeded
  Elo ratings, and an Elo-based adjustment from recent results.
- **Data flow:** Odds and results APIs → PostgreSQL cache → local filtering → display.

## Odds cache and value estimates

The `/odds` page covers ten configurable European domestic leagues and three UEFA
club competitions, plus the Turkish Super Lig. Each selected league's
response is stored in PostgreSQL for 30 minutes. Filter changes use the data
already loaded by the browser; explicit refreshes only request leagues whose
cache has expired.

The odds page records the first displayed pre-match selection above 50% for each
fixture. The selected outcome and probability are frozen, then the daily
API-Football sync settles the prediction against the final score. The `/probability`
page reports accuracy in the 50–55%, 55–60%, 60–65%, 65–70%, and 70%+
probability buckets and can filter by competition and team. Only fixtures
displayed by the active odds filters are recorded; duplicate views do not
overwrite the original forecast.

### Estimated match confidence

The confidence field is an estimate for the selected 1X2 outcome, not a
guarantee or a promise of a winning record. It starts with the average
bookmaker market probabilities after proportional margin removal. Current Elo
ratings can adjust that market baseline by up to 35%; when each team has ten
available prior results, the model also blends in recent form and opponent
context. The existing result providers remain cached as a fallback. API-Football
results are included after the daily Elo job processes them.

Results are requested server-side from football-data.org when its key and
competition coverage are available, with TheSportsDB as a fallback for
supported competitions. Belgium, Sweden, Norway, and the English Championship
are archived from API-Football's daily fixture-by-date results by the Elo cron;
these histories accumulate across runs and do not rely on TheSportsDB league IDs.
The free
football-data.org key currently has coverage for some competitions only; cup
history availability is especially limited (the English EFL Cup is currently
supported where the configured key allows it). Both
sources are cached in the existing PostgreSQL API-cache table. A missing result history,
an unsupported competition, or a provider error uses the current Elo ratings
when available, otherwise falling back to the market-only estimate. The first
version does not include injuries, lineups, or other
unavailable match context; its accuracy must be assessed against real outcomes.

### Elo ratings and API-Football results

The separate `EloTeam` and `EloMatch` Prisma models store team ratings and
processed results without changing the existing `Team`, `Match`, odds, or bet
records. The initial ratings come from `elo_inicial.csv`; `import:elo` supports
a no-write simulation and an idempotent import that preserves existing Elo
ratings. The CSV ratings are dated 2026-11-03; fixtures before each team's
snapshot date are ignored. `lib/math/calcElo.ts` calculates rating changes
using a 45-point home advantage, competition weights, and goal-margin
multipliers. The authenticated
`/api/cron/elo-update` route fetches finished API-Football fixtures, processes
each fixture ID once, replays results chronologically to account for late score
updates, and records before/after ratings transactionally.

`EloMatch` is retained as the continuous, non-destructive match history. Odds
confidence loads only the latest ten played matches per team from `EloMatch`,
excluding future or unprocessed matches, rather than loading the full table. For a team-specific
query, `getRecentTeamEloMatches(teamId, limit)` in
`lib/services/eloMatchHistory.ts` returns the requested number of non-future
matches in chronological played-date order, with goals, result, opponent, and
before/after Elo values.

Names from bookmaker odds and match-result providers are reconciled through
accent/punctuation normalization and explicit team aliases. Elo is only shown
when a name resolves to one imported team; teams absent from the initial ratings
remain without an Elo value rather than receiving a guessed match.

The Vercel configuration schedules the Elo cron at 03:00 UTC. This is 03:00 in
Lisbon during winter and 04:00 during daylight-saving time; the route accepts
both local hours. A database ledger prevents duplicate daily runs. Vercel Hobby
scheduling is approximate (up to 59 minutes late), so it cannot guarantee
execution at exactly 03:00. Set `API_FOOTBALL_KEY` and `CRON_SECRET` in the
server environment. API-Football calls are never made by the browser.

### Fair probability and expected value

Decimal odds imply a raw probability of `1 / odds`, but the probabilities for all outcomes in a bookmaker market typically sum to more than 1. The excess is the market overround, commonly called the vig or margin. For a market with `n` outcomes and decimal odds `oᵢ`:

**Raw implied probability**

```text
qᵢ = 1 / oᵢ
```

**Overround**

```text
overround = (Σ qᵢ) - 1
```

**Proportional de-vigged probability**

```text
pᵢ = qᵢ / Σ qⱼ
```

The resulting `pᵢ` values sum to 1 and provide a simple fair-market estimate under proportional margin allocation. The corresponding fair decimal odds are `1 / pᵢ`.

Given an estimated probability `p` and offered decimal odds `o`, expected value per unit staked is:

```text
EV = (p × o) - 1
```

A positive value indicates theoretical positive expected value under that probability estimate; it is not a guarantee of profit. Results depend on data freshness, market comparability, and the assumptions used to estimate probabilities.

## Roadmap

### Completed

- [x] The Odds API league filtering with a PostgreSQL cache
- [x] Prisma schema for fixtures and odds data
- [x] De-vigging and fair-probability calculations
- [x] Dashboard tables for reviewing fixtures and market data
- [x] Separate Elo tables, initial ratings, and daily API-Football result processing

### Upcoming

- [ ] Add a scheduled refresh for selected league caches
- [ ] Add webhook alerts for configurable market discrepancies and +EV candidates

## Local Setup

### Prerequisites

- Node.js and npm
- PostgreSQL (the current Prisma schema uses the PostgreSQL provider)

### Install and run

1. **Install dependencies:**

   ```bash
   npm install
   ```

2. **Create your local environment file:**

   macOS/Linux:

   ```bash
   cp .env.example .env
   ```

   Windows PowerShell:

   ```powershell
   Copy-Item .env.example .env
   ```

3. **Configure environment variables** in `.env`: set `DATABASE_URL`,
   `ODDS_API_KEY`, `API_FOOTBALL_KEY`, and `CRON_SECRET`. The
   `FOOTBALL_DATA_API_KEY` is optional. Keep all API keys and the cron secret
   server-side; never expose them in client-side code.

4. **Apply the Prisma schema and generate the client:**

   ```bash
   npx prisma db push
   npx prisma generate
   ```

5. **Review and import the initial Elo ratings:**

   ```powershell
   npm run import:elo
   npm run import:elo -- --apply
   ```

   The first command only validates and simulates the CSV import. The second
   creates missing rows in `EloTeam` only; it never updates or deletes existing
   teams and does not touch bets, logs, or any other table. Existing Elo ratings
   are preserved.

6. **Start the Next.js development server:**

   ```bash
   npm run dev
   ```

   Open the local URL printed by Next.js in your browser.

7. **Run targeted checks:**

   ```bash
   npm run test:elo
   npm run test:api-football
   npm run test:match-confidence
   npm run test:probability-tracking
   ```

   To test the live ingestion locally, start `npm run dev` and call
   `/api/cron/elo-update` with `Authorization: Bearer <CRON_SECRET>`. In
   development, the time window is not enforced; the request does call
   API-Football and may use API quota.

### Odds filter

The `/odds` page searches the `h2h` (1X2) market across the configured European
leagues and UEFA club competitions. Select leagues and use **Atualizar odds e confiança**
to load their prices. Each league is cached in PostgreSQL for 30 minutes; another
refresh during that period reads the cache instead of spending more API
credits. Filter fixtures by date, league, and result count. Each card displays
the average odds across available bookmakers and estimated probabilities for
home win, draw, and away win. Changing filters only filters already-loaded data
and does not call The Odds API.
Updating a league that has no fresh cache uses one API request/credit for that
league, so select only the leagues you need to conserve the free monthly quota.
The explicit refresh button refreshes stale result histories needed for the
selected competitions; both odds and results use their own 30-minute cache.
The confidence estimate combines the no-margin market probability with current
Elo ratings and, when available, the last ten results per team. The
football-data.org key is optional and must be kept server-side.

To try it locally:

1. Copy `.env.example` to `.env` and set `DATABASE_URL`, `ODDS_API_KEY`,
   `API_FOOTBALL_KEY`, and `CRON_SECRET`. `FOOTBALL_DATA_API_KEY` is optional.
2. Run `npx prisma db push` and `npx prisma generate` after pulling schema
   changes, then run `npm run import:elo -- --apply` once after reviewing the
   dry-run with `npm run import:elo`.
3. Run `npm run dev`, open `/odds`, select one or more leagues, then click
   **Atualizar odds e confiança**.
4. Adjust the date, league, and result-count filters locally.

On Vercel, configure `DATABASE_URL`, `ODDS_API_KEY`, `API_FOOTBALL_KEY`, and
`CRON_SECRET` in the project's Environment Variables. `FOOTBALL_DATA_API_KEY`
is optional. Apply `npx prisma db push` to the intended database and run the
initial Elo import once before relying on the cron. The daily cron is enabled
by `vercel.json`; Vercel supplies the `CRON_SECRET` authorization header when
that variable is configured. API calls are made only from server routes; the
app does not use scraping or headless browsers.

### Bankroll tracker

The bankroll dashboard is available at `/bankroll`. It uses the existing `BetLog`
model while keeping tracker-only entries separate from bets associated with a match.
The initial bankroll is €500, matching the reference bankroll already shown by the
ValueBet dashboard. ROI is net profit divided by total stake.
The year selector scopes dashboard metrics, the monthly chart, and history; the
default year is 2026. The month filter and manual-entry date are kept within the
selected year. The dashboard also summarizes ROI, P&L, win rate, and pending
stakes by normalized bet type for the active year.
Manual entries can be marked pending; pending stakes are shown separately and do
not affect bankroll, profit, ROI, or settled win/loss totals until resolved. Bets
can be resolved as Green, Red, or Void from the history table.

After pulling this feature, update the local database and generated Prisma client:

```bash
npm install
npx prisma db push
npx prisma generate
```

This repository currently has no checked-in Prisma migration history, so `db push`
is used to add the new nullable match relation and tracker fields without resetting
the existing PostgreSQL database. Stop the Next.js development server before running
these Prisma commands on Windows so its loaded query-engine file does not prevent
client regeneration; restart the server afterward. For spreadsheet imports, use `.xlsx` or `.csv` files
with the date in column A, bet type in E, stake in F, and net result in G. The
import endpoint accepts files up to 10 MB and reports skipped rows.

Then start the app with `npm run dev` and open `http://localhost:3000/bankroll`.
Run the import parser checks with `npm run test:bankroll-import`.

### Correcting imported bet dates from 2024

The importer normalizes dates from 2024 (including two-digit `24` dates) to 2026.
To correct records already in the database, back up the database and run this
one-time command from the project directory:

```bash
npm run fix:bankroll-2024-dates
```

The script updates only `BetLog` dates in 2024, preserving each date's month, day,
and UTC time down to milliseconds. It can safely be run again; already corrected
2026 records are left unchanged.

## License

This project is licensed under the MIT License.
