# src/ai

Everything that calls the Claude API: questionnaire answers and scraped content mapped into a spec, section regeneration, and the prompts, retry and repair logic around them.

**Principle:** the spec is the single source of truth. AI only fills the spec, and its output is validated with the `spec` Zod schema before anything is saved.

**Belongs here:** the server-side client, prompts, output parsing, rate limits and token-usage logging.

**Must not:** import from `sections`, `renderer`, `editor`, `crm` or `export` (enforced by lint), run in the browser, or be called by tests. Tests use recorded fixtures or mocks (see `docs/testing.md`).
