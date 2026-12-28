import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DecideOutcome } from "@/crm/text-edits/decide";
import {
  TextEditsQueue,
  type QueueEdit,
} from "@/crm/text-edits/TextEditsQueue";
import { TextEditsHistory } from "@/crm/text-edits/TextEditsHistory";
import { TEXT_EDITS } from "@/crm/text-edits/strings";
import type { TextEdit } from "@/crm/text-edits/text-edits";
import { expectNoA11yViolations } from "../helpers/axe";
import { expectNoModuleClasses } from "../helpers/shadcn";

// P11.6: the team's queue of pending client changes. The rules are in the
// integration test; these check what the person sees and what is sent.

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const COMPANY = "11111111-1111-4111-8111-111111111111";

const base: QueueEdit = {
  id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
  companyId: COMPANY,
  siteId: "22222222-2222-4222-8222-222222222222",
  baseVersion: 1,
  sectionId: "sec_hero",
  path: "heading",
  before: "Design that gets remembered",
  after: "Design that people remember",
  authorId: "33333333-3333-4333-8333-333333333333",
  status: "pending",
  createdAt: "2026-12-28T10:00:00Z",
  decidedBy: null,
  decidedAt: null,
  decisionNote: null,
  where: "Home › Heading",
  live: "Design that gets remembered",
  stale: false,
};
const stale: QueueEdit = {
  ...base,
  id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
  path: "subheading",
  where: "Home › Subheading",
  before: "What the client read",
  after: "The client's words",
  live: "What the team wrote since",
  stale: true,
};
const gone: QueueEdit = {
  ...base,
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  path: "body",
  where: "About › Text",
  live: null,
};

const approved = (id: string): DecideOutcome => ({
  ok: true,
  id,
  status: "approved",
  version: 2,
});

function queue(
  edits: QueueEdit[],
  decide: (r: unknown) => Promise<DecideOutcome> = async (r) =>
    approved((r as { editId: string }).editId),
  canDecide = true,
) {
  return render(
    <TextEditsQueue
      companyId={COMPANY}
      edits={edits}
      canDecide={canDecide}
      actions={{ decide }}
    />,
  );
}

beforeEach(() => refresh.mockClear());
afterEach(cleanup);

describe("TextEditsQueue", () => {
  it("says so when nothing waits", () => {
    queue([]);
    expect(screen.getByText(TEXT_EDITS.queue.empty)).toBeTruthy();
  });

  it("shows where the text is, the words as sent and the new words", () => {
    queue([base]);
    const item = screen.getByRole("article", { name: "Home › Heading" });
    expect(within(item).getByText("Design that people remember")).toBeTruthy();
    expect(within(item).getByText("Design that gets remembered")).toBeTruthy();
    expect(within(item).queryByText(TEXT_EDITS.queue.staleNotice)).toBeNull();
  });

  it("shows both the old words and the live words when the site has moved on", () => {
    queue([stale]);
    const item = screen.getByRole("article", { name: "Home › Subheading" });
    expect(within(item).getByText(TEXT_EDITS.queue.staleNotice)).toBeTruthy();
    expect(within(item).getByText("What the client read")).toBeTruthy();
    expect(within(item).getByText("What the team wrote since")).toBeTruthy();
    expect(within(item).getByText("The client's words")).toBeTruthy();
  });

  it("cannot approve a text that can no longer be changed, but can reject it", () => {
    queue([gone]);
    const item = screen.getByRole("article", { name: "About › Text" });
    expect(within(item).getByText(TEXT_EDITS.queue.goneNotice)).toBeTruthy();
    expect(
      (
        within(item).getByRole("button", {
          name: "Approve",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    expect(
      (
        within(item).getByRole("button", {
          name: "Reject",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });

  it("approves with the change's id and nothing else, then refreshes", async () => {
    const decide = vi.fn(async (r: unknown) =>
      approved((r as { editId: string }).editId),
    );
    queue([base], decide);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(1));
    expect(decide).toHaveBeenCalledWith({
      companyId: COMPANY,
      editId: base.id,
      decision: "approve",
    });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("asks for a note before it rejects, and sends it with the rejection", async () => {
    const decide = vi.fn(async (r: unknown): Promise<DecideOutcome> => ({
      ok: true,
      id: (r as { editId: string }).editId,
      status: "rejected",
      version: null,
    }));
    queue([base], decide);
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    const send = screen.getByRole("button", {
      name: "Send Rejection",
    }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(TEXT_EDITS.queue.noteLabel), {
      target: { value: "Please keep our tagline." },
    });
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    await waitFor(() => expect(decide).toHaveBeenCalledTimes(1));
    expect(decide).toHaveBeenCalledWith({
      companyId: COMPANY,
      editId: base.id,
      decision: "reject",
      note: "Please keep our tagline.",
    });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("lets the person change their mind before sending a rejection", () => {
    queue([base]);
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(screen.queryByLabelText(TEXT_EDITS.queue.noteLabel)).toBeNull();
    expect(screen.getByRole("button", { name: "Approve" })).toBeTruthy();
  });

  it("says why when the server refuses", async () => {
    const decide = vi.fn(async (): Promise<DecideOutcome> => ({
      ok: false,
      code: "not_allowed",
    }));
    queue([base], decide);
    fireEvent.click(screen.getByRole("button", { name: "Approve" }));
    expect(
      await screen.findByText(TEXT_EDITS.queue.failure.not_allowed),
    ).toBeTruthy();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("has no buttons for someone who cannot decide", () => {
    queue([base], undefined, false);
    expect(screen.queryByRole("button", { name: "Approve" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
    expect(screen.getByText("Design that people remember")).toBeTruthy();
  });

  it("uses the shared components and has no accessibility violations", async () => {
    const { container } = queue([base, stale, gone]);
    fireEvent.click(
      within(screen.getByRole("article", { name: "Home › Heading" })).getByRole(
        "button",
        { name: "Reject" },
      ),
    );
    expectNoModuleClasses(container);
    await expectNoA11yViolations(container);
  });
});

describe("TextEditsHistory with decisions", () => {
  const rejected: TextEdit & { where: string } = {
    ...base,
    status: "rejected",
    decidedBy: "44444444-4444-4444-8444-444444444444",
    decidedAt: "2026-12-28T11:00:00Z",
    decisionNote: "Please keep our tagline.",
  };

  it("shows the client the note and when it was decided", () => {
    render(<TextEditsHistory edits={[rejected]} />);
    expect(screen.getByText("Please keep our tagline.")).toBeTruthy();
    expect(screen.getByText(TEXT_EDITS.status.rejected)).toBeTruthy();
    expect(
      screen.getByRole("columnheader", { name: TEXT_EDITS.columns.note }),
    ).toBeTruthy();
  });

  it("has no accessibility violations", async () => {
    const { container } = render(<TextEditsHistory edits={[rejected]} />);
    await expectNoA11yViolations(container);
  });
});
