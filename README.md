# ClipDrop — Temporary Online Clipboard & Code Share

A fast, zero-login temporary clipboard for moving code or text between laptops (e.g., work laptop → personal laptop), hosted on **GitHub Pages** and backed by **Supabase Postgres**.

## How it works

1. Open the website on your first laptop.
2. Paste your code or text (or drop a file), choose an expiry (`15m`, `1h`, `24h`, `7d`) and optional **Burn after reading** one-time mode.
3. Click **Save & Get Code** to generate a 6-character code (e.g. `K7M2P9`), direct link (`?c=K7M2P9`), and QR code.
4. Open the website on your second laptop, enter the code or open the link, and copy or download your snippet.

## Security & Architecture

- Clips live in an unexposed `private.clips` table in Supabase (`rls_enabled = true`, zero direct PostgREST access).
- All client access goes through narrow `public` RPC functions (`create_clip`, `get_clip`, `delete_clip`) so clips cannot be enumerated or listed—only retrieved by exact code.
- Only the public Supabase publishable key is used in the frontend.
- Expired clips are purged automatically on write/read.

## Local Development

```bash
npm install
npm run dev
```

Schema migration is tracked in `supabase/migrations/0001_init_clips.sql`.
