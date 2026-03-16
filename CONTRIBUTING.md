# Contributing to Ride Analyzer

This project is hosted and deployed on [Manus](https://manus.im), with the source code mirrored to GitHub. External contributors (human or AI) can modify files on GitHub, and changes are pulled back into the Manus environment for deployment. This guide explains the project architecture, what is safe to change, and what requires special handling.

---

## Architecture Overview

The project uses a **React 19 + Tailwind 4 + Express 4 + tRPC 11** stack with Manus OAuth for authentication and a MySQL/TiDB database managed through Drizzle ORM. The live site is deployed and hosted on Manus infrastructure, which injects environment variables, manages the database, and handles OAuth.

| Layer | Tech | Key Files |
|-------|------|-----------|
| Frontend | React 19, Tailwind CSS 4, shadcn/ui, Recharts | `client/src/pages/`, `client/src/components/` |
| Routing | wouter | `client/src/App.tsx` |
| API | tRPC 11 with Zod validation | `server/routers.ts` |
| Database | Drizzle ORM on MySQL/TiDB | `drizzle/schema.ts`, `server/db.ts` |
| Analysis | TypeScript interval detection, HR drift, calorie estimation | `server/analysis/engine.ts`, `server/analysis/calories.ts` |
| Auth | Manus OAuth + Strava OAuth | `server/_core/oauth.ts`, `server/stravaOAuth.ts` |
| Storage | S3 via platform helpers | `server/storage.ts` |
| Tests | Vitest | `server/*.test.ts` |

---

## Project Structure

```
client/
  index.html              ← HTML shell, meta tags, font imports, service worker registration
  public/
    manifest.json          ← PWA manifest
    sw.js                  ← Service worker for offline caching
  src/
    App.tsx                ← Route definitions and layout wrapper
    index.css              ← Global theme (CSS variables, colors, fonts)
    main.tsx               ← React providers (do not modify)
    const.ts               ← Frontend constants, login URL helper
    pages/                 ← Page-level components (one per route)
    components/            ← Reusable UI components and shadcn/ui primitives
    contexts/              ← React contexts (theme)
    hooks/                 ← Custom hooks
    lib/trpc.ts            ← tRPC client binding (do not modify)

server/
  routers.ts               ← All tRPC procedures (API endpoints)
  db.ts                    ← Database query helpers
  stravaOAuth.ts           ← Strava OAuth callback handler
  storage.ts               ← S3 storage helpers
  analysis/
    engine.ts              ← Interval detection, HR drift, recovery algorithms
    calories.ts            ← Calorie burn estimation (power-based, HR-based, MET)
  _core/                   ← ⚠️ FRAMEWORK PLUMBING — DO NOT MODIFY

drizzle/
  schema.ts                ← Database table definitions (Drizzle ORM)
  0001_*.sql ... 0004_*.sql ← Migration files (auto-generated)

shared/
  const.ts                 ← Shared constants
  types.ts                 ← Shared TypeScript types
```

---

## What Is Safe to Modify

The following files and directories can be freely edited on GitHub. Changes will merge cleanly when pulled into the Manus environment.

### Frontend Pages (`client/src/pages/*.tsx`)

These are the safest files to modify. Each page is a self-contained React component that renders inside the dashboard layout. You can change text, restyle elements, rearrange cards, add new UI sections, or adjust chart configurations. The existing pages are:

| Page | Route | Purpose |
|------|-------|---------|
| `Home.tsx` | `/` | Ride list with empty state |
| `RideDetail.tsx` | `/ride/:id` | Individual ride view with power/HR chart and intervals |
| `Analysis.tsx` | `/analysis` | Analysis history list |
| `AnalysisDetail.tsx` | `/analysis/:id` | HR drift, recovery, and interval comparison charts |
| `StravaConnect.tsx` | `/strava` | Strava connection management |
| `Upload.tsx` | `/upload` | FIT file upload |
| `Profile.tsx` | `/profile` | Athlete profile (weight, age, gender, FTP) |
| `AboutAnalysis.tsx` | `/about` | Explanation of analysis algorithms |

### Styling (`client/src/index.css`)

The global theme is defined here using CSS custom properties. You can change the color palette, border radius, font families, and spacing tokens. The theme uses OKLCH color format for Tailwind CSS 4 compatibility.

### Static PWA Files (`client/public/`)

The `manifest.json` and `sw.js` files control PWA behavior. You can update the app name, theme color, caching strategy, or icon URLs.

### HTML Shell (`client/index.html`)

Meta tags, font imports, and the service worker registration script live here. Safe to modify for SEO, accessibility, or adding external resources.

### Analysis Algorithms (`server/analysis/`)

The interval detection engine (`engine.ts`) and calorie estimation module (`calories.ts`) are pure TypeScript with no platform dependencies. You can tune detection thresholds, adjust calorie formulas, or add new analysis metrics. These files have comprehensive test coverage in `server/*.test.ts`.

### Shared Types (`shared/`)

Constants and TypeScript type definitions shared between client and server. Safe to extend with new types.

### Test Files (`server/*.test.ts`)

All test files use Vitest. You can add new tests or modify existing ones. Current test files:

| File | Tests |
|------|-------|
| `auth.logout.test.ts` | Auth logout procedure |
| `rides.test.ts` | Ride CRUD and router structure |
| `calories.test.ts` | Calorie estimation (power, HR, MET methods) |
| `strava-secrets.test.ts` | Strava credential validation |
| `zwift.test.ts` | Analysis engine and router structure |

---

## What Requires Caution

These files can be modified but need additional steps when pulled into Manus.

### Routes (`client/src/App.tsx`)

Adding or removing routes is fine, but you must ensure the corresponding page component exists in `client/src/pages/` and is properly imported. If you add a new route, also add a sidebar entry in `client/src/components/DashboardLayout.tsx`.

### API Procedures (`server/routers.ts`)

You can add new tRPC procedures or modify existing ones. Keep the existing import structure and use `publicProcedure` or `protectedProcedure` from the framework. New procedures must use Zod schemas for input validation. The file is organized into sub-routers: `rides`, `analysis`, `profile`, `calories`, and `strava`.

### Database Helpers (`server/db.ts`)

New query helper functions can be added as long as they reference tables already defined in `drizzle/schema.ts`. If you need a new table, see the section below on what to avoid.

### Strava OAuth (`server/stravaOAuth.ts`)

The OAuth callback handler can be modified to capture additional athlete data from Strava. The `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET` are injected via environment variables managed in Manus.

---

## What to Avoid Modifying

The following files and directories should **not** be modified externally. Changes to these require the Manus deployment environment.

### `server/_core/` (Framework Plumbing)

This entire directory is managed by the Manus platform. It contains OAuth handling, tRPC context creation, environment variable loading, the Vite dev server bridge, LLM helpers, and other infrastructure. Modifying these files will likely break the deployment.

### `drizzle/schema.ts` (Database Schema)

Schema changes require generating migration SQL (`pnpm drizzle-kit generate`) and then applying it to the live database using the Manus database tool (`webdev_execute_sql`). If you need a schema change, describe it in a GitHub issue or PR comment, and it will be applied through the Manus environment.

### `package.json` / `pnpm-lock.yaml` (Dependencies)

Adding or removing npm packages requires running `pnpm install` inside the Manus sandbox. If you need a new dependency, note it in your commit message or PR description so it can be installed during the pull.

### `.env` Files (Secrets)

Environment variables are managed through the Manus secrets system and are never committed to the repository. The following variables are injected at runtime:

| Variable | Purpose |
|----------|---------|
| `DATABASE_URL` | MySQL/TiDB connection string |
| `JWT_SECRET` | Session cookie signing |
| `VITE_APP_ID` | Manus OAuth app ID |
| `OAUTH_SERVER_URL` | Manus OAuth backend |
| `STRAVA_CLIENT_ID` | Strava API credentials |
| `STRAVA_CLIENT_SECRET` | Strava API credentials |
| `BUILT_IN_FORGE_API_*` | Manus platform APIs |

Do not hardcode any of these values. Use `process.env.VARIABLE_NAME` on the server side.

### `client/src/main.tsx` and `client/src/lib/trpc.ts`

These are framework-level wiring files. `main.tsx` sets up React providers, and `trpc.ts` configures the tRPC client. Modifying them can break the client-server communication.

---

## Workflow for External Changes

1. **Make your changes** on a branch or directly on `main` in the GitHub repo.
2. **Commit with a clear message** describing what changed and any special requirements (new dependencies, schema changes, etc.).
3. **Request a pull** in the Manus chat by saying something like "pull the latest from GitHub and deploy."
4. The Manus agent will pull changes, resolve any conflicts, run tests, apply any necessary migrations, and save a new checkpoint.
5. The updated site can then be published from the Manus Management UI.

### Commit Message Conventions

Use clear commit messages that help the Manus agent understand what needs to happen:

```
feat: add power zone badges to interval list

Adds colored zone badges (Z1-Z7) next to each interval based on FTP percentage.
No new dependencies. No schema changes.
```

If your change requires special handling, note it explicitly:

```
feat: add ride notes feature

Adds a notes field to rides. 
⚠️ SCHEMA CHANGE: needs new `notes` TEXT column on `rides` table
⚠️ NEW DEPENDENCY: needs `pnpm add @tiptap/react`
```

---

## Tech Stack Quick Reference

| Technology | Version | Documentation |
|------------|---------|---------------|
| React | 19 | [react.dev](https://react.dev) |
| Tailwind CSS | 4 | [tailwindcss.com](https://tailwindcss.com) |
| tRPC | 11 | [trpc.io](https://trpc.io) |
| Drizzle ORM | latest | [orm.drizzle.team](https://orm.drizzle.team) |
| Zod | 3 | [zod.dev](https://zod.dev) |
| Recharts | 2 | [recharts.org](https://recharts.org) |
| shadcn/ui | latest | [ui.shadcn.com](https://ui.shadcn.com) |
| Vitest | latest | [vitest.dev](https://vitest.dev) |
| wouter | 3 | [github.com/molefrog/wouter](https://github.com/molefrog/wouter) |

---

## Running Tests

Tests are written in Vitest and live in `server/*.test.ts`. To run them locally (if you have the project set up):

```bash
pnpm test
```

All 30 tests should pass. If you add new features, please add corresponding tests.
