# src/hooks

Small React hooks shared by the application UI (the shadcn CLI writes them here, per the `hooks` alias in `components.json`), such as `useIsMobile` for the Sidebar.

**Belongs here:** hooks the UI primitives or screens share.

**Must not:** be imported by site rendering or export code (`spec`, `sections`, `renderer`, `export`, `ai`, `scrape`).
