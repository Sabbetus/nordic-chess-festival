# Launch checklist

Tick these off before nordicchess.fi goes live. Details for the registration items are in `registration-setup.md`.

**The order of the launch itself, with the DNS records to carry over and the way back, is in `launch-day.md`.** Verified on the test site on 30 Nov 2026: security policy clean on all pages, FIDE lookup in a browser, the Russia/Belarus block, the admin API and the language redirect (see the top of that file).

## Site

- [x] **Remove `noindex`.** The test site hides itself from search engines through `PUBLIC_NOINDEX=true`. Remove it (or set it to `false`) in both places:
  - Cloudflare build variables (Worker settings, Build)
  - `.github/workflows/deploy.yml` (the `PUBLIC_NOINDEX: 'true'` line)
  Then check a live page: its source must not contain `<meta name="robots" content="noindex">`, and PageSpeed's "Page is blocked from indexing" warning is gone.
- [x] **Move the DNS of nordicchess.fi to Cloudflare** (today it is at Euronic, pointing to GitHub Pages, with Google Workspace email: the MX, SPF, DKIM and DMARC records must be copied first, see `launch-day.md`). Takes hours to propagate, so do it the day before.
- [x] Merge to `main`, switch Cloudflare's production branch back to `main`, and point nordicchess.fi at Cloudflare (see `README.md` and `launch-day.md`). Tag the current `main` as `teaser-final` first. Done 1 Dec 2026: `main` was fast-forwarded to the launch branch, the Worker's production branch is `main`, GitHub Pages is off. The tag `teaser-final` could not be created from the Claude session (tag pushes are refused there); the teaser is at commit `17114c9a41eca25cb0d985544f2080a54bca996f` in the history of `main` (`git checkout 17114c9 -- index.html`), and a tag can be added in GitHub (Releases).
- [x] Replace or remove all `placeholder: true` content (news, guests, side events): the sample news item is removed, guests and side events have none. News shows its empty state until the first real item.
- [x] **Regulations: 1:1 check against the final documents** (done 30 Nov 2026). The Main Event page now mirrors the final Finnish and English documents verbatim; the `preliminary` flag, notice and i18n strings are removed. The one deliberate difference: online confirmation is **00:00–14:00** on the site (the documents say 00:00–12:00; the organiser decided the site is right, so the documents should be corrected). Oddities left as in the documents: EN "The Chief Arbiter must be noted on the use of bye", "Players who have not confirmed their participation, will not be paired"; FI schedule label "Palkintojen jako"; the document header (title, dates, venue) is not shown on the page; the documents say "arvonimikiinnityksiä" where the rest of the site says "normeja".
- [ ] Travel & stay: final content, hotel details and bus times.
- [ ] December: add the online booking code of Hotel H28 and Hotelli Kuohu to the Travel & stay page (it currently says the code is coming in December and that booking is by email or phone) and remove the "coming in December" notice. Also revisit the bus pick-up wording once the stops are known.
- [ ] Intro text and the guest list (replacement for the removed content creator, "more guests" slot).
- [x] **Cloudflare Web Analytics.** The site `nordicchess.fi` is added in Cloudflare (1 Dec 2026). Cloudflare only offered automatic setup (the site is deployed from Cloudflare), so it adds the beacon itself once the domain is served by the Worker; do **not** set `PUBLIC_CF_ANALYTICS_TOKEN` (every visit would be counted twice). After launch check a live page: its source contains `beacon.min.js` exactly once, and the dashboard shows visits after a few minutes. Test sites collect nothing. The privacy policy already describes it.
- [x] Check `sitemap-index.xml` and the hreflang links on the live domain, and submit the sitemap in Google Search Console. Checked on the live domain 1 Dec 2026 (sitemap, hreflang, canonical, robots, no noindex); still open: add the domain in Google Search Console and submit the sitemap. Google accepted the sitemap (submitted as `sitemap-index.xml`, after a first "couldn't fetch"). The pages were also sent once to Bing through IndexNow on 1 Dec 2026 (key file `public/02f91b233bd7fee22093b1f300faecc5.txt`, 202 Accepted).
- [x] Language redirect (`worker/lang.ts`): with a Finnish browser and no `lang` cookie, an English page (e.g. `/travel/`) must redirect to `/fi/travel/`; with an English browser, or after choosing EN in the language switch, it must not. Check that Google can still fetch English pages (no redirect without a Finnish `Accept-Language`).

## Registration and payments

- [x] Replace the Stripe sandbox keys with live ones: `STRIPE_SECRET_KEY` (restricted key, Checkout Sessions: Write only) and a new webhook endpoint for the final domain with its `STRIPE_WEBHOOK_SECRET`.
- [ ] Turn on Stripe's receipt emails for live payments (Settings, Customer emails, successful payments). Sandbox payments never send emails, so this can only be checked with a real payment.
- [x] Enable the payment methods in live mode (cards, Apple Pay, Google Pay, MobilePay, Klarna).
- [ ] Check the order of the payment methods in the live Stripe Checkout (the sandbox list is different, so this can only be judged in live mode). Klarna is the most expensive method (about 2.99 % + €0.40, against about 1.5 % + €0.25–0.36 for cards and MobilePay, see Stripe's Finland pricing), so keep it as the last option. The code does not set the methods or their order: they come from the Stripe dashboard (Settings, Payment methods). If the dashboard cannot make Klarna last, the order has to be set in the Checkout Session code instead.
- [x] Delete the test registrations: `DELETE FROM registrations;` in the D1 console (and again after the real test payment).
- [x] Put `/admin/*` and `/api/admin/*` behind Cloudflare Access (named organiser emails only).
- [x] Turn on the Turnstile bot check (`TURNSTILE_SECRET` secret and `PUBLIC_TURNSTILE_SITEKEY` build variable) and add the rate-limit rule for `/api/fide/*`.
- [x] Set `ADMIN_TOKEN` to a fresh long random value and keep it in the organisers' password manager. Decided on 1 Dec 2026 to keep the existing key (random, 32+ characters, only in the password manager) behind Cloudflare Access; sent to the head arbiter over WhatsApp with disappearing messages. Rotate it after the tournament and remove his email from the Access list. The head arbiter has logged in successfully (email code plus key).
- [ ] FIDE list in R2 (list 2026-11 uploaded by hand, `/api/health` shows `registration: true`; still open: GitHub secrets, `SITE_URL`, merge to `main`)
  Setup details (docs/registration-setup.md, "FIDE list"): bucket `ncf-fide`, GitHub secrets `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, variable `SITE_URL`, and `fide-refresh.yml` merged to `main` (the monthly schedule only runs from there). Check that `/api/health` shows `registration: true` and the current `fideMonth`.
- [x] Privacy policy: final version written (includes Cloudflare Web Analytics, the hosting provider and the bot check); `draft: false`. Still worth a last read by the organisers: the retention periods (12 months, 6 years for accounting) and the note about minors.
- [ ] Accountant: confirm the non-VAT assumption and the refund and receipt handling.
- [ ] Russia and Belarus block (decision of the Finnish Chess Federation): confirm the wording with the Federation. Players with the neutral FIDE federation code (`FID`) are allowed to play (decided). Verified on the test site (a Russian ID is refused before anything is stored); repeat on the live site.
- [x] Full test round on the live site with a real small payment, then refund it.
- [x] Check that the Stripe webhook shows 200 responses in the event deliveries.

## After launch

- [x] chess-results: add the link (`chessResultsUrl` in `src/data/site.ts`).
- [ ] Watch the `/admin/` FIDE-list banner each month (it turns red after 40 days).
  `fideMonth` on the live site should be the current month; the monthly job keeps it so, and keeps trying after the 3rd without failing; FIDE usually blocks GitHub's runners, so a scheduled task in the Claude session checks `/api/health` every hour on the 1st and uploads the list from there if it is old. The list must be live on the 1st.
