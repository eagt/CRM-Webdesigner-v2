import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { DomainsPanel, type DomainsHost } from "@/editor/DomainsPanel";
import { UI } from "@/editor/strings";
import type { DomainView } from "@/crm/domains/domains";
import { expectNoA11yViolations } from "../helpers/axe";
import { expectNoModuleClasses } from "../helpers/shadcn";

// P11.3: the domains panel. It asks its host (server actions in the app, fakes
// here) and says, in words, what to do next. The server is the wall; this only
// tells the person early.

const D = UI.domains;

const pending: DomainView = {
  id: "d1",
  host: "www.example.com",
  state: "pending",
  verification: {
    type: "TXT",
    name: "_webdesigner.www.example.com",
    value: "webdesigner-verify=abc",
  },
  pointing: [],
  hosting: "not-connected",
  ssl: "waiting",
};
const verified: DomainView = {
  ...pending,
  id: "d2",
  host: "shop.example.com",
  state: "verified",
  verification: null,
  pointing: [
    { type: "CNAME", name: "shop.example.com", value: "t.vercel-dns.com" },
  ],
  hosting: "connected",
};
const live: DomainView = {
  ...verified,
  id: "d3",
  host: "example.com",
  state: "live",
  pointing: [],
  ssl: "automatic",
};

function fakeHost(over: Partial<DomainsHost> = {}): DomainsHost {
  return {
    list: vi.fn<DomainsHost["list"]>(async () => ({
      ok: true,
      domains: [pending, verified, live],
    })),
    add: vi.fn<DomainsHost["add"]>(async () => ({ ok: true, domain: pending })),
    check: vi.fn<DomainsHost["check"]>(async () => ({
      ok: true,
      domain: pending,
      notice: null,
    })),
    remove: vi.fn<DomainsHost["remove"]>(async () => ({ ok: true })),
    ...over,
  };
}
const show = async (host = fakeHost(), canManage = true) => {
  const view = render(<DomainsPanel host={host} canManage={canManage} />);
  await waitFor(() => expect(screen.queryByText(D.loading)).toBeNull());
  return { ...view, host };
};
const item = (host: string) => screen.getByRole("listitem", { name: host });

describe("DomainsPanel", () => {
  it("lists each domain with its state, in words", async () => {
    const { container } = await show();
    expect(screen.getByRole("group", { name: D.heading })).toBeTruthy();
    expect(
      within(item("www.example.com")).getByText(D.state.pending),
    ).toBeTruthy();
    expect(
      within(item("shop.example.com")).getByText(D.state.verified),
    ).toBeTruthy();
    expect(within(item("example.com")).getByText(D.state.live)).toBeTruthy();
    expect(within(item("example.com")).getByText(D.ssl.automatic)).toBeTruthy();
    expect(
      within(item("shop.example.com")).getByText(D.ssl.waiting),
    ).toBeTruthy();
    expectNoModuleClasses(container);
  });

  it("shows the TXT record to create for a pending domain", async () => {
    await show();
    const row = item("www.example.com");
    expect(within(row).getByText(D.step1)).toBeTruthy();
    expect(within(row).getByText("_webdesigner.www.example.com")).toBeTruthy();
    expect(within(row).getByText("webdesigner-verify=abc")).toBeTruthy();
    expect(within(row).getByText("TXT")).toBeTruthy();
  });

  it("shows the records that point a verified domain at us", async () => {
    await show();
    const row = item("shop.example.com");
    expect(within(row).getByText(D.step2)).toBeTruthy();
    expect(within(row).getByText("t.vercel-dns.com")).toBeTruthy();
    expect(within(row).getByText("CNAME")).toBeTruthy();
  });

  it("says when hosting is not connected, rather than promising a site", async () => {
    const host = fakeHost({
      list: vi.fn<DomainsHost["list"]>(async () => ({
        ok: true,
        domains: [{ ...verified, pointing: [], hosting: "not-connected" }],
      })),
    });
    await show(host);
    expect(screen.getByText(D.hostingOff)).toBeTruthy();
  });

  it("warns about email records once, with the add form", async () => {
    await show();
    expect(screen.getAllByText(D.emailWarning)).toHaveLength(1);
  });

  it("adds a domain and shows it with its record", async () => {
    const host = fakeHost({
      list: vi.fn<DomainsHost["list"]>(async () => ({ ok: true, domains: [] })),
    });
    await show(host);
    expect(screen.getByText(D.none)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(D.addLabel), {
      target: { value: "www.example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: D.add }));
    await waitFor(() =>
      expect(host.add).toHaveBeenCalledWith("www.example.com"),
    );
    await screen.findByRole("listitem", { name: "www.example.com" });
    expect((screen.getByLabelText(D.addLabel) as HTMLInputElement).value).toBe(
      "",
    );
  });

  it.each([
    [{ ok: false, reason: "invalid", problem: "invalid" }, D.problems.invalid],
    [
      { ok: false, reason: "invalid", problem: "reserved" },
      D.problems.reserved,
    ],
    [{ ok: false, reason: "invalid", problem: "own" }, D.problems.own],
    [{ ok: false, reason: "taken" }, D.problems.taken],
    [{ ok: false, reason: "limit" }, D.problems.limit],
    [
      { ok: false, reason: "not-allowed", denied: ["client"] },
      D.problems.notAllowed,
    ],
    [{ ok: false, reason: "failed" }, D.problems.failed],
  ] as const)("explains a refused add: %j", async (outcome, text) => {
    const host = fakeHost({
      add: vi.fn<DomainsHost["add"]>(async () => outcome as never),
    });
    await show(host);
    fireEvent.change(screen.getByLabelText(D.addLabel), {
      target: { value: "x.example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: D.add }));
    expect((await screen.findByRole("status")).textContent).toBe(text);
    // What was typed stays, so it can be fixed.
    expect((screen.getByLabelText(D.addLabel) as HTMLInputElement).value).toBe(
      "x.example.com",
    );
  });

  it("keeps the field empty after an add and after removing that domain", async () => {
    const host = fakeHost({
      list: vi.fn<DomainsHost["list"]>(async () => ({ ok: true, domains: [] })),
    });
    await show(host);
    const field = () => screen.getByLabelText(D.addLabel) as HTMLInputElement;
    fireEvent.change(field(), { target: { value: "www.example.com" } });
    fireEvent.click(screen.getByRole("button", { name: D.add }));
    await screen.findByRole("listitem", { name: "www.example.com" });
    expect(field().value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: D.remove }));
    fireEvent.click(screen.getByRole("button", { name: D.removeConfirm }));
    await screen.findByText(D.none);
    expect(field().value).toBe("");
  });

  it("clears the field when the domain is already on the site", async () => {
    const host = fakeHost({
      add: vi.fn<DomainsHost["add"]>(async () => ({
        ok: false,
        reason: "exists",
      })),
    });
    await show(host);
    fireEvent.change(screen.getByLabelText(D.addLabel), {
      target: { value: "www.example.com" },
    });
    fireEvent.click(screen.getByRole("button", { name: D.add }));
    expect((await screen.findByRole("status")).textContent).toBe(
      D.problems.exists,
    );
    expect((screen.getByLabelText(D.addLabel) as HTMLInputElement).value).toBe(
      "",
    );
  });

  it("clears the field when the list shows the typed domain, even if the add answer never came", async () => {
    // The add answer can be lost while the list is read again (a new host).
    const add = vi.fn<DomainsHost["add"]>(() => new Promise(() => {}));
    const first = fakeHost({
      list: vi.fn<DomainsHost["list"]>(async () => ({ ok: true, domains: [] })),
      add,
    });
    const view = await show(first);
    const field = () => screen.getByLabelText(D.addLabel) as HTMLInputElement;
    fireEvent.change(field(), { target: { value: "Test2.Example.com " } });
    fireEvent.click(screen.getByRole("button", { name: D.add }));
    await waitFor(() => expect(add).toHaveBeenCalled());
    const second = fakeHost({
      list: vi.fn<DomainsHost["list"]>(async () => ({
        ok: true,
        domains: [{ ...pending, id: "d9", host: "test2.example.com" }],
      })),
    });
    view.rerender(<DomainsPanel host={second} canManage />);
    await screen.findByRole("listitem", { name: "test2.example.com" });
    expect(field().value).toBe("");
  });

  it("does not send an empty domain", async () => {
    const { host } = await show();
    fireEvent.click(screen.getByRole("button", { name: D.add }));
    expect(host.add).not.toHaveBeenCalled();
  });

  it("checks a domain and updates its row", async () => {
    const host = fakeHost({
      check: vi.fn<DomainsHost["check"]>(async () => ({
        ok: true,
        domain: {
          ...pending,
          state: "verified",
          verification: null,
          pointing: [],
          hosting: "not-connected",
        },
        notice: null,
      })),
    });
    await show(host);
    fireEvent.click(
      within(item("www.example.com")).getByRole("button", { name: D.check }),
    );
    await waitFor(() => expect(host.check).toHaveBeenCalledWith("d1"));
    await waitFor(() =>
      expect(
        within(item("www.example.com")).getByText(D.state.verified),
      ).toBeTruthy(),
    );
  });

  it.each([
    ["no-record", D.notices.noRecord],
    ["hosting-taken", D.notices.hostingTaken],
    ["hosting-unavailable", D.notices.hostingUnavailable],
  ] as const)("says what a %s check found", async (notice, text) => {
    const host = fakeHost({
      check: vi.fn<DomainsHost["check"]>(async () => ({
        ok: true,
        domain: pending,
        notice,
      })),
    });
    await show(host);
    fireEvent.click(
      within(item("www.example.com")).getByRole("button", { name: D.check }),
    );
    expect((await screen.findByRole("status")).textContent).toBe(text);
  });

  it("shows a check result in orange, inside the domain, above its buttons", async () => {
    const host = fakeHost({
      check: vi.fn<DomainsHost["check"]>(async () => ({
        ok: true,
        domain: pending,
        notice: "no-record",
      })),
    });
    await show(host);
    const row = item("www.example.com");
    const check = within(row).getByRole("button", { name: D.check });
    fireEvent.click(check);
    const status = await screen.findByRole("status");
    expect(row.contains(status)).toBe(true);
    expect(
      status.compareDocumentPosition(check) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(status.className).toContain("--crm-color-warning");
  });

  it("says when another site got the domain first", async () => {
    const host = fakeHost({
      check: vi.fn<DomainsHost["check"]>(async () => ({
        ok: false,
        reason: "taken",
      })),
    });
    await show(host);
    fireEvent.click(
      within(item("www.example.com")).getByRole("button", { name: D.check }),
    );
    expect((await screen.findByRole("status")).textContent).toBe(
      D.problems.takenAtCheck,
    );
  });

  it("asks before removing, then removes", async () => {
    const { host } = await show();
    fireEvent.click(
      within(item("example.com")).getByRole("button", { name: D.remove }),
    );
    expect(host.remove).not.toHaveBeenCalled();
    expect(screen.getByText(D.removeAsk("example.com"))).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: D.removeConfirm }));
    await waitFor(() => expect(host.remove).toHaveBeenCalledWith("d3"));
    await waitFor(() =>
      expect(
        screen.queryByRole("listitem", { name: "example.com" }),
      ).toBeNull(),
    );
  });

  it("keeps a domain when the person changes their mind", async () => {
    const { host } = await show();
    fireEvent.click(
      within(item("example.com")).getByRole("button", { name: D.remove }),
    );
    fireEvent.click(screen.getByRole("button", { name: D.keep }));
    expect(host.remove).not.toHaveBeenCalled();
    expect(item("example.com")).toBeTruthy();
  });

  it("keeps the domain and says so when it could not be removed", async () => {
    const host = fakeHost({
      remove: vi.fn<DomainsHost["remove"]>(async () => ({
        ok: false,
        reason: "failed",
      })),
    });
    await show(host);
    fireEvent.click(
      within(item("example.com")).getByRole("button", { name: D.remove }),
    );
    fireEvent.click(screen.getByRole("button", { name: D.removeConfirm }));
    expect((await screen.findByRole("status")).textContent).toBe(
      D.problems.removeFailed,
    );
    expect(item("example.com")).toBeTruthy();
  });

  it("offers no form and no buttons to someone without the right", async () => {
    await show(fakeHost(), false);
    expect(screen.getByText(D.noRight)).toBeTruthy();
    expect(screen.queryByLabelText(D.addLabel)).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("says when the list could not be read", async () => {
    const host = fakeHost({
      list: vi.fn<DomainsHost["list"]>(async () => ({
        ok: false,
        reason: "failed",
      })),
    });
    await show(host);
    expect(screen.getByText(D.problems.listFailed)).toBeTruthy();
  });

  it("has no accessibility violations", async () => {
    const { container } = await show();
    await expectNoA11yViolations(container);
  });
});

// In the editor: the panel appears next to the publish panel when the host can
// manage domains, and only for someone who may.

import { EditorShell } from "@/editor/EditorShell";
import type { SaveHost } from "@/editor/save-types";
import { readSectionCss } from "@/renderer/section-css";
import type { SiteSpec } from "@/spec";
import { fixtureSpec } from "../renderer/helpers";

describe("domains in the editor", () => {
  const sectionCss = readSectionCss();
  const spec = () => structuredClone(fixtureSpec("valid-small")) as SiteSpec;
  const saveHost = (extra: Partial<SaveHost> = {}): SaveHost => ({
    siteId: spec().meta.id,
    version: 3,
    save: vi.fn(),
    drafts: null,
    publishedVersion: null,
    ...extra,
  });

  it("shows the panel when the host offers domains, and loads the list", async () => {
    const domains = fakeHost();
    render(
      <EditorShell
        spec={spec()}
        sectionCss={sectionCss}
        saveHost={saveHost({ domains })}
      />,
    );
    expect(screen.getByRole("group", { name: D.heading })).toBeTruthy();
    await screen.findByRole("listitem", { name: "www.example.com" });
    expect(domains.list).toHaveBeenCalledTimes(1);
  });

  it("leaves it out when the host cannot manage domains", () => {
    render(
      <EditorShell
        spec={spec()}
        sectionCss={sectionCss}
        saveHost={saveHost()}
      />,
    );
    expect(screen.queryByRole("group", { name: D.heading })).toBeNull();
  });
});
