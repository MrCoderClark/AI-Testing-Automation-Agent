# Self-Hosted Browser Test Runner — Design Spec

**Date:** 2026-05-11  
**Status:** Approved

---

## Overview

A Next.js web application that lets users connect a GitHub repository, run browser automation tests using a self-hosted Playwright engine, and watch recorded sessions in an embedded video player — mirroring the Browserbase UI experience without any dependency on Browserbase's infrastructure.

---

## Architecture

### Tech Stack

| Layer | Choice | Notes |
|---|---|---|
| Framework | Next.js 15 (App Router, TypeScript) | Full-stack, API routes + UI |
| UI | Tailwind CSS + shadcn/ui | Dark-themed component library |
| Auth | NextAuth.js | GitHub OAuth |
| Database | NeonDB (PostgreSQL, serverless) | via Drizzle ORM + `@neondatabase/serverless` |
| Browser Engine | Playwright (Node.js) | Self-hosted, no Browserbase dependency |
| Session Recording | Playwright `recordVideo` | Outputs `.webm` video file |
| Real-time Streaming | Server-Sent Events (SSE) | Streams console output live during test run |

### System Diagram

```
┌─────────────────────────────────────────────────┐
│  Next.js App                                    │
│  ┌──────────────┐  ┌──────────────────────────┐ │
│  │  GitHub Auth │  │  Test Runner UI          │ │
│  │  Repo Picker │  │  Session Replay UI       │ │
│  └──────────────┘  └──────────────────────────┘ │
│         │                      │                │
│  ┌──────▼──────────────────────▼─────────────┐  │
│  │           API Routes                       │  │
│  │  /api/sessions  /api/run  /api/video/[id] │  │
│  └──────────────────┬────────────────────────┘  │
│                     │                           │
│  ┌──────────────────▼───────────────────────┐   │
│  │   Playwright Worker (Node.js child proc) │   │
│  │   recordVideo → /sessions/<id>/          │   │
│  │   console + network + events → NeonDB    │   │
│  └──────────────────────────────────────────┘   │
└─────────────────────────────────────────────────┘
```

---

## Pages & Routes

### UI Routes

| Route | Description |
|---|---|
| `/` | Dashboard — recent sessions, aggregate stats |
| `/repos` | GitHub repo list — connect and disconnect repos |
| `/runner` | Test Runner — target URL input, execution queue, live console |
| `/sessions/[id]` | Session Replay — video player + debug tabs |

### API Routes

| Route | Method | Description |
|---|---|---|
| `/api/auth/[...nextauth]` | GET/POST | GitHub OAuth (NextAuth.js) |
| `/api/run` | POST | Start a Playwright session; returns `sessionId` |
| `/api/sessions` | GET | List all sessions (paginated) |
| `/api/sessions/[id]` | GET | Session metadata + logs |
| `/api/sessions/[id]/stream` | GET (SSE) | Live console output stream during execution |
| `/api/video/[id]` | GET | Serve `.webm` recording file |

---

## Database Schema (PostgreSQL / NeonDB)

```sql
-- GitHub repos connected by user
repos (
  id              uuid PRIMARY KEY,
  user_id         text NOT NULL,  -- GitHub user ID string from NextAuth session
  github_repo_id  text NOT NULL,
  name            text NOT NULL,
  full_name       text NOT NULL,
  connected_at    timestamptz DEFAULT now()
)

-- One session per test run
sessions (
  id          uuid PRIMARY KEY,
  status      text NOT NULL,  -- 'running' | 'completed' | 'failed'
  target_url  text NOT NULL,
  started_at  timestamptz DEFAULT now(),
  duration    integer,        -- seconds
  video_path  text            -- relative path to .webm file
)

-- Individual test cases within a session
tests (
  id          uuid PRIMARY KEY,
  session_id  uuid REFERENCES sessions(id),
  name        text NOT NULL,
  description text,
  tags        text[],
  status      text NOT NULL   -- 'pending' | 'running' | 'passed' | 'failed'
)

-- Console log lines captured during session
console_logs (
  id          uuid PRIMARY KEY,
  session_id  uuid REFERENCES sessions(id),
  level       text,           -- 'log' | 'warn' | 'error' | 'info'
  message     text NOT NULL,
  timestamp   timestamptz DEFAULT now()
)

-- Network requests captured during session
network_events (
  id           uuid PRIMARY KEY,
  session_id   uuid REFERENCES sessions(id),
  method       text,
  url          text NOT NULL,
  status_code  integer,
  timestamp    timestamptz DEFAULT now()
)

-- Page navigation events
page_events (
  id          uuid PRIMARY KEY,
  session_id  uuid REFERENCES sessions(id),
  type        text,           -- 'load' | 'navigate' | 'popup'
  url         text NOT NULL,
  timestamp   timestamptz DEFAULT now()
)
```

---

## UI Components

### Test Runner (`/runner`)

- **Header**: Page title + subtitle (mirrors Browserbase style)
- **URL Bar**: Target website URL input + Execution Options dropdown + Start Execution button
- **Execution Queue** (left panel): Scrollable list of test cards, each showing name, tags (pill badges), and status badge (Passed / Failed)
- **Test Detail** (right panel): Selected test name, description, Console Terminal Output block (dark terminal), status badge, and "Watch Recording" button that navigates to `/sessions/[id]`
- **Live streaming**: Console output lines append in real-time via SSE while test is `running`

### Session Replay (`/sessions/[id]`)

- **Metadata bar**: Session ID (truncated + copy button), Status badge, Started timestamp, Duration, Files count, Expires date
- **Video player**: HTML5 `<video>` element serving `/api/video/[id]` (.webm), with playback speed toggle (1x/2x) and fullscreen button
- **Timeline scrubber**: Native video `<input type="range">` synced to video `currentTime`
- **Debug tabs**: Pages, Tabs, Console, Network, Events — each tab renders its data from the session record in NeonDB

---

## Playwright Worker

Runs as a Node.js child process spawned by `/api/run`:

1. Launch Chromium with `recordVideo: { dir: './sessions/<sessionId>/' }`
2. Navigate to `targetUrl`
3. Attach event listeners:
   - `page.on('console')` → write to `console_logs` + emit via SSE
   - `page.on('request')` + `page.on('response')` → write to `network_events`
   - `page.on('load')` + `page.on('framenavigated')` → write to `page_events`
4. Execute test script (method TBD — test execution flow left for future phase)
5. On completion: close browser (triggers video file flush), rename video to `recording.webm`, update session `status` + `duration` in DB

---

## File Storage

Session videos are stored on the local filesystem under:
```
/sessions/<sessionId>/recording.webm
```

Served via `/api/video/[id]` with `Content-Type: video/webm` and range request support for video scrubbing.

---

## What Is TBD

- **Test execution method**: How tests are defined and triggered (auto-detect from repo, written in UI, AI-generated, or all three) — left for a future phase after the core runner infrastructure is built.
- **Execution Options content**: The options available in the "Execution Options" dropdown on the runner page (e.g. browser type, viewport size, timeout) — defined during implementation once test execution method is decided.

---

## Success Criteria

- User can connect a GitHub repo via OAuth
- User can enter a target URL and start a session
- Console output streams live to the Test Runner UI during execution
- After completion, "Watch Recording" opens the Session Replay page
- Session Replay plays back the `.webm` video with scrubbing
- Console, Network, and Events tabs show captured data from NeonDB
