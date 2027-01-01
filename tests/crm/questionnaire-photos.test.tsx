import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { answersToDraft } from "@/crm/questionnaire/draft";
import type { LogoHost } from "@/crm/questionnaire/logo";
import { Questionnaire } from "@/crm/questionnaire/Questionnaire";
import {
  FIELDS,
  PHOTO_FAILURES,
  errorMessage,
} from "@/crm/questionnaire/strings";
import { QUESTIONNAIRE_LIMITS, questionnaireAnswersSchema } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { expectNoModuleClasses } from "../helpers/shadcn";
import bakery from "../fixtures/questionnaire/bakery.json";

// P3.25b: photos on the "Proof and Photos" step. Each photo is uploaded on its
// own, must have a short description (alt text), and "Remove Photo" only takes
// it out of the answers: the host has no way to delete a stored file.

const next = () =>
  fireEvent.click(
    screen.getByRole("button", { name: /^(Next|Review Answers)$/ }),
  );
const heading = () => screen.getByRole("heading", { level: 2 });
const click = (name: RegExp | string) =>
  fireEvent.click(screen.getByRole("button", { name }));
const type = (label: RegExp | string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

const MB = 1024 * 1024;

/** A host that stores nothing: numbered addresses, a fixed size, and a spy for each step. */
function fakeHost(overrides: Partial<LogoHost> = {}) {
  let n = 0;
  const host = {
    prepare: vi.fn(async () => {
      n += 1;
      return {
        ok: true as const,
        uploads: [
          {
            path: `p/${n}.png`,
            signedUrl: `https://signed.example/${n}`,
            publicUrl: `https://media.example/p/${n}.png`,
          },
        ],
        limitBytes: 5 * MB,
      };
    }),
    send: vi.fn(async () => ({ ok: true as const })),
    readImage: vi.fn(async () => ({ width: 800, height: 600 })),
    makeIcon: vi.fn(async () => null),
    verify: vi.fn(async () => ({ ok: true as const })),
    ...overrides,
  } satisfies LogoHost;
  return host;
}

function atProof(host: LogoHost | null, answers: unknown = bakery) {
  const onComplete = vi.fn();
  const view = render(
    <Questionnaire
      onComplete={onComplete}
      photoHost={host}
      initialDraft={answersToDraft(questionnaireAnswersSchema.parse(answers))}
    />,
  );
  for (let i = 0; i < 5; i += 1) next();
  expect(heading().textContent).toBe("Proof and Photos");
  return { onComplete, ...view };
}

const fileInput = () =>
  screen.getByLabelText(FIELDS.proof.photos.fileLabel) as HTMLInputElement;
async function choose(file: File) {
  await act(async () => {
    fireEvent.change(fileInput(), { target: { files: [file] } });
  });
}
const picture = (type = "image/png", size = 1000, name = "x.png") =>
  new File([new Uint8Array(size)], name, { type });

const P = FIELDS.proof.photos;
const photosGroup = () =>
  screen.getByRole("group", { name: new RegExp(`^${P.legend}`) });

describe("the photos on the Proof and Photos step", () => {
  it("says what is allowed before a file is chosen", () => {
    atProof(fakeHost());
    const group = screen.getByRole("group", { name: new RegExp(P.legend) });
    expect(group.textContent).toContain("PNG, JPEG or WebP");
    expect(group.textContent).toContain("5 MB");
    expect(group.textContent).toContain(`${QUESTIONNAIRE_LIMITS.photos}`);
    expect(group.textContent).toContain("description");
    expect(screen.getByRole("button", { name: "Add Photo" })).toBeTruthy();
    expect(fileInput().accept).toBe("image/png,image/jpeg,image/webp");
    expectNoModuleClasses(document.body);
  });

  it("says uploading is not available, and offers no button, without a host", () => {
    atProof(null);
    expect(screen.queryByRole("button", { name: "Add Photo" })).toBeNull();
    expect(screen.getByText(P.unavailable)).toBeTruthy();
    expect(P.unavailable).toMatch(/ask the team/i);
  });

  it("uploads a photo (prepare, send, read back), then asks for its description", async () => {
    const host = fakeHost();
    atProof(host);
    await choose(picture("image/jpeg", 2000, "front.jpg"));
    expect(host.prepare).toHaveBeenCalledWith({
      kind: "image",
      files: [{ name: "front.jpg", size: 2000, type: "image/jpeg" }],
    });
    expect(host.send).toHaveBeenCalledTimes(1);
    expect(host.verify).toHaveBeenCalledWith(["p/1.png"]);
    const alt = screen.getByLabelText(new RegExp(`^${P.alt(1)}`));
    expect(alt.closest("[data-slot=field]")?.textContent).not.toContain(
      "(optional)",
    );
    expect(document.activeElement).toBe(alt);
    expect(photosGroup().textContent).toContain(P.done(1));
    expect(document.querySelector("img")?.getAttribute("src")).toBe(
      "https://media.example/p/1.png",
    );
  });

  it("does not let Next pass a photo with no description, and points at it", async () => {
    atProof(fakeHost());
    await choose(picture());
    next();
    expect(heading().textContent).toBe("Proof and Photos");
    const summary = screen.getByRole("alert");
    expect(summary.textContent).toContain(
      errorMessage("proof.photos.alt", "required"),
    );
    fireEvent.click(
      within(summary).getByRole("link", { name: new RegExp(P.alt(1)) }),
    );
    const alt = screen.getByLabelText(new RegExp(`^${P.alt(1)}`));
    expect(document.activeElement).toBe(alt);
    expect(alt.getAttribute("aria-invalid")).toBe("true");
  });

  it("puts the photo, word for word, in the answers once it has a description", async () => {
    const host = fakeHost();
    const { onComplete } = atProof(host);
    await choose(picture());
    type(new RegExp(`^${P.alt(1)}`), "  The shop front at dawn ");
    await choose(picture());
    type(new RegExp(`^${P.alt(2)}`), "Loaves on the counter");
    next();
    next();
    expect(heading().textContent).toBe("Review");
    // The review step lists the photos.
    expect(screen.getByText("The shop front at dawn")).toBeTruthy();
    click("Finish Questionnaire");
    const sent = onComplete.mock.calls[0]![0];
    expect(sent.proof.photos).toEqual([
      {
        url: "https://media.example/p/1.png",
        width: 800,
        height: 600,
        alt: "The shop front at dawn",
      },
      {
        url: "https://media.example/p/2.png",
        width: 800,
        height: 600,
        alt: "Loaves on the counter",
      },
    ]);
    expect(questionnaireAnswersSchema.safeParse(sent).success).toBe(true);
  });

  it("removes a photo from the answers only, says so, and moves focus to the add button", async () => {
    const host = fakeHost();
    atProof(host);
    await choose(picture());
    await choose(picture());
    click("Remove Photo 1");
    expect(photosGroup().textContent).toContain(P.removed(1));
    expect(screen.queryByLabelText(new RegExp(`^${P.alt(2)}`))).toBeNull();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Add Photo" }),
    );
    // Nothing was asked of the server: there is no delete in the host.
    expect(Object.keys(host).sort()).toEqual(
      ["makeIcon", "prepare", "readImage", "send", "verify"].sort(),
    );
    expect(host.prepare).toHaveBeenCalledTimes(2);
    expect(host.verify).toHaveBeenCalledTimes(2);
  });

  it("stops at the limit of photos and says so", async () => {
    atProof(fakeHost());
    for (let i = 0; i < QUESTIONNAIRE_LIMITS.photos; i += 1) {
      await choose(picture());
    }
    const add = screen.getByRole("button", { name: "Add Photo" });
    expect((add as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText(P.limit(QUESTIONNAIRE_LIMITS.photos))).toBeTruthy();
  });

  it.each([
    ["a GIF", picture("image/gif"), PHOTO_FAILURES.type],
    ["an empty file", picture("image/png", 0), PHOTO_FAILURES.empty],
    [
      "a file over 5 MB",
      picture("image/png", 5 * MB + 1),
      PHOTO_FAILURES["too-large"](5 * MB),
    ],
  ])(
    "refuses %s in words, without calling the server",
    async (_l, file, words) => {
      const host = fakeHost();
      atProof(host);
      await choose(file);
      expect(screen.getByRole("alert").textContent).toBe(words);
      expect(host.prepare).not.toHaveBeenCalled();
      expect(screen.queryByLabelText(new RegExp(`^${P.alt(1)}`))).toBeNull();
    },
  );

  it("says why the server refused, and keeps no photo", async () => {
    const host = fakeHost({
      prepare: vi.fn(async () => ({
        ok: false as const,
        reason: "limit" as const,
      })),
    });
    atProof(host);
    await choose(picture());
    expect(screen.getByRole("alert").textContent).toBe(PHOTO_FAILURES.limit);
    expect(PHOTO_FAILURES.limit).toMatch(/ask the team/i);
    expect(host.send).not.toHaveBeenCalled();
  });

  it("keeps no photo when the read-back refuses the stored file", async () => {
    const host = fakeHost({
      verify: vi.fn(async () => ({ ok: false as const, reason: "content" })),
    });
    atProof(host);
    await choose(picture());
    expect(screen.getByRole("alert").textContent).toBe(PHOTO_FAILURES.content);
    expect(screen.queryByLabelText(new RegExp(`^${P.alt(1)}`))).toBeNull();
  });

  it("starts from saved photos", () => {
    const saved = {
      ...bakery,
      proof: {
        photos: [
          {
            url: "https://media.example/a.png",
            width: 10,
            height: 10,
            alt: "Saved description",
          },
        ],
      },
    };
    atProof(fakeHost(), saved);
    expect(
      (screen.getByLabelText(new RegExp(`^${P.alt(1)}`)) as HTMLInputElement)
        .value,
    ).toBe("Saved description");
  });

  it("has no accessibility violations, with photos and with an error", async () => {
    const { container } = atProof(fakeHost());
    await choose(picture());
    await expectNoA11yViolations(container, { page: true });
    next();
    await expectNoA11yViolations(container, { page: true });
  });
});
