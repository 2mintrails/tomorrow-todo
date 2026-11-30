# Tomorrow — plan tonight, wake up sorted

A home-screen app for planning the next day's tasks before you sleep, ticking them off during the day, and seeing what you achieved.
Same setup as the Expense Manager: the app is a page on GitHub Pages, and your tasks live in a small private server on your Cloudflare account.

## How it fits together

| Piece | What it is | Why |
|---|---|---|
| `index.html`, `style.css`, `ui.js`, `store.js` | The app you open on your phone. Hosted free on GitHub Pages. | The code is public, but it holds **no tasks**, only the screens. |
| `worker/index.js` | A small server on your Cloudflare account (`tomorrow-todo.twominutetrails.workers.dev`). | It receives each change and keeps it. |
| The Store | A private SQLite database inside that server (a "Durable Object"). | This is where your tasks actually live. Only reachable through the server, and only with your PIN. |
| PIN | A secret you choose, saved in GitHub Secrets and handed to Cloudflare. | Every request must carry it. 5 wrong tries locks the server (15 min, doubling up to 24 h). |
| `.github/workflows/deploy-worker.yml` | An automatic job on GitHub. | Whenever the server code changes, it sends the new version to Cloudflare. |

## One-time setup

1. **Add three secrets**: GitHub → this repo → Settings → Secrets and variables → Actions → *New repository secret*:
   - `CLOUDFLARE_API_TOKEN`: the same token the Expense Manager uses (or a new one: Cloudflare → My Profile → API Tokens → template **Edit Cloudflare Workers**).
   - `CLOUDFLARE_ACCOUNT_ID`: Cloudflare dashboard → Workers & Pages → right-hand side, *Account ID*.
   - `TODO_PIN`: any PIN you like (6+ digits recommended).
2. **Deploy the server**: Actions tab → *Deploy server to Cloudflare* → *Run workflow*. When it turns green, the server is live at `https://tomorrow-todo.twominutetrails.workers.dev`.
3. **Turn on the app page**: Settings → Pages → Source: *Deploy from a branch*, Branch: `main`, folder `/ (root)` → Save. After a minute the app is at `https://2mintrails.github.io/tomorrow-todo/`.
4. **On your iPhone**: open that page in Safari → Share → *Add to Home Screen*. Open it and enter your PIN.

## Everyday use

- **Tomorrow**: add tasks with High / Medium / Low priority. Opens by default after 6 pm.
- **Today**: tick tasks off. Unfinished tasks from yesterday can be moved to today in one tap (and today's to tomorrow).
- **Overview**: done today, this week, completion rate, day streak, the last 7 days, and everything you've achieved. Download a CSV backup or lock the app from here.
- **No signal?** Changes are kept on the phone and sent automatically once you're back online ("waiting to sync").
- **Updates**: when a new version is pushed, the app reloads into it the next time you open it.

## Changing the PIN

Update the `TODO_PIN` secret, then re-run the deploy workflow. Each device will ask for the new PIN.

## For development

```bash
echo "APP_PIN=123456" > .dev.vars
npx wrangler dev --var ALLOWED_ORIGIN:http://localhost:5500   # server on :8787
python3 -m http.server 5500                                    # the app; point SERVER in store.js at http://localhost:8787
```

Server API (every request needs the `X-PIN` header):

| Method | Path | |
|---|---|---|
| GET | `/api/ping` | check the PIN |
| GET | `/api/tasks?from=YYYY-MM-DD&to=YYYY-MM-DD` | tasks in a date range (both optional) |
| PUT | `/api/tasks/:id` | create or replace a task `{ title, date, priority, done, doneAt, createdAt }` |
| DELETE | `/api/tasks/:id` | delete a task |
| GET | `/api/export` | all tasks as CSV |
