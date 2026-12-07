# ClipDrop — Single-PIN Online Clipboard & File Vault

A personal, single-PIN temporary clipboard and file-transfer web app for moving code, text, and files between laptops (e.g. work laptop ↔ personal laptop), hosted on **GitHub Pages** and backed by **Supabase Postgres + Private Storage + Edge Functions**.

## How it works

1. Open the website on your first laptop and set your personal **Vault PIN** (first visit only).
2. Paste code/text or **drag & drop any file(s)** (up to 50 MB each) with your preferred expiry (`1h`, `24h`, `7d`, `30d`, or `Keep`).
3. Open the same website on your second laptop and enter your **single PIN** to view, copy, or download everything in your vault.

## Security & Architecture

- **Single-PIN bcrypt verification**: PIN hash is stored in an unexposed `private.vault_config` table with automatic brute-force lockout (5 wrong attempts → 15-minute cooldown).
- **Stateless HMAC-SHA256 sessions**: Verified inside the `vault` Supabase Edge Function (`supabase/functions/vault/index.ts`). Changing your PIN increments `pin_version` and immediately invalidates all other browser sessions.
- **Private Storage bucket**: Dropped files live in the private `clipdrop-files` bucket (`public = false`, 50 MB limit) and are uploaded/downloaded exclusively via short-lived signed URLs issued by the Edge Function.
- **Locked-down Postgres RPCs**: All `vault_*` database functions are restricted exclusively to `service_role` (`anon` and `authenticated` cannot invoke them directly).

## Resetting a Forgotten PIN

If you ever forget your PIN, run this in the Supabase SQL Editor for your project:

```sql
delete from private.vault_config where id = 1;
```

Reloading the app will prompt you to set a new PIN.

## Local Development

```bash
npm install
npm run dev
```
