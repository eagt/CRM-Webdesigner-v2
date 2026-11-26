# src/renderer

Turns a spec into pages: spec → pages → sections. Used by the live preview, the published site and the static export.

**Principle:** an exported site must run without our servers. The renderer must render statically, with no runtime calls to our servers.

**Belongs here:** page and layout composition, the section registry that maps `type` and `variant` to a component, navigation, and token-to-CSS output.

**Must not:** import from `crm`, `ai`, `editor` or `export` (enforced by lint), read the database, or call our APIs. Data comes in as a validated spec.
