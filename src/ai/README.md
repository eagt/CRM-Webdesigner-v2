# src/ai

Everything that calls the Claude API: questionnaire answers and scraped content mapped into a spec, section regeneration, and the prompts, retry and repair logic around them.

**Principle:** the spec is the single source of truth. AI only fills the spec, and its output is validated with the `spec` Zod schema before anything is saved.

**Belongs here:** the server-side client, prompts, output parsing, rate limits and token-usage logging.

**Must not:** import from `sections`, `renderer`, `editor`, `crm` or `export` (enforced by lint), run in the browser, or be called by tests. Tests use recorded fixtures or mocks (see `docs/testing.md`).

**Input from the questionnaire (P3.1):** read `questionnaireAnswersSchema`, `QuestionnaireAnswers` and `resolveFontChoice` from `@/spec`. Validate the answers with the schema before building a prompt, and never send anything else from the person's account. See `src/spec/README.md`, "Questionnaire answers".

## Questionnaire to content (P3.3)

Answers in, a valid spec out, with the Claude API behind a narrow interface. Server-side only; nothing here runs without a key.

- `client.ts`: `ClaudeClient` (the interface the rest depends on, and the test mock implements), `createClaudeClient` (plain `fetch` to `https://api.anthropic.com/v1/messages`, no SDK and no new dependency; refuses to be created in a browser), `claudeClientFromEnv` (returns `null` without a key, so callers can say "AI is not set up"), `ClaudeApiError` (`status`, `kind`, `retryable`, `retryAfterMs`; never holds the key). **Env:** `ANTHROPIC_API_KEY` (required to call anything), `ANTHROPIC_MODEL` (optional; default `claude-haiku-5-5`, the cheapest, because every call is billed).
- `content.ts`: what the AI writes and the rules for it. **The AI writes text only**, for fixed slots (`hero`, `about`, `services`, `contact`, plus `seo.description`). `planContent(answers)` decides which slots exist on which page (about, services and contact go on home when their page was not asked for; contact is left out when the answers have no email, phone or location), so the model cannot invent a page, a link or a phone number. `generatedContentSchema(plan, answers)` is the Zod schema of the answer: plain text only (no HTML tags), length limits (`TEXT_LIMITS`), exactly as many service items as given.
- `prompt.ts`: the system prompt, the user prompt, and the tool (`write_site_content`, its input schema is the Zod schema as JSON Schema, so the two cannot differ; `tool_choice` forces it). **Privacy:** only name, description, tagline, location, language, services, audience and tone are sent; never the email, phone, logo link, colour or font. The questionnaire sits inside a fenced block that is declared to be data, not instructions.
- `generate.ts`: `generateContent({ client, answers, ... })` makes one forced tool call, validates the input with the schema, and sends an invalid answer back as a `tool_result` error listing the issues (up to `maxRepairs`, default 2). Transient API failures (`retryable`) are retried with a doubling backoff or the `retry-after` time (up to `maxRetries`, default 2). Errors are `AiGenerationError` with `code` (`api_error`, `no_output`, `truncated`, `invalid_output`), `issues` and `usage`. **Token usage of every answered call is summed** (`{ inputTokens, outputTokens, calls }`) on the result and on the error, for the cost log (P3.7). `generateSpecFromAnswers` is the whole step: `starterSpec` + `generateContent` + `applyContent`.
- `apply.ts`: `applyContent(starter, answers, { content, plan })` puts the text into the starter spec. Section ids, types, variants (the first of each until a template, P3.5, chooses), the hero button target, contact details (from the answers), and the copyright line come from code. A footer is added to every page. The result is parsed with `siteSpecSchema`.
- **Not here:** saving (P3.6 calls `saveSite`), the rate and cost limits and the usage log (P3.7), the brand style to tokens (P3.4), images (the AI never writes media; sections have none yet).
- **A real call needs the owner's key** and is billed per token by Anthropic. No free tier is confirmed, so nothing in the repo or in the tests calls the API. Tests use `createMockClaude` and the synthetic fixtures in `tests/fixtures/claude/`.
