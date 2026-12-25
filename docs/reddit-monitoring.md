# Reddit: finding threads worth answering

## Status (12 Dec 2026): plan chosen, not built yet

The threads must come to Claude automatically; Claude drafts replies and the organiser posts them by hand. Nothing is ever posted automatically.

Reddit blocks cloud servers (our own checks: the JSON and search feeds answered 403/404), and reports say Reddit's official API now needs approval and its RSS feeds are being shut down. So the chosen route is a scraper service:

1. **Apify** (free plan with $5 monthly credit; a $19/month plan if needed). Actor: **automation-lab/reddit-scraper** (cheaper at $1.15 per 1,000 posts on the free plan until 4 January 2027 and $1.00 per 1,000 from 5 January 2027 (comments $0.65 per 1,000, not used), plus $0.003 per run; includes post body text; subreddit search, newest first, time windows; no Reddit login). Not chosen: harshmaur/reddit-scraper ($2.00 per 1,000), getanyapi/reddit-search-scraper (no post text) and signalengine/reddit-keyword-monitor (depends on Reddit's RSS).

   The Worker secret `APIFY_TOKEN` holds the token. Code: `worker/social/reddit.ts`. Searches run by cron four times a day (05:20, 11:20, 17:20 and 23:20 UTC) and new threads are stored once in D1 (`reddit_threads`, created automatically). Endpoints (Bearer `SOCIAL_TOKEN`): `GET /api/social/reddit/inbox?status=new|drafted|skipped`, `POST /api/social/reddit/scan`, `POST /api/social/reddit/test` (one search, nothing stored; `{name, max, window}`), `POST /api/social/reddit/handled` (`{ids, status}`). Nothing is ever posted to Reddit automatically.
2. **Setup:** four runs a day, each looking at the last 7 hours only (so almost no result is billed twice): every new post in r/TournamentChess, and keyword matches in r/chessbeginners (r/chess was dropped in December 2026: its moderators delete advice threads soon after they are answered). Do not fetch comments (each comment is billed as a result). Expected cost is about $1-2 a month if 10-30 threads match a day; to be measured over a week.
3. **Pipeline:** the Worker calls the actor on a schedule (the Apify API token is a Cloudflare secret), keeps new threads in the database and skips ones already seen. A new endpoint, protected like `/api/social`, lets a scheduled Claude task read them, draft replies and update a private page. The organiser posts what they like.
4. **Next steps:** the organiser creates the Apify account; the API token goes in through the secure credential form (never in chat); Claude tests the actor with one small run (about 20 results) and shows the output; then build the Worker part.
5. **Risks:** scraping services work around Reddit's access rules (check Reddit's terms; read-only monitoring of public posts, never automatic posting), and community actors can break or change prices, so the Worker should make it easy to switch.

The older idea, F5Bot keyword alerts by email read through the Gmail connector (free, but only a snippet and a link), remains the fallback. Its keywords are below.

## What we can point to

| Site | What it is | Mention it when someone asks about |
|---|---|---|
| **chesstournamentcalendar.com** | Worldwide calendar of upcoming classical and rapid tournaments (about 2,000 listed, updated every 12 hours). Filters by country, month, time control and length; data from chess-results.com and FIDE. Interface in EN, ES, PT, DE, CS, FI. | finding tournaments in a country or region, "what is on near me / next month", first OTB tournament, long (7+ day) events |
| **chessherald.com** | Daily chess news in English, world rankings, players, major events, and a "Where to play" section for over-the-board tournaments. | news and results of events, rankings, where to play OTB |
| **Nordic Chess Festival** (nordicchess.fi) | 12–20 June 2027, Kangasala, Finland. Grandmasters, content creators and amateurs playing in the same week. | questions about festivals, summer tournaments in the Nordics or Finland, travelling to a tournament, playing next to known players and streamers |

The two sister sites are free, so they are the easy ones to recommend. The festival has an entry fee: see the rules below before mentioning it in a subreddit.

## Subreddits

| Subreddit | Why | Notes |
|---|---|---|
| r/chess | The big general community. | Rules (as I could find them, April 2024 rework): do not use it mainly to promote your own content; limited promotion is accepted; accounts with no history of taking part may not self-promote; paid products and services are generally not allowed. When in doubt, ask the moderators by modmail. **Check the live rules page.** |
| r/TournamentChess | Serious players preparing for tournaments. | I could not find its rules. Read the sidebar and wiki before the first link. |
| r/Finland, r/Suomi, and a local one for Tampere if it exists | Local interest in a chess event in Kangasala. | Check each one's rules on event promotion; Finnish threads can be answered in Finnish. |

Not verified: I found nothing reliable on an r/OTB subreddit. Look for other subreddits by searching Reddit for "chess tournament" and checking activity, rules and size, rather than adding any from a list.

## F5Bot keywords

F5Bot matches the exact phrase, anywhere on Reddit (it does not filter by subreddit), and its free plan limits keywords and alerts per day. Sources disagree on the numbers (one says 5 keywords): **check f5bot.com's pricing page and the FAQ**. A keyword that goes over its daily limit is switched off, so broad ones like "chess" would waste the budget.

Start with the phrases that matter most and add more if the budget allows.

**Our own names (every mention is worth seeing)**
- `nordic chess festival`
- `nordicchess.fi`
- `chessherald`
- `chesstournamentcalendar`
- `kangasala`

**People asking where to play (the best chances to be useful)**
- `chess tournament calendar`
- `find chess tournaments`
- `chess tournaments in europe`
- `first otb tournament`
- `chess festival` (will be noisy: drop it if it fills the daily limit)

## Replying

- **Say who you are.** If you mention one of our sites or the festival, say you run it ("I run a free calendar of …"). Hiding it is the quickest way to get removed, and Reddit's own rules ask for it.
- **Answer the question first.** The link comes after real help, and only when it is the answer. Many replies should have no link at all.
- **Keep it short and plain.** No sales language, no hashtags, no "check out".
- **Ratio.** Reddit's rule of thumb: most of what the account does should not be about our own projects. For every link, several comments that are just helpful.
- **The festival is paid.** r/chess says paid products and services are generally not allowed. Prefer the two free sites there. For the festival, ask the moderators first or mention it only when it is the natural answer.
- **Obey each subreddit's rules.** They differ, and the moderators' decision is final.
- **Never post in bulk or automatically**, and never from a second account.

## Asking Claude to draft a reply

Paste the thread (link or text) and say what you want: "draft a reply, mention the calendar", or "no promotion, just help". Claude writes a short draft in that tone, with the disclosure, and you edit and post it.
