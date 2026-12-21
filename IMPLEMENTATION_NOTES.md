# Frexpress² frontend rebuild — implementation notes

This archive is an integrated rebuild of the supplied V1 frontend, preserving the Supabase + FastAPI split and the core privacy boundary from the master specification: posts are persistent, stories are TTL-backed, chat bodies are relayed in memory and cached locally, and Spaces state/audio relay is ephemeral.

## Included in this build

- Four appearance modes: Light, Dark, Sepia, and Follow device. The selected preference is stored locally and the system option tracks `prefers-color-scheme` changes.
- Feed author resolution from `public_profiles`; feed view history records repeat visits after the post re-enters the viewport; like state/count is initialized from `post_engagement` and toggles on/off.
- Post detail route, comments, comment likes, quote creation, follow action, edit action, soft delete and a Recently deleted profile tab with restore.
- Profile edit fields and activity visibility controls; public profile route; Follow and Message request actions; private Views tab renders the last-viewed post and timestamps from `/profile/me/views`.
- Chat deep-link restoration after refresh; local favorites/archive/lock organization; group creation without `prompt()`; optional group names; group member/announcement panel; JSON export/import of local encrypted history.
- Chat messages are AES-GCM encrypted in the browser before relay. The key remains local and must be shared out-of-band with participants. Message ciphertext is cached locally; plaintext is not written to the local chat archive. View-once messages are excluded from the cache. Anonymous mode remains group-only, text-only, sender identity is omitted by the relay, the UI renders only the distinct anonymous text bubble, and client typing events are suppressed in anonymous mode.
- Message reactions are optimistic locally and forwarded through the ephemeral relay. Reactions are cached locally with the chat.
- Story audience configuration (public/private, friends/specific IDs/exclusions), user-selected TTL with a 30-minute floor, likes/comments toggles, story list/view, view recording, comments, likes and author analytics.
- Discover searches separate data sources for people, posts, channels, communities and topics.
- Community creation and nested group/subgroup creation.
- Spaces room entry, participant display, shared timer display, role-aware PTT floor signaling, speaker requests and host grants.
- Stable device registration and a settings view to revoke other registered devices.

## Backend and migration changes in this bundle

- Preserves the ephemeral relay reaction event and its validation/acknowledgement behavior.
- Adds `chats.name` for optional group display names and an admin-only rename endpoint (`PATCH /v1/chats/{chat_id}/name`).
- Does not add any chat-message or chat-reaction persistence table.

## Configuration

1. Copy `.env.example` to `.env`.
2. Set `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, and `VITE_BACKEND_URL`.
3. Apply the migrations in numeric order, including `0012_chat_display_names.sql`.
4. Install packages with `npm install`, then run `npm run dev` or `npm run build`.

## Important integration limits — not represented as finished

- A full production media pipeline for post/story/chat image and video uploads is not completed in this build. It needs audience-aware private object access and signed-media delivery; using a public bucket would leak media from private posts/stories.
- Spaces PTT floor control and signaling are wired, but encrypted audio-unit capture, codec handling, playback mixing, per-person volume, captions/transcripts and structured playback are not completed.
- Chat encryption currently uses a manual out-of-band key-sharing step. Automatic authenticated key agreement, key rotation, multi-device key sync and cryptographic view-once enforcement are not implemented. View-once remains a client-side contract as specified.
- Chat voice-note capture is now available from the custom microphone button; recordings are encrypted through the existing per-chat attachment payload and rendered with the audio player. Voice-note waveform previews, trim/cancel controls, and broader message actions remain unfinished.
- Camera currently remains a capture/destination placeholder; media publishing is blocked on the private media pipeline above.
- Community hierarchy creation is wired, but full role/position-tag moderation, subgroup-specific announcements and community-origin post tagging are not complete.
- Recovery methods, app PIN/biometric lock, per-contact presence overrides, Free connectivity/SOS relay consent and sub-profile/verification flows remain integration work because the supplied backend does not expose all required contracts.

## Verification performed

- Backend test suite: 14 passed.
- TypeScript compiler parser pass: no syntax diagnostics. A full typecheck/build could not run because the environment could not install the React, Vite, Supabase and Lucide dependencies (network install timed out). Re-run `npm install && npm run build` in a connected development environment before deployment.
- Live Supabase RLS, storage, OTP, multi-device relay and browser/device behavior require your project credentials and real devices; they were not claimed as tested here.


## Follow-up integration in this archive
- Replaced manually shared chat AES keys with per-chat, per-user P-256 ECDH public-key exchange and weekly HKDF/AES-GCM message keys. Private keys are stored as non-extractable CryptoKeys in IndexedDB.
- Group messages are encrypted per recipient. Anonymous group text uses an ephemeral one-message ECDH key; relay output contains no sender ID and anonymous typing remains suppressed.
- Chat attachments (any browser-accepted file type) are encrypted as message payloads and sent over the ephemeral chat relay only. This is not a post/story media infrastructure or cloud upload path.
- Added the missing `public/`, populated `src/pages/` and `src/components/`, the animated Frexpress² wordmark, icon-only bottom navigation, custom Spaces/Discover/Community glyphs, and pull-to-refresh overlay with cancel control.
- Added migration `0013_chat_weekly_key_bundles.sql`. Apply it before testing the new automatic key exchange.
- Verification: backend tests pass (14). Frontend TypeScript/JSX transpile syntax check passes. Full `npm run build` remains unverified because dependency installation timed out in this environment.


## Navigation and voice-note update
- Replaced the generic Home, Chats and Camera navigation symbols with custom rounded SVG glyphs matching the agreed icon family. The Spaces, Discover and Communities glyphs remain custom SVGs.
- Navigation stays icon-only. Pressing and holding a nav icon for 450 ms reveals a floating name pill for 2 seconds; a long press does not trigger navigation.
- Added the custom striped-pill microphone glyph to the Chat composer and Spaces push-to-talk control. Chat microphone tap starts/stops a voice-note recording; the resulting audio file is encrypted using the chat's normal per-recipient attachment encryption. Spaces still uses press-and-hold floor signaling, not chat voice-note recording.
- Spaces push-to-talk now also stops on pointer cancellation and supports keyboard press/release. Actual encrypted live audio capture and playback remain incomplete.
