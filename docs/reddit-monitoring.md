# Reddit: finding threads worth answering

Reddit blocks requests from cloud servers (checked 12 Dec 2026: the JSON and search feeds answered 403/404 from this environment), and promotion by bots gets accounts banned. So nothing here posts or reads Reddit by itself. The work is split:

1. **F5Bot** (free, f5bot.com) watches Reddit for chosen phrases and emails the organiser when one appears in a new post or comment.
2. **The organiser** looks at the thread, and if it is worth answering, pastes the link or the text to Claude.
3. **Claude drafts** a short, genuine reply. **The organiser edits and posts it by hand.** Nothing is ever posted automatically.

The Reddit account's profile is the real advertisement. Most comments should just be useful; a link is the exception.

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
| r/chessbeginners | Beginners, many asking how to find a first tournament. | Probably the most natural place for the calendar. Read the rules first. |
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
