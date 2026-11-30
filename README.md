# Tomorrow — a simple "plan tonight" to-do app

Plan the next day's tasks before you sleep, tick them off during the day, and see an overview of what you achieved.

## Features
- **🌙 Plan tomorrow** — add tasks (with High/Medium/Low priority) for the next day. Opens by default after 6 pm.
- **☀️ Today** — check off tasks as you go.
- **Carry over** — one click moves unfinished tasks forward (today → tomorrow, or yesterday → today).
- **📊 Overview** — done today, done this week, completion rate, day streak, a 7-day chart, and a list of recently achieved tasks.

## Run it
Requires Node.js 18+. No dependencies to install.

```bash
npm start          # or: node server.js
# open http://localhost:3000
```

Use a different port with `PORT=4000 npm start`.

## Hosted test version
`hosted/index.html` is a single-file build of the same UI that stores tasks in your claude.ai account instead of the Node server, so it can be opened from phone or laptop without running anything:
https://claude.ai/artifact/5TKhwd4TEknKnAyb3Xr3oU

## Structure
```
server.js            # Node HTTP server: serves the UI + REST API, stores data in data/tasks.json
public/              # Frontend (plain HTML/CSS/JS), same design language as the Expense manager
  index.html
  style.css          # dark + light theme (follows the device setting)
  ui.js              # all screens; talks to a `store` object
  store-api.js       # store backed by the REST API
hosted/
  store-cloud.js     # store backed by claude.ai cloud storage
  index.html         # built single-file page: `npm run build:hosted`
scripts/build-hosted.js
test/api.test.js   # API tests (npm test)
data/              # Created at runtime; git-ignored
```

## API
| Method | Endpoint | Body / query |
|---|---|---|
| GET | `/api/tasks?date=YYYY-MM-DD` | list tasks for a day |
| POST | `/api/tasks` | `{ title, date, priority }` |
| PATCH | `/api/tasks/:id` | `{ title?, done?, priority?, date? }` |
| DELETE | `/api/tasks/:id` | — |
| POST | `/api/tasks/carry-over` | `{ from, to }` moves unfinished tasks |
| GET | `/api/stats?today=YYYY-MM-DD` | overview numbers |

## Ideas for later
Reminders/notifications, recurring tasks, categories/tags, login + cloud database, mobile PWA install.
