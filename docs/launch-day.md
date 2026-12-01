# Launch runbook

Written 30 Nov 2026, the day before launch. The order matters. Part A can be done today without any effect on the live
teaser; part B is the launch itself. Items marked **(you)** need a login this repository does not have (Cloudflare, Stripe,
GitHub settings, Euronic); items marked **(Claude)** are repository or checking work.

## What was verified on the test site (30 Nov 2026)

- All 52 indexable pages, desktop and phone (104 page loads): no Content-Security-Policy or script errors.
- Registration form: the FIDE lookup works in a real browser under the policy (Eric Rosen, ID 2032562).
- A registration with a Russian FIDE ID (Nepomniachtchi, 4168119) is refused with `federation_blocked` (HTTP 403), before anything is stored.
- Admin API: 401 without or with a wrong token. Registration API: cross-site `Origin` refused (403), empty body refused (422).
- Finnish redirect: a Finnish browser without cookie goes to `/fi/…` (302); an English browser, a `lang=en` cookie and a crawler without `Accept-Language` do not.
- `/api/health`: `registration: true`, FIDE list month 2026-11. Headers: HSTS, CSP, nosniff, frame deny, referrer and permissions policy.
- Not testable from here: anything inside Cloudflare, Stripe or GitHub settings, a real payment, receipts, the webhook.

## The domain today

`nordicchess.fi` is **not on Cloudflare**. Its nameservers are Euronic's (`dnssec1/2/3.euronic.fi`). The apex has four A records
(GitHub Pages: 185.199.108.153, .109.153, .110.153, .111.153), `www` is a CNAME to `sabbetus.github.io`, and the email runs on
Google Workspace. No DNSSEC is set at the registry (no DS record), so changing nameservers needs no extra step.

Cloudflare can only serve the Worker on the bare domain once the zone is on Cloudflare, so the DNS has to move. Do it **today**:
it takes hours to propagate, and until the new name servers are active nothing else in part B can be finished.

Records that must exist in Cloudflare before the nameservers are changed (compare with Euronic's DNS panel; Cloudflare's
automatic import usually finds them, but check, and copy the full TXT values from Euronic):

| Type | Name | Value | Cloudflare proxy |
|---|---|---|---|
| A | `nordicchess.fi` | 185.199.108.153, 185.199.109.153, 185.199.110.153, 185.199.111.153 (four records) | **DNS only** (grey cloud): keeps the teaser alive until launch |
| CNAME | `www` | `sabbetus.github.io` | **DNS only** |
| MX | `nordicchess.fi` | priority 1, `smtp.google.com` (it is listed as `SMTP.GOOGLE.com`) | n/a |
| TXT | `nordicchess.fi` | `v=spf1 include:_spf.google.com ~all` | n/a |
| TXT | `google._domainkey` | `v=DKIM1; k=rsa; p=…` (the whole key, from Euronic) | n/a |
| TXT | `_dmarc` | `v=DMARC1; p=none;` | n/a |

Any other record Euronic shows (for example a verification TXT) must be copied too. If a record is missed, email or a service
silently breaks, so the check after the switch matters (A4).

## Part A: today, without launching

1. **(you) Move the domain's DNS to Cloudflare.** Cloudflare dashboard, Add a site, `nordicchess.fi`, Free plan. Check the
   records against the table above. In Euronic's panel change the nameservers to the two Cloudflare names. Wait until
   Cloudflare says the site is **Active**.
2. **(you) Cloudflare Web Analytics.** Done 1 Dec 2026: the site `nordicchess.fi` was added in Analytics & Logs, Web Analytics.
   Cloudflare only offered **automatic setup** (the site is deployed from Cloudflare), so Cloudflare adds the beacon to the pages
   itself once the domain is served by the Worker. Because of that, `PUBLIC_CF_ANALYTICS_TOKEN` must **not** be set as a build
   variable (the beacon would be added twice and every visit counted twice).
3. **(you) Turnstile.** Turnstile, add a widget for `nordicchess.fi`. Copy the site key and the secret.
4. **(you) Stripe, live mode.** Restricted key with only "Checkout Sessions: Write". Add a webhook endpoint
   `https://nordicchess.fi/api/stripe/webhook` with the events `checkout.session.completed`,
   `checkout.session.async_payment_succeeded`, `charge.refunded`; copy its signing secret (`whsec_…`). Enable cards, Apple Pay,
   Google Pay, MobilePay and Klarna; turn on receipt emails for successful payments (Settings, Customer emails). Put both
   secrets in the password manager; do not paste them into chat.
5. **(you) GitHub.** Settings, Secrets and variables, Actions: secrets `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`,
   `R2_SECRET_ACCESS_KEY` (the same R2 values the Claude environment uses) and the variable `SITE_URL` = `https://nordicchess.fi`.
6. **(you) Generate the admin key.** `openssl rand -base64 48` on your own computer; store it in the password manager.
7. **(you) Send Claude:** the chess-results link of the tournament, the final regulation documents (1:1 check), and the
   hotel booking codes, if they exist already.
8. **(Claude) Placeholder content removed** (done: the sample news item). Guests and side events contain no placeholders.
9. **(Claude) A4 check after the nameserver change:** `dig MX` and a test email to `info@nordicchess.fi`, and the teaser still loading.

Do **not** set `TURNSTILE_SECRET` or the Stripe live secrets on the Worker yet: they take effect on the test site at once
(Turnstile also needs the site key as a build variable), and live Stripe keys on a test site would take real payments.

## Part B: launch (in this order)

1. **(you) Cloudflare Access** for `/admin/*` and `/api/admin/*` (Zero Trust, Access, Applications, self-hosted, the named organiser
   emails only). **Rate limit** rule for `/api/fide/*` (Security, WAF, Rate limiting rules). These need the zone to be active.
2. **(you) Worker secrets** (Worker, Settings, Variables and secrets): `ADMIN_TOKEN` (the key from A6), `STRIPE_SECRET_KEY` and
   `STRIPE_WEBHOOK_SECRET` (live values), `TURNSTILE_SECRET`.
3. **(you) Build variables** (Worker, Settings, Build): **remove** `PUBLIC_NOINDEX`; add `PUBLIC_TURNSTILE_SITEKEY` (A3).
   Do **not** add `PUBLIC_CF_ANALYTICS_TOKEN` (see A2). Trigger a build.
4. **(Claude) Launch commit** (prepared as the branch `launch`, based on the current work): the GitHub deploy workflow stops forcing `noindex`
   and deploys from `main`; the FIDE workflow's push trigger moves to `main`; README text. (The chess-results link is already set in `src/data/site.ts`.)
5. **(you) Test registrations out:** D1 console, `DELETE FROM registrations;`.
6. **(you) Attach the domain.** Delete the conflicting DNS records for `nordicchess.fi` and `www` (the GitHub ones), then
   Worker, Settings, Domains & Routes, Add custom domain: `nordicchess.fi` and `www.nordicchess.fi`. **This is the moment the
   teaser disappears.** Add a redirect rule `www.nordicchess.fi/*` to `https://nordicchess.fi/$1`.
7. **(Claude, with your OK to push) Tag and merge.** First `git tag teaser-final origin/main` (a way back to the teaser), then
   fast-forward `main` to the launch branch (main is an ancestor, 100 % clean), and push. The teaser file moves to
   `teaser/index.html`. **(you)** Switch the Worker's production branch to `main` (Settings, Build, Branch control) and turn off
   GitHub Pages (repository Settings, Pages) so nothing old can answer.
8. **(Claude) Check the live domain:** no `noindex` in the source; exactly one `beacon.min.js` in the source (added by Cloudflare); `sitemap-index.xml`; hreflang;
   security headers; `/api/health`; the language redirect; llms.txt; the registration form and FIDE lookup; a Russian or
   Belarusian ID refused; admin behind Access.
9. **(you + Claude) One real payment** (the smallest amount), then refund it. Check: Stripe receipt email arrives; the
   registration shows in `/admin/`; the webhook shows 200 in Stripe's event deliveries; the order of payment methods in
   the live Checkout (Klarna last; the code cannot set the order, only the Stripe dashboard can); `DELETE FROM registrations;`
   again afterwards, and refund.
10. **(you) Google Search Console:** add the domain (a DNS TXT record in Cloudflare), submit `sitemap-index.xml`.
11. **(Claude) Afterwards:** the launch branch already points `scripts/update-guests.mjs` and the FIDE workflow at
    `https://nordicchess.fi`. Update the monthly scheduled task too: its site address and the branch it pushes the guest ratings
    to (`main` instead of `claude/stoic-franklin-e6jw9t`), then tick off the checklist.

### Way back

If something is badly wrong after step 6: remove the custom domains, re-create the four A records and the `www` CNAME from the
table (DNS only), and the teaser answers again from GitHub Pages (turn Pages back on and restore `index.html` from the tag
`teaser-final`). The email records are never touched by any of this.

### Before midnight

The monthly FIDE task runs at about 00:33 Helsinki time on 1 December and pushes the guest ratings by itself, but only if the
branch has **no other unpushed commit**. Push all pending work first, or it will ask instead.
