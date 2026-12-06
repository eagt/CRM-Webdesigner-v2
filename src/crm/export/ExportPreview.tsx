"use client";

import type { CheckExportOutcome } from "./check";
import { ExportPanel } from "./ExportPanel";
import type {
  ExportLogRow,
  ExportOutcome,
  ExportStatus,
} from "./export-access";
import type { ExportPreviewState } from "./preview-states";

const PROJECT = "11111111-1111-4111-8111-111111111111";
const SITE = "22222222-2222-4222-8222-222222222222";
const SITE_2 = "55555555-5555-4555-8555-555555555555";
const ADMIN = "33333333-3333-4333-8333-333333333333";
const CLIENT = "44444444-4444-4444-8444-444444444444";

const base: ExportLogRow = {
  id: "r",
  kind: "exported",
  actorId: ADMIN,
  actorRole: "admin",
  note: null,
  siteId: SITE,
  version: 3,
  totalBytes: 2_500_000,
  fileCount: 18,
  large: false,
  createdAt: "2026-12-05T10:30:00Z",
};
const step = (
  id: string,
  kind: ExportLogRow["kind"],
  actorRole: ExportLogRow["actorRole"],
  note: string | null,
  createdAt: string,
): ExportLogRow => ({
  ...base,
  id,
  kind,
  actorId: actorRole === "client" ? CLIENT : ADMIN,
  actorRole,
  note,
  siteId: null,
  version: null,
  totalBytes: null,
  fileCount: null,
  large: null,
  createdAt,
});

const exported = { ...base, id: "e1" };
const requested = step(
  "q1",
  "requested",
  "client",
  "We are leaving the plan at the end of the month.",
  "2026-12-06T09:00:00Z",
);

const statusFor = (state: ExportPreviewState): ExportStatus => {
  const empty: ExportStatus = {
    access: "closed",
    request: "none",
    mayExport: false,
    mayRequest: false,
    log: [],
  };
  switch (state) {
    case "admin":
    case "admin-large":
    case "admin-forms":
      return { ...empty, mayExport: true, log: [exported] };
    case "admin-request":
      return {
        ...empty,
        mayExport: true,
        request: "open",
        log: [requested, exported],
      };
    case "admin-open":
      return {
        ...empty,
        mayExport: true,
        access: "open",
        log: [
          step("o1", "access_opened", "admin", null, "2026-12-06T11:00:00Z"),
          step(
            "d1",
            "declined",
            "admin",
            "The plan is still active.",
            "2026-12-06T10:00:00Z",
          ),
          requested,
        ],
      };
    case "client-closed":
      return { ...empty, mayRequest: true };
    case "client-waiting":
      return { ...empty, request: "open", log: [requested] };
    case "client-open":
      return {
        ...empty,
        mayExport: true,
        access: "open",
        log: [{ ...exported, actorId: CLIENT, actorRole: "client" }],
      };
    case "team":
      return empty;
  }
};

const ok = async (): Promise<ExportOutcome> => ({ ok: true, id: "x" });

const checkFor =
  (state: ExportPreviewState) => async (): Promise<CheckExportOutcome> => {
    if (state === "admin-forms") {
      return {
        ok: false,
        code: "forms",
        problems: [
          {
            page: "contact/index.html",
            action: "https://app.example.com/api/forms/contact",
            problem: "posts to our own servers",
          },
          { page: "index.html", action: "", problem: "has no address" },
        ],
      };
    }
    const large = state === "admin-large";
    return {
      ok: true,
      siteName: "Fennel & Flour Bakery",
      version: 3,
      fileCount: 24,
      mediaCount: 14,
      totalBytes: large ? 150 * 1024 * 1024 : 2_500_000,
      large,
    };
  };

/** The export panel with fixed data and fake actions, for `/dev/export/<state>` (screenshots and e2e). */
export function ExportPreview({ state }: { state: ExportPreviewState }) {
  return (
    <ExportPanel
      projectId={PROJECT}
      role={
        state.startsWith("admin")
          ? "admin"
          : state.startsWith("client")
            ? "client"
            : "team"
      }
      sites={[
        { id: SITE, name: "Fennel & Flour Bakery" },
        { id: SITE_2, name: "Fennel & Flour Market Stall" },
      ]}
      status={statusFor(state)}
      failed={null}
      actions={{
        check: checkFor(state),
        open: ok,
        close: ok,
        request: ok,
        decline: ok,
        fulfil: ok,
      }}
    />
  );
}
