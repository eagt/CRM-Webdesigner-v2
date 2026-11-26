# src/spec

The site spec: Zod schemas, the TypeScript types inferred from them, spec versioning (`schemaVersion`, migrations) and the diff utility.

**Principle:** the spec is the single source of truth. Everything that reads or writes a spec validates it with the schemas here.

**Belongs here:** schemas, inferred types, `migrateSpec`, diffing, and pure helpers over a spec.

**Must not:** import from any other `src/` folder (enforced by lint), use React or Next.js, touch the database, or call the network. It must run unchanged in the browser, on the server and in an export build.
