# Newsletter: setup and how to send

One mailing list in **MailerLite** (free plan). People get on it in two ways, both through the Worker:

- the signup form on the site (the "Stay in the loop" band on the front page and the news page) posts to `/api/subscribe`;
- a registrant is added when the registration is confirmed: when Stripe reports the payment, or at once for a free registration (GMs). Unpaid attempts never join the list.

MailerLite removes duplicates by email, handles the unsubscribe link and keeps unsubscribed people unsubscribed (the Worker never sends a `status`, so it cannot re-subscribe anyone). The newsletter is sent **by hand** in MailerLite; its API is only used to add subscribers. Payment receipts and registration emails do not go through this list.

## One-time setup

1. **MailerLite account**: authenticate the sender domain `nordicchess.fi` (Domains → add the DNS records MailerLite shows in the Cloudflare DNS) and send from `info@nordicchess.fi`.
2. **Group**: Subscribers → Groups → create "Newsletter". Its id is in the group's URL or in the API (`GET /api/groups`).
3. **Double opt-in: keep it OFF** (Account settings → Subscribe settings). Subscribers do not confirm anything. Abuse is handled by the bot check instead: the signup form uses the same Cloudflare Turnstile as the registration form (`TURNSTILE_SECRET`, `PUBLIC_TURNSTILE_SITEKEY`) plus a hidden trap field. It loads only when someone starts filling in the form.
4. **API token**: Integrations → MailerLite API → Generate new token.
5. **Cloudflare** (Worker → Settings → Variables and secrets):

   | Name | Type | Value |
   |---|---|---|
   | `MAILERLITE_API_KEY` | Secret | the API token |
   | `MAILERLITE_GROUP_ID` | Text | the group id |

   Until both are set, the signup form answers with an error and registrations are simply not synced.
6. **Backfill** (once): import the Google Form responses (CSV) and the existing registrants (email column of the organiser CSV export) into the group in MailerLite (Subscribers → Add subscribers → Import).

## Writing and sending an issue

1. Copy `newsletter/issues/example-welcome.md` to a new file in `newsletter/issues/` (name it `YYYY-MM-topic.md`) and write the text in Markdown. A news article from `src/content/news/en/` works as it is.
2. Build it: `npm run newsletter -- newsletter/issues/<file>.md`. This writes `newsletter/out/<file>.html` and `<file>.preview.html` (open the preview in a browser, also at phone width).
3. In MailerLite: Campaigns → Create campaign → set the subject (the title) and the group → **Custom HTML editor** → paste the contents of `<file>.html`. Send yourself a test, check it, send.

Writing: front matter needs `title` (also the subject) and optionally `preheader` (the grey preview text in the inbox; a news article's `summary` is used if there is none), `date`, `image` and `imageAlt` (a banner at the top). In the text: `##` headings, lists, `> quotes`, `---` lines. A link titled "button" becomes a button: `[Register now](/register/ "button")`. Links starting with `/` get the full nordicchess.fi address. Images go in `public/newsletter/` and are written `![Alt text](/newsletter/name.jpg)`; **deploy the site before sending**, because emails load images from the web. Keep images under about 200 KB and the email under 100 KB (Gmail cuts longer ones).

The unsubscribe and "view in browser" links in the footer are MailerLite's `{$unsubscribe}` and `{$url}` and only work in the sent email. The preview points them nowhere.
