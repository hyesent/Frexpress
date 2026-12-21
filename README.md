# Frexpress² frontend

## Structure
- `public/`: app mark, manifest and robots file
- `src/pages/`: page-level shells and loading screen
- `src/components/`: brand animation, navigation glyphs, chat attachment and encryption status components
- `src/lib/`: Supabase client and chat end-to-end encryption

## Setup
1. `cp .env.example .env`
2. Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_BACKEND_URL`.
3. Apply all SQL migrations in `../supabase_migrations/migrations/` in numeric order, including `0013_chat_weekly_key_bundles.sql`.
4. `npm install`
5. `npm run build`
6. `npm run dev`

Chat content is relayed live and is not stored on the server. Chat attachments are encrypted in the browser and relayed in the same ephemeral channel; they are not uploaded to a post/story media bucket. Current attachment transfer limit is 60 MB per file and the FastAPI relay packet limit defaults to 125 MB.

Chat encryption uses P-256 ECDH, HKDF-SHA-256 and AES-256-GCM. Each chat participant publishes only a public key for a seven-day epoch. Private CryptoKeys remain in local IndexedDB. Direct and group messages are encrypted separately for each recipient. Anonymous group text uses a one-message ephemeral ECDH public key and the relay does not forward sender identity or typing events. Losing browser IndexedDB data means the private key for prior epochs cannot be recovered.

The frontend build must be run in an environment with npm registry access. Backend tests are run from `../backend` with `pytest -q`.
