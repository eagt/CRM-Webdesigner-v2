import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ClientEditsSwitch } from "@/crm/text-edits/ClientEditsSwitch";
import { TextEditsHistory } from "@/crm/text-edits/TextEditsHistory";
import {
  TextEditsPanel,
  type PanelText,
} from "@/crm/text-edits/TextEditsPanel";
import { TEXT_EDITS } from "@/crm/text-edits/strings";
import type { SubmitOutcome, TextEdit } from "@/crm/text-edits/text-edits";
import { expectNoA11yViolations } from "../helpers/axe";
import { expectNoModuleClasses } from "../helpers/shadcn";

// P11.5: the client's screen for changing words, the administrator's switch
// and the list of changes. The rules are in the integration test; these check
// what the person sees and what is sent.

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const COMPANY = "11111111-1111-4111-8111-111111111111";
const SITE = "22222222-2222-4222-8222-222222222222";

const texts: PanelText[] = [
  {
    pageId: "page_home",
    pageTitle: "Home",
    sectionId: "sec_hero",
    sectionType: "hero",
    path: "heading",
    label: "Heading",
    text: "Design that gets remembered",
    multiline: false,
    pending: null,
  },
  {
    pageId: "page_home",
    pageTitle: "Home",
    sectionId: "sec_about",
    sectionType: "about",
    path: "body",
    label: "Text",
    text: "We are a small studio.",
    multiline: true,
    pending: "We are a tiny studio.",
  },
  {
    pageId: "page_services",
    pageTitle: "Services",
    sectionId: "sec_list",
    sectionType: "services",
    path: "items.0.title",
    label: "Service 1 › Title",
    text: "Brand identity",
    multiline: false,
    pending: null,
  },
];

const ok = async (): Promise<SubmitOutcome> => ({ ok: true, id: "x" });

function panel(submit: (r: unknown) => Promise<SubmitOutcome> = ok) {
  return render(
    <TextEditsPanel
      companyId={COMPANY}
      siteId={SITE}
      texts={texts}
      actions={{ submit }}
    />,
  );
}

beforeEach(() => refresh.mockClear());
afterEach(cleanup);

describe("TextEditsPanel", () => {
  it("groups the texts by page, each with its words in a box", () => {
    panel();
    expect(screen.getByRole("heading", { name: "Home" })).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Services" })).toBeTruthy();
    expect((screen.getByLabelText("Heading") as HTMLInputElement).value).toBe(
      "Design that gets remembered",
    );
    // A long text is a text area, a short one a single line.
    expect(screen.getByLabelText("Text").tagName).toBe("TEXTAREA");
    expect(screen.getByLabelText("Heading").tagName).toBe("INPUT");
    expect(screen.getByLabelText("Service 1 › Title")).toBeTruthy();
  });

  it("shows words that wait for approval, and keeps showing the live words in the box", () => {
    panel();
    expect(
      screen.getByText(TEXT_EDITS.waiting("We are a tiny studio.")),
    ).toBeTruthy();
    expect(screen.getAllByText(/Waiting for approval/)).toHaveLength(1);
  });

  it("keeps Send Edit off until the words change", () => {
    panel();
    const send = screen.getAllByRole("button", { name: "Send Edit" });
    expect(send).toHaveLength(3);
    expect(send.every((b) => (b as HTMLButtonElement).disabled)).toBe(true);
    fireEvent.change(screen.getByLabelText("Heading"), {
      target: { value: "A fresh heading" },
    });
    const first = within(
      screen
        .getByLabelText("Heading")
        .closest("[data-text-edit]") as HTMLElement,
    ).getByRole("button", { name: "Send Edit" }) as HTMLButtonElement;
    expect(first.disabled).toBe(false);
  });

  it("sends the section, the path and the words, and nothing the person could forge", async () => {
    const submit = vi.fn(ok);
    panel(submit);
    fireEvent.change(screen.getByLabelText("Heading"), {
      target: { value: "A fresh heading" },
    });
    fireEvent.click(
      within(
        screen
          .getByLabelText("Heading")
          .closest("[data-text-edit]") as HTMLElement,
      ).getByRole("button", { name: "Send Edit" }),
    );
    await waitFor(() => expect(submit).toHaveBeenCalledTimes(1));
    expect(submit).toHaveBeenCalledWith({
      companyId: COMPANY,
      siteId: SITE,
      sectionId: "sec_hero",
      path: "heading",
      text: "A fresh heading",
    });
    expect(await screen.findByText(TEXT_EDITS.sent)).toBeTruthy();
    expect(refresh).toHaveBeenCalled();
  });

  it("says why a change was refused, and does not refresh", async () => {
    panel(async () => ({ ok: false, code: "unchanged" }));
    fireEvent.change(screen.getByLabelText("Heading"), {
      target: { value: "Something else" },
    });
    fireEvent.click(
      within(
        screen
          .getByLabelText("Heading")
          .closest("[data-text-edit]") as HTMLElement,
      ).getByRole("button", { name: "Send Edit" }),
    );
    expect(await screen.findByText(TEXT_EDITS.failure.unchanged)).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("says so when there is nothing to change", () => {
    render(
      <TextEditsPanel
        companyId={COMPANY}
        siteId={SITE}
        texts={[]}
        actions={{ submit: ok }}
      />,
    );
    expect(screen.getByText(TEXT_EDITS.noTexts)).toBeTruthy();
  });

  it("has no accessibility violations and no leftover module classes", async () => {
    const { container } = panel();
    await expectNoA11yViolations(container);
    expectNoModuleClasses(container);
  });
});

describe("ClientEditsSwitch", () => {
  it("offers to allow when off, and sends the choice", async () => {
    const set = vi.fn(async () => ({ ok: true as const }));
    render(<ClientEditsSwitch companyId={COMPANY} enabled={false} set={set} />);
    expect(screen.getByText(TEXT_EDITS.state.off)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Allow Client Text Edits" }),
    );
    await waitFor(() =>
      expect(set).toHaveBeenCalledWith({ companyId: COMPANY, enabled: true }),
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("offers to stop when on", async () => {
    const set = vi.fn(async () => ({ ok: true as const }));
    render(<ClientEditsSwitch companyId={COMPANY} enabled set={set} />);
    expect(screen.getByText(TEXT_EDITS.state.on)).toBeTruthy();
    fireEvent.click(
      screen.getByRole("button", { name: "Stop Client Text Edits" }),
    );
    await waitFor(() =>
      expect(set).toHaveBeenCalledWith({ companyId: COMPANY, enabled: false }),
    );
  });

  it("shows a failure", async () => {
    render(
      <ClientEditsSwitch
        companyId={COMPANY}
        enabled={false}
        set={async () => ({ ok: false, code: "failed" })}
      />,
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Allow Client Text Edits" }),
    );
    expect(await screen.findByText(TEXT_EDITS.failure.failed)).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("has no accessibility violations", async () => {
    const { container } = render(
      <ClientEditsSwitch
        companyId={COMPANY}
        enabled
        set={async () => ({ ok: true })}
      />,
    );
    await expectNoA11yViolations(container);
  });
});

describe("TextEditsHistory", () => {
  const edit = (
    over: Partial<TextEdit & { where: string }> = {},
  ): TextEdit & { where: string } => ({
    id: "e1",
    companyId: COMPANY,
    siteId: SITE,
    baseVersion: 1,
    sectionId: "sec_hero",
    path: "heading",
    before: "Old words",
    after: "New words",
    authorId: "u1",
    status: "pending",
    createdAt: "2026-12-28T10:00:00Z",
    decidedBy: null,
    decidedAt: null,
    decisionNote: null,
    where: "Home › Heading",
    ...over,
  });

  it("lists what was sent, with the words it replaces and where it stands", () => {
    render(
      <TextEditsHistory
        edits={[
          edit(),
          edit({
            id: "e2",
            status: "rejected",
            before: "Older words",
            after: "Other words",
            where: "Home › Text",
          }),
        ]}
      />,
    );
    const table = screen.getByRole("table");
    expect(within(table).getByText("Home › Heading")).toBeTruthy();
    expect(within(table).getByText("Old words")).toBeTruthy();
    expect(within(table).getByText("New words")).toBeTruthy();
    expect(within(table).getByText("Waiting")).toBeTruthy();
    expect(within(table).getByText("Not approved")).toBeTruthy();
  });

  it("says so when nothing was sent", () => {
    render(<TextEditsHistory edits={[]} />);
    expect(screen.getByText(TEXT_EDITS.noChanges)).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("has no accessibility violations", async () => {
    const { container } = render(<TextEditsHistory edits={[edit()]} />);
    await expectNoA11yViolations(container);
  });
});
