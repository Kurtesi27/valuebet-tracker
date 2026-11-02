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
3. Optional Pinnacle prices are de-vigged to estimate fair probabilities and expected value.
4. The dashboard and bankroll tracker present existing match data and recorded bets.

Comparing raw odds alone can be misleading: bookmaker prices include a margin, and prices from different markets or timestamps are not directly comparable. Estimates depend on data freshness and market comparability and are not guarantees of profit.

The application does not scrape bookmaker websites or use headless browsers.

## Architecture & Tech Stack

- **Frontend:** Next.js App Router and TypeScript for the dashboard, with modular CSS and shared global theme tokens.
- **Odds provider:** The Odds API, called only from server-side routes.
- **Data layer:** Prisma ORM with PostgreSQL, storing normalized fixture data, bankroll entries, and API response cache.
- **Analysis layer:** TypeScript calculations for implied probabilities, vig removal, fair odds, and expected value.
- **Data flow:** The Odds API → PostgreSQL cache → local filtering → display.

## Odds cache and value estimates

The `/odds` page covers ten configurable European domestic leagues and three UEFA
club competitions, plus the Turkish Super Lig. Each selected league's
response is stored in PostgreSQL for 30 minutes. Filter changes use the data
already loaded by the browser; explicit refreshes only request leagues whose
cache has expired.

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

3. **Configure the database connection** in `.env`. Set `DATABASE_URL` to a PostgreSQL connection URL matching the provider configured in `prisma/schema.prisma`. For the Odds API filter, also set `ODDS_API_KEY` to your The Odds API key. Keep this key in server environment variables; never expose it in client-side code.

4. **Apply the Prisma schema and generate the client:**

   ```bash
   npx prisma db push
   npx prisma generate
   ```

5. **Start the Next.js development server:**

   ```bash
   npm run dev
   ```

   Open the local URL printed by Next.js in your browser.

### Odds filter

The `/odds` page searches the `h2h` (1X2) market across the configured European
leagues and UEFA club competitions. Select leagues and use **Atualizar odds selecionadas** to
load their prices. Each league is cached in PostgreSQL for 30 minutes; another
refresh during that period reads the cache instead of spending more API
credits. Changing the target odd, tolerance, result, bookmaker criterion, or
league selection filters the already-loaded data without calling The Odds API.
Updating a league that has no fresh cache uses one API request/credit for that
league, so select only the leagues you need to conserve the free monthly quota.
When Pinnacle offers a complete 1X2 market, the page also removes its margin by
normalizing the inverse odds, shows the resulting fair probability/odd, and
estimates EV against the best available price as `(fair probability × best odd) - 1`.
This is an estimate, not a guarantee of profit.

To try it locally:

1. Copy `.env.example` to `.env` and set `DATABASE_URL` and `ODDS_API_KEY`.
2. Run `npx prisma db push` and `npx prisma generate` after pulling schema
   changes.
3. Run `npm run dev`, open `/odds`, select one or more leagues, then click
   **Atualizar odds selecionadas**.
4. Adjust the filters locally. To add a result, enter the Portuguese bookmaker,
   actual decimal odd, and stake; it is saved as a pending bet and appears in
   `/bankroll`.

On Vercel, configure `DATABASE_URL` and `ODDS_API_KEY` in the project's
Environment Variables for every environment where the app runs. Apply
`npx prisma db push` against that database before using the new page. This
feature calls The Odds API only from a server route; it does not use scraping or
headless browsers.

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
