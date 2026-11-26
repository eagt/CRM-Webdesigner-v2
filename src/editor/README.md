# src/editor

The editing UI for a site: section list, content forms, token editor, version history and the live preview.

**Principle:** every change to a spec is versioned. The editor changes a spec only by saving a new version through the repository layer, and it validates input with the `spec` schemas.

**Belongs here:** editor components and state, with component and axe tests.

**Must not:** put design values in components (tokens only), let clients delete content, or rely on the UI alone for access control (row-level security decides). The editor is not part of an export, so nothing in `renderer`, `sections` or `export` may import it (enforced by lint).
