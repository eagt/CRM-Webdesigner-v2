# src/sections

Section components (Hero, About, Services, ...) and their variants. Each takes validated section content from the spec and renders it.

**Principle:** design is constrained by tokens. Use design tokens only, never hard-coded colours, fonts or spacing.

**Belongs here:** one folder per section type with its variants, tests (including axe) and screenshot specs.

**Must not:** import from `crm`, `ai`, `editor`, `renderer` or `export` (enforced by lint), fetch data, or depend on our servers. Components are mobile-first, meet WCAG 2.2 AA, and receive everything as props. Forms post to a third-party endpoint from the spec, never to ours.
