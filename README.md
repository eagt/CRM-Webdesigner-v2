# Webdesigner CRM

A modular website builder CRM that generates a tailored marketing site from an existing URL or a short questionnaire. The team refines each site, clients review it, and clients can export everything when they leave. See `docs/project-brief.md` and `CLAUDE.md`.

## Email

Email is off until `EMAIL_PROVIDER` is set. Variables: `EMAIL_PROVIDER`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `APP_URL` (see `.env.example`). The sender name and address come from the organisation's settings, not from an environment variable. Setup on Vercel and the admin "Send test email" check: `docs/deployment.md`.

## Licence

Copyright (c) 2026 the owner of this repository. **All rights reserved.** There is no licence: the source is visible, but you may not copy, modify, redistribute or use it, in whole or in part, without written permission.
