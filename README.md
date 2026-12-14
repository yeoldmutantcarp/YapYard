# YapYard

A retro-inspired public chat garden with live topic rooms.

## Features

- Six public chat rooms: The Lobby, Gaming, Art & making, Music, Questions, and Off-topic
- Nicknames instead of public accounts
- Live updates through WebSockets and Cloudflare Durable Objects
- Recent message history stored in a separate Cloudflare D1 database
- Online room counts
- Message search, dark theme, and responsive mobile layout
- Report button, private moderator desk, hide-message action, and session blocking
- Server-side message validation and basic per-session rate limits
- No direct messages, file uploads, or public user profiles

## Free-only architecture

- **Website:** GitHub Pages (free for public repositories).
- **Chat API:** Cloudflare Workers Free.
- **Database:** Cloudflare D1 Free.
- **Live connections:** Cloudflare Durable Objects Free usage allowance.

This setup does not use PixelPort, CanvasCraft, or any other existing Supabase project. It does not require an AI API, subscription, paid hosting, or payment card upgrade. Cloudflare free quotas are finite; when a quota is reached, the service can stop accepting requests until the reset. Do not upgrade to a paid plan to fix a quota warning.

Current published Cloudflare free-tier limits include 100,000 Worker requests/day, 5 million D1 rows read/day, 100,000 D1 rows written/day, and 5 GB of D1 storage across the account. Free requests and database quotas can be changed by the provider; check the linked official pricing pages before launch:
- https://developers.cloudflare.com/workers/platform/pricing/
- https://developers.cloudflare.com/workers/platform/limits/
- https://developers.cloudflare.com/d1/platform/pricing/

## 1. Publish the website on GitHub Pages

Open **Settings → Pages** in this repository and set **Source** to **GitHub Actions**. The workflow in \`.github/workflows/deploy.yml\` publishes the website after a push to \`main\`.

## 2. Create a separate free Cloudflare backend

1. Sign in to Cloudflare or create a free account at https://dash.cloudflare.com/sign-up.
2. Stay on the Free plan. Do not add a paid plan or payment method.
3. Open **Workers & Pages → D1 SQL Database** and create a new database named \`yapyard-db\`.
4. Copy its database ID. In this repository, edit \`cloudflare/worker/wrangler.toml\` and replace \`PASTE_YOUR_NEW_D1_DATABASE_ID_HERE\` with that database ID.
5. In Cloudflare, open **My Profile → API Tokens → Create Token**. Create a custom token with only the account permissions needed for Workers Scripts (Edit) and D1 (Edit), scoped to your own Cloudflare account. Do not share the token in chat.
6. In GitHub, open **Settings → Secrets and variables → Actions** for this repository. Add secrets named \`CLOUDFLARE_API_TOKEN\` and \`CLOUDFLARE_ACCOUNT_ID\`. Paste the token and your Cloudflare account ID into those GitHub secret fields. Never put them in a source file.
7. Push the updated \`wrangler.toml\` to \`main\`, or run **Actions → Deploy YapYard chat backend → Run workflow**. The workflow applies the D1 migration and deploys the Worker.
8. In the Cloudflare Worker settings, add a Secret named \`ADMIN_SECRET\`. Use a long, unique password. Keep it private.
9. Copy the Worker URL (it looks like \`https://yapyard-api.your-account.workers.dev\`). Edit \`api-config.js\` and set \`API_BASE_URL\` to that URL, then commit the change.

The first successful deployment creates the Durable Object namespace and applies the database migration. The worker uses a single database created specifically for YapYard.

## 3. Test

Open \`https://yeoldmutantcarp.github.io/YapYard/\`. The health endpoint should return JSON at \`https://YOUR-WORKER-URL/api/health\`. Open the site in two browser tabs with different nicknames. Send a message in one tab and confirm that it appears in the other tab in the same room. Try a second room and the report button.

The moderator page is at \`https://yeoldmutantcarp.github.io/YapYard/admin.html\`. Enter the Cloudflare \`ADMIN_SECRET\` to read reports. The password is held in page memory only and is not saved to local storage.

## Privacy and safety

This is public chat. Anyone who can access the website may read messages. Never post a real name, address, school, contact details, passwords, or private information. Messages are plain text and are displayed as text, not HTML. Links, email addresses, and phone-number-like strings are rejected by the server. Public chat is not private messaging; do not arrange to meet strangers or move conversations off-site. Leave conversations that feel uncomfortable and tell a trusted adult if someone asks for personal information or behaves inappropriately.

Messages are stored for up to 30 days and reports for up to 90 days before the daily cleanup task removes old records. The app stores random browser session identifiers for rate limits and reports; it does not request email addresses or real names. Browser identifiers can be reset, so blocking is a basic deterrent, not foolproof identity verification.

The owner must regularly review reports. No automated filter can catch every inappropriate message. Do not launch a public chat without someone responsible for moderation.

## Repository notes

The earlier \`supabase-config.js\` and \`supabase/schema.sql\` starter files are legacy placeholders only. The live app does not load or connect to them. They are left in place; no existing Supabase project was changed.
