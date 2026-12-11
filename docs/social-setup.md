# Daily social media posts: setup

Every day at 10:00 Finnish time the Worker introduces the next guest on Facebook, Instagram, Threads, X and LinkedIn: one picture (`public/social/guests/<slug>.jpg`) and a text. It goes through the guests once and then pauses until an organiser restarts it. There is no page for it: the controls are the Worker's admin API (`GET /api/social`, `POST /api/social/setup`, `/run` and `/settings`, with its own Bearer key, the secret `SOCIAL_TOKEN` (at least 32 random characters; separate from the registration key `ADMIN_TOKEN`, which cannot post and which this key cannot use)), which the Claude session calls on request.

Nothing secret is in the repository. Keys live only in the Cloudflare dashboard (Worker → Settings → Variables and Secrets, type **Secret**).

## 0. Once: the database tables

Cloudflare dashboard → Storage & databases → D1 → `ncf-registrations` → Console → paste the contents of `migrations/0002_social.sql` and run it.

## 1. Facebook and Instagram

Needs: the Meta developer app with the Pages and Instagram use cases (permissions `pages_show_list`, `pages_manage_posts`, `pages_read_engagement`, `instagram_basic`, `instagram_content_publish` added under Use cases → Customize → Permissions and features), the Instagram account switched to a professional account and linked to the Facebook page.

1. App dashboard → **App settings → Basic**: copy the **App ID** and **App secret** (Show).
2. [Graph API Explorer](https://developers.facebook.com/tools/explorer/): pick the app, **Get User Access Token**, tick the five permissions, approve, and select the festival page and its Instagram account when asked. Copy the token it shows.
3. In Cloudflare add these secrets: `META_APP_ID`, `META_APP_SECRET`, `FB_USER_TOKEN` (the token from step 2; it lasts about an hour, so do step 4 soon after).
4. Ask Claude to run the setup (`POST /api/social/setup`). The Worker exchanges the token for a long-lived one, finds the page, the Instagram account and the page token and stores them in the database. The result shows the page and Instagram it found and when the page token expires ("never" is expected).
5. Delete the secret `FB_USER_TOKEN` in Cloudflare (it is not needed again).

If several pages are found, add a plain variable `FB_PAGE_ID` with the right page's id and repeat from step 2.

## 2. Threads

1. App dashboard → Use cases → **Access the Threads API** → Settings: copy the **Threads app secret** (it is separate from the main app secret). Your Threads account must be a **Threads tester** (and have accepted the invite).
2. Same page → **User Token Generator** → Generate access token for your account (permissions `threads_basic`, `threads_content_publish`).
3. In Cloudflare add secrets `THREADS_APP_SECRET` and `THREADS_TOKEN`.
4. Run the setup again (it does Facebook and Threads in one go, whatever secrets are present). The Threads token lasts 60 days; the job renews it by itself when fewer than 20 days are left.
5. Delete the secret `THREADS_TOKEN`.

## 3. X

Posting costs about $0.015 per post, $0.20 if the text has a link. The X text therefore has no link: it ends "Link in bio", and the profile and the pinned post carry the link. Credits are bought in advance. X apps created on or after 1 Dec 2026 cannot use OAuth 1.0a, so the Worker uses OAuth 2.0 (the festival's X account approves the app once; the Worker then renews its own access).

1. [developer.x.com](https://developer.x.com/) → sign in with the festival's X account → create a project and app (pay-per-use plan, add credits; under API access select the plan(s)).
2. App → **Settings → User authentication settings**: App permissions **Read and write**; Type of app **Web app, automated app or bot (Confidential client)**; Callback URL and website `https://nordicchess.fi`.
3. App → **Keys and tokens**: copy the **OAuth 2.0 Client ID and Client Secret** (the secret is shown once). The Consumer Key and Bearer Token are not used.
4. In Cloudflare add secrets `X_CLIENT_ID` and `X_CLIENT_SECRET`.
5. Ask Claude to start the approval (`POST /api/social/x/authorize`). Open the link it returns **while logged in as the festival's X account** and click Authorize. X sends the browser to `https://nordicchess.fi/?state=ncf&code=...`: copy the value after `code=` and give it to Claude within 15 minutes (`POST /api/social/x/connect` with `{"code": "..."}`).
6. `GET /api/social` now shows X as configured. The refresh token is stored in the database and renewed on every post. If the account ever revokes the app, repeat step 5.

## 4. LinkedIn (after LinkedIn approves the Community Management API)

Needs a 3-legged OAuth access token for a page admin, with the permission `w_organization_social`. LinkedIn's developer portal can generate one for testing under the app's **Auth** tab (OAuth token generator). Add secrets `LINKEDIN_ACCESS_TOKEN` and `LINKEDIN_ORG_ID` (the number in the page's admin URL). These tokens expire in about 60 days and are not renewed automatically yet: this part still needs building once access has been granted.

## 5. Going live

1. Push; the pictures and `/social/guests.json` go live with the site.
2. Set the mode to **dry** and enable the channels (`POST /api/social/settings`). `GET /api/social` shows the picture and each channel's text for the next post.
3. Run one post (`POST /api/social/run`) in mode **live** with only **one** channel enabled (Facebook first), and check the post. Then add the other channels one at a time.
4. Set the mode to **live** with all channels enabled. From then on it posts every day at 10:00 Finnish time. After the last guest it stops by itself ("cycle complete").
5. To run the cycle again later: set `nextIndex` back to 0 in the settings.

If one channel fails, the others still post and the failure is listed in the `log` of `GET /api/social` with the network's message. A failed channel is not retried that day (a retry could double-post elsewhere); use `/run` after fixing it only if you first move the cycle back one guest.

## Re-making the pictures

`node scripts/make-social-cards.mjs [slug]` (needs Playwright). Commit the changed files in `public/social/guests/`.
