import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NotesPanel } from "@/crm/review/NotesPanel";
import type { ProjectNote } from "@/crm/review/notes";
import { expectNoA11yViolations } from "../helpers/axe";

// P6.3: the notes screen. The rules are in `tests/integration/project-notes.test.ts`.

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const PROJECT = "11111111-1111-4111-8111-111111111111";
const ME = "22222222-2222-4222-8222-222222222222";
const note = (over: Partial<ProjectNote> = {}): ProjectNote => ({
  id: "n1",
  authorId: "33333333-3333-4333-8333-333333333333",
  authorRole: "client",
  body: "We close on Mondays",
  createdAt: "2026-11-29T10:00:00Z",
  ...over,
});

beforeEach(() => refresh.mockClear());

describe("NotesPanel", () => {
  it("lists the notes with who and when, and is accessible", async () => {
    const { container } = render(
      <NotesPanel
        projectId={PROJECT}
        viewerId={ME}
        add={vi.fn()}
        notes={[
          note(),
          note({ id: "n2", authorId: ME, authorRole: "team", body: "Noted" }),
        ]}
      />,
    );
    const items = screen.getAllByRole("listitem");
    expect(within(items[0]).getByText("Client")).toBeTruthy();
    expect(within(items[1]).getByText("Team member (you)")).toBeTruthy();
    expect(screen.getByText("We close on Mondays")).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("says plainly when there are none", () => {
    render(
      <NotesPanel projectId={PROJECT} viewerId={ME} add={vi.fn()} notes={[]} />,
    );
    expect(screen.getByText("No notes yet.")).toBeTruthy();
  });

  it("sends the note and the project, clears the text and refreshes", async () => {
    const add = vi.fn(async () => ({ ok: true as const, id: "x" }));
    render(
      <NotesPanel projectId={PROJECT} viewerId={ME} add={add} notes={[]} />,
    );
    const send = screen.getByRole("button", {
      name: "Add Note",
    }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Your note"), {
      target: { value: "Hello" },
    });
    await act(async () => {
      fireEvent.click(send);
    });
    expect(add).toHaveBeenCalledWith({ projectId: PROJECT, body: "Hello" });
    expect(refresh).toHaveBeenCalled();
    expect(screen.getByRole("status").textContent).toContain(
      "Your note is added.",
    );
    expect(
      (screen.getByLabelText("Your note") as HTMLTextAreaElement).value,
    ).toBe("");
  });

  it("says a refusal in an alert and keeps the text", async () => {
    const add = vi.fn(async () => ({
      ok: false as const,
      code: "failed" as const,
    }));
    const { container } = render(
      <NotesPanel projectId={PROJECT} viewerId={ME} add={add} notes={[]} />,
    );
    fireEvent.change(screen.getByLabelText("Your note"), {
      target: { value: "Keep" },
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Add Note" }));
    });
    expect(screen.getByRole("alert").textContent).toMatch(/did not work/);
    expect(
      (screen.getByLabelText("Your note") as HTMLTextAreaElement).value,
    ).toBe("Keep");
    expect(refresh).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });
});
