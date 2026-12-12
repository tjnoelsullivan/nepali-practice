# Saathi: Nepali practice

A mobile-first PWA for practicing conversational Nepali (romanized), focused on talking with family.
Built in stages; see the plan doc in the project.

## Develop

```
npm install
npm run dev      # local dev server
npm run build    # production build into dist/
npm run preview  # serve the build (service worker active)
npm test         # unit tests
```

## Content

The built-in deck lives in `content/` (sentences, word lexicon, grammar list) and is compiled with
`node scripts/build-deck.mjs` into `src/content/deck.json`. Tutor sentences are marked verified;
new sentences are unverified until the tutor checks them. Adding content never resets learning history.
`content/devanagari.tsv` gives the Devanagari for each lexicon form. It is used only for the Azure voice
and for matching speech, never shown in the app; the build fails if a form is missing.

## Deploy

Hosted on Vercel (framework preset: Vite). Every push to `main` deploys.
Secrets (set in Vercel → project Settings → Environments → Production and Preview, never committed):

- `ANTHROPIC_API_KEY`: second-opinion grading (`/api/grade`), later sentence generation and slide import
- `AZURE_SPEECH_KEY`, `AZURE_SPEECH_REGION`: Nepali voice (`/api/tts`) and speech recognition tokens (`/api/speech-token`)
- `APP_ACCESS_CODE` (optional): when set, the app must send this code (entered once in Library → Settings)

Daily progress email (Library → Daily email). Progress lives on the phone, so while the email is on the app
syncs its daily totals to `/api/progress`; Vercel Cron calls `/api/report` at 12:00 and 02:00 UTC and it
sends at the chosen time (morning recap of yesterday, or evening about today), once per day.

- `KV_REST_API_URL`, `KV_REST_API_TOKEN`: added automatically by Vercel → Storage → Upstash Redis (free)
- Sending, one of:
  - `GMAIL_USER`, `GMAIL_APP_PASSWORD`: a Gmail address and an app password (Google account → Security → App passwords)
  - `RESEND_API_KEY`, `REPORT_FROM`: Resend, with a domain verified there (`Saathi <saathi@yourdomain.com>`)
- `CRON_SECRET` (optional): random letters and numbers; Vercel sends it with each cron call
- `APP_ACCESS_CODE` must be set before a recipient can be saved

## Stages

- [x] 0. App shell: install to home screen, offline, visual style, navigation
- [x] 1. Text drill, hints, FSRS scheduling
- [x] 2. Azure voice in and out
- [x] 3. Streaks and active-time tracking
- [x] 4. Tutor slide import
- [x] 5. Recorded sentences in Chunu's voice
- [ ] 6. Backup and polish
