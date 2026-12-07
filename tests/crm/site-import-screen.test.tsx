import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ImportScreen } from "@/crm/site-import/ImportScreen";
import { FAILURE, NOTES, UI } from "@/crm/site-import/strings";
import type {
  ImportOutcome,
  ImportRequest,
  ReadOutcome,
} from "@/crm/site-import/types";
import { DEFAULT_MAX_PAGES } from "@/scrape";
import { bakerySite } from "../ai/scrape-helpers";
import { expectNoA11yViolations } from "../helpers/axe";

// P7.10: the import screen. The address, then the site is read (server step
// 1), its colours and fonts are confirmed (P7.5), then it is written and
// saved (server step 2). The two steps are props, so no server runs here; the
// real ones are tested in site-import-run.test.ts and the e2e.

const site = bakerySite();
const READ_OK: ReadOutcome = {
  ok: true,
  address: "https://fennel.example/",
  site,
  notes: ["One page could not be read: /menu."],
};
const DONE: ImportOutcome = {
  ok: true,
  siteId: "6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f",
  version: 1,
  notes: ["Check the alt text of the picture in About."],
  usage: { inputTokens: 10, outputTokens: 10, calls: 1 },
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

function setup(
  read: (r: { address: string }) => Promise<ReadOutcome> = async () => READ_OK,
  run: (r: ImportRequest) => Promise<ImportOutcome> = async () => DONE,
) {
  const readFn = vi.fn(read);
  const runFn = vi.fn(run);
  const view = render(<ImportScreen read={readFn} run={runFn} />);
  return { read: readFn, run: runFn, ...view };
}

const field = () => screen.getByRole("textbox", { name: UI.address.label });
const button = (name: string) => screen.getByRole("button", { name });

async function toConfirm() {
  const view = setup();
  fireEvent.change(field(), { target: { value: "fennel.example" } });
  fireEvent.click(button(UI.address.submit));
  await screen.findByRole("heading", { name: UI.title });
  return view;
}

describe("ImportScreen: the address", () => {
  it("asks for the address, with a label, a hint and a Title Case button, and passes axe", async () => {
    const { container } = setup();
    expect(
      screen.getByRole("heading", { level: 2, name: UI.address.title }),
    ).toBeTruthy();
    const described = field().getAttribute("aria-describedby") ?? "";
    expect(document.getElementById(described)?.textContent).toBe(
      UI.address.hint,
    );
    expect(button("Read the Site")).toBeTruthy();
    expect(UI.address.intro).toContain(`${DEFAULT_MAX_PAGES} of its pages`);
    await expectNoA11yViolations(container);
  });

  it("says what is wrong with an empty or invalid address, and sends nothing", async () => {
    const { read, container } = setup();
    fireEvent.click(button(UI.address.submit));
    expect(await screen.findByText(UI.address.empty)).toBeTruthy();
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(document.activeElement).toBe(field());
    fireEvent.change(field(), { target: { value: "ftp://fennel.example" } });
    fireEvent.click(button(UI.address.submit));
    expect(await screen.findByText(UI.address.invalid)).toBeTruthy();
    expect(read).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);
  });

  it("reads the site the person typed, and says it is reading", async () => {
    const pending = deferred<ReadOutcome>();
    const { read } = setup(() => pending.promise);
    fireEvent.change(field(), { target: { value: " fennel.example " } });
    fireEvent.click(button(UI.address.submit));
    expect(read).toHaveBeenCalledWith({ address: "fennel.example" });
    const shown1 = await screen.findByRole("heading", {
      name: UI.reading.title,
    });
    expect(document.activeElement).toBe(shown1);
    expect(screen.getByRole("status").textContent).toBe(UI.reading.status);
    await act(async () => pending.resolve(READ_OK));
  });
});

describe("ImportScreen: legal pages (X.11)", () => {
  it("says before reading that legal pages are not imported, and passes axe", async () => {
    const { container } = setup();
    expect(screen.getByText(UI.legal)).toBeTruthy();
    expect(UI.legal).toMatch(/do not import legal pages/i);
    expect(UI.legal).toMatch(/privacy.*terms.*cookies.*data processing/i);
    expect(UI.legal).toMatch(/client/i);
    await expectNoA11yViolations(container);
  });

  it("lists the ones skipped after reading, and passes axe", async () => {
    const note = NOTES.legal(2, "/privacy, /terms");
    const view = setup(async () => ({ ...READ_OK, notes: [note] }));
    fireEvent.change(field(), { target: { value: "fennel.example" } });
    fireEvent.click(button(UI.address.submit));
    await screen.findByRole("heading", { name: UI.title });
    expect(screen.getByText(note)).toBeTruthy();
    expect(note).toContain("/privacy, /terms");
    await expectNoA11yViolations(view.container);
  });
});

describe("ImportScreen: confirm, then write", () => {
  it("shows what was not read beside the colours and fonts, and moves focus to the step", async () => {
    const { container } = await toConfirm();
    expect(document.activeElement).toBe(
      screen.getByRole("heading", { name: UI.title }),
    );
    expect(
      screen.getByRole("heading", { name: UI.readNotesTitle }),
    ).toBeTruthy();
    expect(screen.getByText(READ_OK.ok ? READ_OK.notes[0]! : "")).toBeTruthy();
    expect(button(UI.startAgain)).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("sends the address as read, the site and the confirmed style, once, and shows the saved site", async () => {
    const pending = deferred<ImportOutcome>();
    const { run } = setup(undefined, () => pending.promise);
    fireEvent.change(field(), { target: { value: "fennel.example" } });
    fireEvent.click(button(UI.address.submit));
    await screen.findByRole("heading", { name: UI.title });
    fireEvent.click(button(UI.accept));
    const shown2 = await screen.findByRole("heading", {
      name: UI.importing.title,
    });
    expect(document.activeElement).toBe(shown2);
    // One request at a time: the confirm step is gone.
    expect(screen.queryByRole("button", { name: UI.accept })).toBeNull();
    expect(run).toHaveBeenCalledTimes(1);
    const [sent] = run.mock.calls[0]!;
    expect(sent.address).toBe("https://fennel.example/");
    expect(sent.site).toEqual(site);
    expect(sent.style.headingFont).toBeTruthy();

    await act(async () => pending.resolve(DONE));
    const done = await screen.findByRole("heading", { name: UI.done.title });
    expect(document.activeElement).toBe(done);
    expect(screen.getByText(UI.done.body(1))).toBeTruthy();
    // Both steps' notes, the read's first.
    const items = screen
      .getByRole("list", { name: UI.done.notesTitle })
      .querySelectorAll("li");
    expect([...items].map((li) => li.textContent)).toEqual([
      READ_OK.ok ? READ_OK.notes[0] : "",
      DONE.ok ? DONE.notes[0] : "",
    ]);
    expect(screen.getByRole("link", { name: UI.done.openEditor })).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: UI.done.openEditor })
        .getAttribute("href"),
    ).toBe(`/sites/${DONE.ok ? DONE.siteId : ""}/editor`);
    expect(button(UI.done.another)).toBeTruthy();
  });

  it("the done panel passes axe, and Import Another Site starts again", async () => {
    const { container } = await toConfirm();
    fireEvent.click(button(UI.accept));
    await screen.findByRole("heading", { name: UI.done.title });
    await expectNoA11yViolations(container);
    fireEvent.click(button(UI.done.another));
    const shown3 = await screen.findByRole("heading", {
      name: UI.address.title,
    });
    expect(document.activeElement).toBe(shown3);
    expect((field() as HTMLInputElement).value).toBe("");
  });
});

describe("ImportScreen: failures", () => {
  it("a failed read says why; Try Again reads again, Start Again keeps the address", async () => {
    let answer: ReadOutcome = {
      ok: false,
      failure: { code: "blocked", ...FAILURE.blocked },
    };
    const { read, container } = setup(async () => answer);
    fireEvent.change(field(), { target: { value: "fennel.example" } });
    fireEvent.click(button(UI.address.submit));
    const shown4 = await screen.findByRole("heading", {
      name: FAILURE.blocked.title,
    });
    expect(document.activeElement).toBe(shown4);
    expect(screen.getByText(FAILURE.blocked.body)).toBeTruthy();
    await expectNoA11yViolations(container);

    fireEvent.click(button(UI.startAgain));
    expect((field() as HTMLInputElement).value).toBe("fennel.example");

    fireEvent.click(button(UI.address.submit));
    await screen.findByRole("heading", { name: FAILURE.blocked.title });
    answer = READ_OK;
    fireEvent.click(button(UI.tryAgain));
    await screen.findByRole("heading", { name: UI.title });
    expect(read).toHaveBeenCalledTimes(3);
  });

  it("a failed write says why; Try Again sends the same request again", async () => {
    let answer: ImportOutcome = {
      ok: false,
      failure: { code: "ai_failed", ...FAILURE.ai_failed },
    };
    const { run } = setup(undefined, async () => answer);
    fireEvent.change(field(), { target: { value: "fennel.example" } });
    fireEvent.click(button(UI.address.submit));
    await screen.findByRole("heading", { name: UI.title });
    fireEvent.click(button(UI.accept));
    await screen.findByRole("heading", { name: FAILURE.ai_failed.title });
    answer = DONE;
    fireEvent.click(button(UI.tryAgain));
    await screen.findByRole("heading", { name: UI.done.title });
    expect(run).toHaveBeenCalledTimes(2);
    expect(run.mock.calls[1]![0]).toEqual(run.mock.calls[0]![0]);
  });

  it("a server action that throws (the network dropped) is told in plain words", async () => {
    setup(async () => {
      throw new Error("Failed to fetch");
    });
    fireEvent.change(field(), { target: { value: "fennel.example" } });
    fireEvent.click(button(UI.address.submit));
    await waitFor(() =>
      expect(
        screen.getByRole("heading", { name: UI.noResponse.title }),
      ).toBeTruthy(),
    );
    expect(screen.getByText(UI.noResponse.body)).toBeTruthy();
  });
});

describe("ImportScreen words", () => {
  it("every button label is in Title Case", () => {
    const small = new Set([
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
    for (const label of [
      UI.address.submit,
      UI.accept,
      UI.reset,
      UI.tryAgain,
      UI.startAgain,
      UI.done.openEditor,
      UI.done.another,
    ]) {
      const words = label.split(" ");
      words.forEach((word, index) => {
        if (index > 0 && small.has(word.toLowerCase())) {
          expect(word).toBe(word.toLowerCase());
        } else {
          expect(word[0]).toBe(word[0]!.toUpperCase());
        }
      });
    }
  });
});
