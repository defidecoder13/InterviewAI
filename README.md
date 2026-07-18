# InterviewAI

InterviewAI is a voice-first mock interview coach for students. This MVP provides a polished guest flow for HR and technical verbal interviews, browser transcription with typed fallback, timed sessions, and a coaching report.

## Run locally

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in a current Chromium-based browser for microphone transcription. The app always supports typed responses.

## Current MVP boundary

- The interview plan and scoring are deterministic local logic so the product works without AI or database credentials.
- Audio is handled only by the browser speech API; it is not uploaded or retained.
- The guest report is functional. Add a hosted authentication provider, Prisma client, PostgreSQL, and an LLM provider using `.env.example` to persist accounts, reports, and adaptive model responses.

## Data model

`prisma/schema.prisma` defines the production records for users, résumés, interview sessions, turns, reports, and usage limits. After setting `DATABASE_URL`, install Prisma packages and run a migration before connecting the route handlers to the database.
