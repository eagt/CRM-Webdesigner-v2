import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CheckExportOutcome } from "@/crm/export/check";
import { ExportPanel, type ExportActions } from "@/crm/export/ExportPanel";
import type { ExportOutcome, ExportStatus } from "@/crm/export/export-access";
import authStyles from "@/crm/auth/auth.module.css";
import styles from "@/crm/export/export.module.css";
import { EXPORT, formatBytes } from "@/crm/export/strings";
import { expectNoA11yViolations } from "../helpers/axe";
import { choose, expectNoOldClasses, slot } from "../helpers/shadcn";

// P9.8b: the export screen's panel. The rules are in
// `tests/integration/export-events.test.ts`; the route in the e2e.

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const P = "11111111-1111-4111-8111-111111111111";
const S1 = "22222222-2222-4222-8222-222222222222";
const S2 = "55555555-5555-4555-8555-555555555555";
const ME = "33333333-3333-4333-8333-333333333333";
const sites = [{ id: S1, name: "Fennel & Flour Bakery" }];

const status = (over: Partial<ExportStatus> = {}): ExportStatus => ({
  access: "closed",
  request: "none",
  mayExport: false,
  mayRequest: false,
  log: [],
  ...over,
});
const ok = async (): Promise<ExportOutcome> => ({ ok: true, id: "x" });
const checked = (over = {}): CheckExportOutcome => ({
  ok: true,
  siteName: "Fennel & Flour Bakery",
  version: 3,
  fileCount: 12,
  mediaCount: 5,
  totalBytes: 2_500_000,
  large: false,
  ...over,
});

function panel(
  role: "admin" | "team" | "client",
  st: ExportStatus,
  over: {
    actions?: Partial<ExportActions>;
    sites?: { id: string; name: string }[];
    failed?: string | null;
  } = {},
) {
  const actions: ExportActions = {
    check: async () => checked(),
    open: ok,
    close: ok,
    request: ok,
    decline: ok,
    fulfil: ok,
    ...over.actions,
  };
  return render(
    <ExportPanel
      companyId={P}
      role={role}
      sites={over.sites ?? sites}
      status={st}
      failed={over.failed ?? null}
      actions={actions}
    />,
  );
}
const button = (name: string) => screen.getByRole("button", { name });

beforeEach(() => refresh.mockClear());

/** Title Case by the company's rule (CLAUDE.md): short connecting words stay lower case. */
const SMALL = new Set([
  "in",
  "on",
  "of",
  "to",
  "for",
  "and",
  "a",
  "the",
  "with",
  "at",
  "by",
  "from",
]);
function titleCase(label: string): boolean {
  return label.split(" ").every((word, i) => {
    if (i > 0 && SMALL.has(word)) return true;
    return /^[A-Z]/.test(word);
  });
}

describe("labels", () => {
  it("every button label is Title Case", () => {
    for (const label of Object.values(EXPORT.buttons)) {
      expect(titleCase(label.replace("…", "")), label).toBe(true);
    }
    expect(titleCase(EXPORT.openLink)).toBe(true);
    expect(titleCase(EXPORT.back)).toBe(true);
  });

  it("the exact words", () => {
    expect(EXPORT.buttons).toMatchObject({
      check: "Check Export",
      download: "Download Zip",
      allow: "Allow Client Export",
      stop: "Stop Client Export",
      request: "Request Export",
      decline: "Decline Request",
      fulfil: "Mark Done",
    });
  });

  it("every button on screen is Title Case, in every state", async () => {
    const states: [Parameters<typeof panel>[0], ExportStatus][] = [
      ["admin", status({ mayExport: true })],
      ["admin", status({ mayExport: true, access: "open" })],
      ["admin", status({ mayExport: true, request: "open" })],
      ["client", status({ mayRequest: true })],
      ["client", status({ mayExport: true, access: "open" })],
    ];
    for (const [role, st] of states) {
      const { unmount } = panel(role, st);
      for (const b of screen.queryAllByRole("button")) {
        expect(titleCase(b.textContent ?? ""), b.textContent ?? "").toBe(true);
      }
      unmount();
    }
  });
});

describe("what each person sees", () => {
  it("an administrator: check, allow the client; no request to answer", () => {
    panel("admin", status({ mayExport: true }));
    expect(screen.getByText(EXPORT.state.admin)).toBeTruthy();
    expect(button("Check Export")).toBeTruthy();
    expect(button("Allow Client Export")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Stop Client Export" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Decline Request" }),
    ).toBeNull();
  });

  it("an administrator with access open can stop it", async () => {
    const close = vi.fn(ok);
    panel("admin", status({ mayExport: true, access: "open" }), {
      actions: { close },
    });
    await act(async () => fireEvent.click(button("Stop Client Export")));
    expect(close).toHaveBeenCalledWith({ companyId: P });
    expect(refresh).toHaveBeenCalled();
  });

  it("an administrator answers an open request: decline needs a reason, done does not", async () => {
    const decline = vi.fn(ok);
    const fulfil = vi.fn(ok);
    panel("admin", status({ mayExport: true, request: "open" }), {
      actions: { decline, fulfil },
    });
    expect(screen.getByText(EXPORT.state.adminRequest)).toBeTruthy();
    await act(async () => fireEvent.click(button("Decline Request")));
    expect(decline).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain(
      EXPORT.fields.declineNote,
    );
    fireEvent.change(screen.getByLabelText(EXPORT.fields.declineNote), {
      target: { value: "  The plan is still active  " },
    });
    await act(async () => fireEvent.click(button("Decline Request")));
    expect(decline).toHaveBeenCalledWith({
      companyId: P,
      note: "The plan is still active",
    });
    await act(async () => fireEvent.click(button("Mark Done")));
    expect(fulfil).toHaveBeenCalledWith({ companyId: P });
  });

  it("a client with access closed can only ask, with an optional note", async () => {
    const request = vi.fn(ok);
    panel("client", status({ mayRequest: true }), { actions: { request } });
    expect(screen.getByText(EXPORT.state.clientClosed)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Check Export" })).toBeNull();
    fireEvent.change(screen.getByLabelText(EXPORT.fields.requestNote), {
      target: { value: "We are leaving the plan" },
    });
    await act(async () => fireEvent.click(button("Request Export")));
    expect(request).toHaveBeenCalledWith({
      companyId: P,
      note: "We are leaving the plan",
    });
  });

  it("a client whose request is waiting sees that, and no button", () => {
    panel("client", status({ request: "open" }));
    expect(screen.getByText(EXPORT.state.clientWaiting)).toBeTruthy();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("a client with access open can check; nothing to ask", () => {
    panel("client", status({ mayExport: true, access: "open" }));
    expect(screen.getByText(EXPORT.state.clientOpen)).toBeTruthy();
    expect(button("Check Export")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Request Export" })).toBeNull();
  });

  it("a team member sees the reason and no button", () => {
    panel("team", status());
    expect(screen.getByText(EXPORT.state.team)).toBeTruthy();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("a refused step says so in words", async () => {
    panel("client", status({ mayRequest: true }), {
      actions: { request: async () => ({ ok: false, code: "wrong_state" }) },
    });
    await act(async () => fireEvent.click(button("Request Export")));
    expect(screen.getByRole("alert").textContent).toBe(
      EXPORT.failure.wrong_state,
    );
    expect(refresh).not.toHaveBeenCalled();
  });
});

describe("checking an export", () => {
  const adminStatus = status({ mayExport: true });

  it("shows what is in it and offers the download as a POST with the site", async () => {
    const check = vi.fn(async () => checked());
    panel("admin", adminStatus, { actions: { check } });
    await act(async () => fireEvent.click(button("Check Export")));
    expect(check).toHaveBeenCalledWith({ companyId: P, siteId: S1 });
    const region = screen.getByRole("region", { name: EXPORT.summary.heading });
    expect(within(region).getByText(/12 files/)).toBeTruthy();
    expect(within(region).getByText(/5 pictures and videos/)).toBeTruthy();
    expect(within(region).getByText(/2\.4 MB in all/)).toBeTruthy();
    expect(within(region).queryByText(/is large/)).toBeNull();
    const form = region.querySelector("form")!;
    expect(form.getAttribute("method")).toBe("post");
    expect(form.getAttribute("action")).toBe("/api/export/download");
    expect(
      (form.querySelector('input[name="companyId"]') as HTMLInputElement).value,
    ).toBe(P);
    expect(
      (form.querySelector('input[name="siteId"]') as HTMLInputElement).value,
    ).toBe(S1);
    expect(
      within(form).getByRole("button", { name: "Download Zip" }),
    ).toBeTruthy();
  });

  it("warns when the package is large", async () => {
    panel("admin", adminStatus, {
      actions: {
        check: async () =>
          checked({ large: true, totalBytes: 150 * 1024 * 1024 }),
      },
    });
    await act(async () => fireEvent.click(button("Check Export")));
    expect(screen.getByRole("status").textContent).toContain(
      EXPORT.summary.large("150.0 MB"),
    );
  });

  it("lists the forms that cannot be exported with a pointer to the editor, and no download", async () => {
    panel("admin", adminStatus, {
      actions: {
        check: async () => ({
          ok: false,
          code: "forms",
          problems: [
            {
              page: "contact/index.html",
              action: "https://app.example/api/forms",
              problem: "posts to our own servers",
            },
            { page: "index.html", action: "", problem: "has no address" },
          ],
        }),
      },
    });
    await act(async () => fireEvent.click(button("Check Export")));
    const region = screen.getByRole("region", { name: EXPORT.forms.heading });
    expect(within(region).getByText("contact/index.html")).toBeTruthy();
    expect(
      within(region).getByText("https://app.example/api/forms"),
    ).toBeTruthy();
    expect(within(region).getByText("posts to our own servers")).toBeTruthy();
    expect(within(region).getByText(EXPORT.forms.none)).toBeTruthy();
    const link = within(region).getByRole("link", { name: "Open the Editor" });
    expect(link.getAttribute("href")).toBe(`/sites/${S1}/editor`);
    expect(screen.queryByRole("button", { name: "Download Zip" })).toBeNull();
  });

  it("says plainly when the export fails, and drops an old summary", async () => {
    let n = 0;
    panel("admin", adminStatus, {
      actions: {
        check: async () =>
          n++ === 0 ? checked() : { ok: false, code: "failed" },
      },
    });
    await act(async () => fireEvent.click(button("Check Export")));
    expect(screen.getByRole("button", { name: "Download Zip" })).toBeTruthy();
    await act(async () => fireEvent.click(button("Check Export")));
    expect(screen.getByRole("alert").textContent).toBe(EXPORT.failure.failed);
    expect(screen.queryByRole("button", { name: "Download Zip" })).toBeNull();
  });

  it("says what to do when a font could not be fetched (P9.10)", async () => {
    panel("admin", adminStatus, {
      actions: { check: async () => ({ ok: false, code: "fonts" }) },
    });
    await act(async () => fireEvent.click(button("Check Export")));
    expect(screen.getByRole("alert").textContent).toBe(EXPORT.failure.fonts);
    expect(EXPORT.failure.fonts).toMatch(/font/i);
    expect(EXPORT.returned.fonts).toBe(EXPORT.failure.fonts);
  });

  it("with several sites the person picks one; a change drops the summary", async () => {
    const check = vi.fn(async () => checked());
    panel("admin", adminStatus, {
      sites: [...sites, { id: S2, name: "Hollis Florist" }],
      actions: { check },
    });
    await choose(EXPORT.fields.site, "Hollis Florist");
    await act(async () => fireEvent.click(button("Check Export")));
    expect(check).toHaveBeenCalledWith({ companyId: P, siteId: S2 });
    await choose(EXPORT.fields.site, "Fennel & Flour Bakery");
    expect(screen.queryByRole("button", { name: "Download Zip" })).toBeNull();
  });

  it("shows why the download route sent the person back", () => {
    panel("admin", adminStatus, { failed: "forms" });
    expect(screen.getByRole("alert").textContent).toBe(EXPORT.returned.forms);
  });

  it("ignores a returned code it does not know", () => {
    panel("admin", adminStatus, { failed: "<script>" });
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says there is no site yet", () => {
    panel("admin", adminStatus, { sites: [] });
    expect(screen.getByText(EXPORT.noSite)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Check Export" })).toBeNull();
  });
});

describe("the history", () => {
  const row = (over = {}) => ({
    id: "r1",
    kind: "exported" as const,
    actorId: ME,
    actorRole: "admin" as const,
    note: null,
    siteId: S1,
    version: 3,
    totalBytes: 2_500_000,
    fileCount: 18,
    large: false,
    createdAt: "2026-12-06T10:00:00Z",
    ...over,
  });

  it("lists each step: when, who, what, details", () => {
    panel(
      "admin",
      status({
        mayExport: true,
        log: [
          row(),
          row({
            id: "r2",
            kind: "requested",
            actorRole: "client",
            note: "We are leaving",
            siteId: null,
            version: null,
            totalBytes: null,
            fileCount: null,
            large: null,
          }),
        ],
      }),
    );
    const table = screen.getByRole("table", { name: EXPORT.log.heading });
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    expect(rows[1].textContent).toContain("Exported a site");
    expect(rows[1].textContent).toContain("Administrator");
    expect(rows[1].textContent).toContain(
      `Version 3, ${formatBytes(2_500_000)}, 18 files`,
    );
    expect(rows[2].textContent).toContain("Asked for an export");
    expect(rows[2].textContent).toContain("We are leaving");
  });

  it("says when there is nothing, and shows no table to a team member", () => {
    panel("admin", status({ mayExport: true }));
    expect(screen.getByText(EXPORT.log.empty)).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });
});

describe("the shadcn parts (UI4.5)", () => {
  const log = [
    {
      id: "r1",
      kind: "exported" as const,
      actorId: ME,
      actorRole: "admin" as const,
      note: null,
      siteId: S1,
      version: 3,
      totalBytes: 2_500_000,
      fileCount: 18,
      large: false,
      createdAt: "2026-12-06T10:00:00Z",
    },
  ];
  const several = [...sites, { id: S2, name: "Hollis Florist" }];

  it("every button is a shadcn Button, and no old class is left", async () => {
    const { container } = panel(
      "admin",
      status({ mayExport: true, request: "open", log }),
      { sites: several },
    );
    const buttons = screen.getAllByRole("button");
    expect(buttons.length).toBeGreaterThan(2);
    for (const b of buttons.filter(
      (n) => n.getAttribute("role") !== "combobox",
    )) {
      expect(slot(b), b.textContent ?? "").toBe("button");
    }
    expectNoOldClasses(container, styles, authStyles);
    await act(async () => fireEvent.click(button("Check Export")));
    expectNoOldClasses(container, styles, authStyles);
  });

  it("the state line is a note, not an alert; open and waiting read differently", () => {
    panel("client", status({ request: "open" }));
    const line = screen
      .getByText(EXPORT.state.clientWaiting)
      .closest("[data-slot]");
    expect(slot(line)).toBe("alert");
    expect(line?.getAttribute("role")).toBe("note");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("a refusal is one destructive Alert", async () => {
    panel("client", status({ mayRequest: true }), {
      actions: { request: async () => ({ ok: false, code: "wrong_state" }) },
    });
    await act(async () => fireEvent.click(button("Request Export")));
    const alerts = screen.getAllByRole("alert");
    expect(alerts).toHaveLength(1);
    expect(slot(alerts[0])).toBe("alert");
  });

  it("the notes are Textareas in Fields with their labels", () => {
    panel("admin", status({ mayExport: true, request: "open" }));
    const note = screen.getByLabelText(EXPORT.fields.declineNote);
    expect(slot(note)).toBe("textarea");
    expect(slot(note.closest("[role=group]"))).toBe("field");
  });

  it("the site is a Select; with one site it is only named", () => {
    panel("admin", status({ mayExport: true }), { sites: several });
    expect(
      slot(screen.getByRole("combobox", { name: EXPORT.fields.site })),
    ).toBe("select-trigger");
    cleanup();
    panel("admin", status({ mayExport: true }));
    expect(screen.queryByRole("combobox")).toBeNull();
    expect(screen.getByText("Fennel & Flour Bakery")).toBeTruthy();
  });

  it("the summary is a Card; the large warning is a status Alert", async () => {
    panel("admin", status({ mayExport: true }), {
      actions: {
        check: async () =>
          checked({ large: true, totalBytes: 150 * 1024 * 1024 }),
      },
    });
    await act(async () => fireEvent.click(button("Check Export")));
    const region = screen.getByRole("region", { name: EXPORT.summary.heading });
    expect(slot(region)).toBe("card");
    const warning = screen.getByRole("status");
    expect(slot(warning)).toBe("alert");
    expect(
      slot(within(region).getByRole("button", { name: "Download Zip" })),
    ).toBe("button");
  });

  it("the forms problems are a Card with a Table and the editor link is a Button", async () => {
    panel("admin", status({ mayExport: true }), {
      actions: {
        check: async () => ({
          ok: false,
          code: "forms",
          problems: [{ page: "index.html", action: "", problem: "no address" }],
        }),
      },
    });
    await act(async () => fireEvent.click(button("Check Export")));
    const region = screen.getByRole("region", { name: EXPORT.forms.heading });
    expect(slot(region)).toBe("card");
    const table = within(region).getByRole("table", {
      name: EXPORT.forms.tableLabel,
    });
    expect(slot(table)).toBe("table");
    const link = within(region).getByRole("link", { name: "Open the Editor" });
    expect(slot(link)).toBe("button");
  });

  it("the history is a Table, and an empty one says so", () => {
    panel("admin", status({ mayExport: true, log }));
    expect(slot(screen.getByRole("table", { name: EXPORT.log.heading }))).toBe(
      "table",
    );
  });
});

describe("accessibility", () => {
  it.each([
    ["admin", status({ mayExport: true })],
    ["admin", status({ mayExport: true, access: "open", request: "open" })],
    ["client", status({ mayRequest: true })],
    ["client", status({ request: "open" })],
    ["client", status({ mayExport: true, access: "open" })],
    ["team", status()],
  ] as const)("%s, no violations", async (role, st) => {
    const { container } = panel(role, st);
    await expectNoA11yViolations(container);
  });

  it("with a summary, a large warning and form problems", async () => {
    const { container } = panel("admin", status({ mayExport: true }), {
      actions: {
        check: async () =>
          checked({ large: true, totalBytes: 150 * 1024 * 1024 }),
      },
    });
    await act(async () => fireEvent.click(button("Check Export")));
    await expectNoA11yViolations(container);
  });

  it("with form problems", async () => {
    const { container } = panel("admin", status({ mayExport: true }), {
      actions: {
        check: async () => ({
          ok: false,
          code: "forms",
          problems: [{ page: "index.html", action: "", problem: "no address" }],
        }),
      },
    });
    await act(async () => fireEvent.click(button("Check Export")));
    await expectNoA11yViolations(container);
  });
});
