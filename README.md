# YapYard

A retro-inspired, public live chat with topic-based rooms.

## What is included

- The Lobby, Gaming, Art & making, Music, Questions, and Off-topic rooms
- Custom nicknames (no real names needed)
- Live message updates and room presence
- Public message reporting
- Message search, dark theme, responsive layout
- Text-only messages with client-side privacy reminders
- GitHub Pages deployment workflow

## Free hosting

The static site is designed for GitHub Pages. In the repository's **Settings → Pages**, set **Source** to **GitHub Actions**. The workflow at `.github/workflows/deploy.yml` deploys the site after pushes to `main`.

## Live chat backend

YapYard uses a separate Supabase project and the Supabase JavaScript client. Add the project's URL and publishable/anon key to `supabase-config.js`. The file is public by design; only a publishable key may be used in a browser. Never put a service-role or secret key in this repository.

Run the SQL schema provided for YapYard in the Supabase SQL editor to create the chat and report tables, enable row-level security, and add the message table to Realtime.

## Privacy and safety

This is a public chat: anyone may read messages. Never post real names, addresses, school names, contact details, passwords, or other private information. Links and contact details are blocked by the browser UI and database checks. Messages are plain text, rendered as text (not HTML). Reports are stored privately for moderators. There are no direct messages or file uploads.

## Important

GitHub Pages and the Supabase Free plan have free-tier limits. Free-tier services may pause inactive backends, and public projects can be abused if they are not moderated. Check the Supabase usage dashboard and review reports regularly.
