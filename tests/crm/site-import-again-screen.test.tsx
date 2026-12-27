import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ImportAgainScreen } from "@/crm/site-import/ImportAgainScreen";
import { FAILURE, UI } from "@/crm/site-import/strings";
import type {
  ImportAgainOutcome,
  ImportAgainRequest,
  ReadAgainOutcome,
} from "@/crm/site-import/types";
import { bakerySite } from "../ai/scrape-helpers";
import oldImportStyles from "@/crm/site-import/import-screen.module.css";
import { expectNoA11yViolations } from "../helpers/axe";
import { expectNoOldClasses, slot } from "../helpers/shadcn";

// P7.11: the Import Again screen. What is kept and replaced, then the stored
// address is read (step 1) and the site written and saved (step 2) in one go.
// The steps are props; the real ones are in site-import-again.test.ts.

const SITE_ID = "6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f";
const site = bakerySite();
const READ_OK: ReadAgainOutcome = {
  ok: true,
  address: "http://fennel.example/",
  site,
  notes: ["One page could not be read: /menu."],
};
const DONE: ImportAgainOutcome = {
  ok: true,
  siteId: SITE_ID,
  version: 4,
  notes: ["Check the alt text of the picture in About."],
  usage: { inputTokens: 10, outputTokens: 10, calls: 1 },
};

function setup(
  read: () => Promise<ReadAgainOutcome> = async () => READ_OK,
  run: (r: ImportAgainRequest) => Promise<ImportAgainOutcome> = async () =>
    DONE,
) {
  const readFn = vi.fn(read);
  const runFn = vi.fn(run);
  const view = render(
    <ImportAgainScreen
      siteId={SITE_ID}
      baseVersion={3}
      address="http://fennel.example/"
      backHref="/companies/p1"
      read={readFn}
      run={runFn}
    />,
  );
  return { read: readFn, run: runFn, ...view };
}

const button = (name: string) => screen.getByRole("button", { name });

describe("ImportAgainScreen", () => {
  it("says what is kept and replaced, with a Title Case button, and passes axe", async () => {
    const { container } = setup();
    expect(
      screen.getByRole("heading", { name: UI.again.title("fennel.example") }),
    ).toBeTruthy();
    for (const line of UI.again.kept)
      expect(screen.getByText(line)).toBeTruthy();
    expect(screen.getByText(UI.again.replaced)).toBeTruthy();
    // X.11: said before reading.
    expect(screen.getByText(UI.legal)).toBeTruthy();
    expect(UI.again.kept.some((line) => /legal pages/i.test(line))).toBe(true);
    expect(button("Import Again")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "Back to the Company" })
        .getAttribute("href"),
    ).toBe("/companies/p1");
    await expectNoA11yViolations(container);
  });

  it("reads, then writes on the version shown, and shows the saved version with every note", async () => {
    const view = setup();
    fireEvent.click(button(UI.again.submit));
    await screen.findByRole("heading", { name: UI.again.done.title });
    expect(view.read).toHaveBeenCalledExactlyOnceWith({ siteId: SITE_ID });
    expect(view.run).toHaveBeenCalledExactlyOnceWith({
      siteId: SITE_ID,
      baseVersion: 3,
      site,
    });
    expect(screen.getByText(UI.again.done.body(4))).toBeTruthy();
    expect(screen.getByText("One page could not be read: /menu.")).toBeTruthy();
    expect(
      screen.getByText("Check the alt text of the picture in About."),
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: UI.done.openEditor })
        .getAttribute("href"),
    ).toBe(`/sites/${SITE_ID}/editor`);
    await expectNoA11yViolations(view.container);
  });

  it("a failed read says why, and Try Again reads again", async () => {
    let calls = 0;
    const view = setup(async () =>
      calls++ === 0
        ? { ok: false, failure: { code: "blocked", ...FAILURE.blocked } }
        : READ_OK,
    );
    fireEvent.click(button(UI.again.submit));
    await screen.findByRole("heading", { name: FAILURE.blocked.title });
    expect(view.run).not.toHaveBeenCalled();
    await expectNoA11yViolations(view.container);
    fireEvent.click(button(UI.tryAgain));
    await screen.findByRole("heading", { name: UI.again.done.title });
    expect(view.read).toHaveBeenCalledTimes(2);
  });

  it("a conflict says so, and offers no Try Again (the same version would conflict again)", async () => {
    const view = setup(undefined, async () => ({
      ok: false,
      failure: { code: "conflict", ...FAILURE.conflict },
    }));
    fireEvent.click(button(UI.again.submit));
    await screen.findByRole("heading", { name: FAILURE.conflict.title });
    expect(screen.queryByRole("button", { name: UI.tryAgain })).toBeNull();
    expect(screen.getByRole("link", { name: UI.again.back })).toBeTruthy();
    expect(view.run).toHaveBeenCalledTimes(1);
  });

  it("a failed write that can be retried sends the same write without reading again", async () => {
    let calls = 0;
    const view = setup(undefined, async () =>
      calls++ === 0
        ? { ok: false, failure: { code: "ai_failed", ...FAILURE.ai_failed } }
        : DONE,
    );
    fireEvent.click(button(UI.again.submit));
    await screen.findByRole("heading", { name: FAILURE.ai_failed.title });
    fireEvent.click(button(UI.tryAgain));
    await waitFor(() => expect(view.run).toHaveBeenCalledTimes(2));
    expect(view.read).toHaveBeenCalledTimes(1);
  });

  it("a server action that throws is told in plain words", async () => {
    setup(async () => {
      throw new Error("network");
    });
    fireEvent.click(button(UI.again.submit));
    await screen.findByRole("heading", { name: UI.noResponse.title });
  });
});

// UI4.4b: Import Again on the shadcn components.

describe("ImportAgainScreen: the shadcn components", () => {
  it("draws the ready panel with an Alert note for what is kept, Buttons and a Button link", async () => {
    const { container } = setup();
    const kept = screen.getByRole("note");
    expect(slot(kept)).toBe("alert");
    expect(kept.textContent).toContain(UI.again.keptTitle);
    expect(slot(button(UI.again.submit))).toBe("button");
    const back = screen.getByRole("link", { name: UI.again.back });
    expect(slot(back)).toBe("button");
    expectNoOldClasses(container, oldImportStyles);
    await expectNoA11yViolations(container);
  });

  it("the wait is an Alert with role status", async () => {
    let release!: (outcome: ReadAgainOutcome) => void;
    const { container } = setup(
      () => new Promise<ReadAgainOutcome>((resolve) => (release = resolve)),
    );
    fireEvent.click(button(UI.again.submit));
    const status = await screen.findByRole("status");
    expect(slot(status)).toBe("alert");
    expect(status.textContent).toBe(UI.reading.status);
    expectNoOldClasses(container, oldImportStyles);
    release(READ_OK);
    await screen.findByRole("heading", { name: UI.again.done.title });
  });

  it("a failure is a destructive Alert (role alert) with the heading, Try Again and the back link", async () => {
    const { container } = setup(async () => ({
      ok: false,
      failure: { code: "blocked", ...FAILURE.blocked },
    }));
    fireEvent.click(button(UI.again.submit));
    const heading = await screen.findByRole("heading", {
      name: FAILURE.blocked.title,
    });
    const alert = screen.getByRole("alert");
    expect(alert.contains(heading)).toBe(true);
    expect(alert.contains(button(UI.tryAgain))).toBe(true);
    expect(slot(screen.getByRole("link", { name: UI.again.back }))).toBe(
      "button",
    );
    expectNoOldClasses(container, oldImportStyles);
    await expectNoA11yViolations(container);
  });

  it("the saved version's notes are an Alert with role note", async () => {
    const { container } = setup();
    fireEvent.click(button(UI.again.submit));
    await screen.findByRole("heading", { name: UI.again.done.title });
    const notes = screen.getAllByRole("note");
    expect(notes.every((note) => slot(note) === "alert")).toBe(true);
    expect(slot(screen.getByRole("link", { name: UI.done.openEditor }))).toBe(
      "button",
    );
    expectNoOldClasses(container, oldImportStyles);
    await expectNoA11yViolations(container);
  });
});
