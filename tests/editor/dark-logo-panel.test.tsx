import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { PrepareRequest } from "@/crm/media/uploads";
import type { MediaHost } from "@/editor/media-types";
import { EditorShell } from "@/editor/EditorShell";
import { UI } from "@/editor/strings";
import { titleCaseFix } from "@/editor/title-case";
import { addDarkTheme } from "@/editor/token-transforms";
import { readSectionCss } from "@/renderer/section-css";
import type { SiteSpec } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";
import { isChecked } from "../helpers/shadcn";

// P3.21: the "Logo Dark site" box in the Logo panel. Shown only on a site with
// a dark theme; unticked it is all there is; ticked, an upload button appears
// and the uploaded file is the header's logo in the dark theme.

const sectionCss = readSectionCss();
const studio = fixtureSpec("valid-studio");
const added = addDarkTheme(studio);
const withDark: SiteSpec = added.ok ? added.spec : studio;

const host = (): MediaHost => ({
  maxUploadBytes: 5_000_000,
  usedBytes: 0,
  prepare: vi.fn(async (r: PrepareRequest) => ({
    ok: true as const,
    limitBytes: 5_000_000,
    uploads: r.files.map((f) => ({
      path: "p",
      signedUrl: "https://signed.test/u",
      publicUrl: `https://cdn.test/${f.width ?? "orig"}-${f.name}`,
    })),
  })),
  send: vi.fn(async () => ({ ok: true })),
  readImage: vi.fn(async () => ({ width: 600, height: 200 })),
  resize: vi.fn(
    async (f: File, width: number) =>
      new File([new Uint8Array(width)], f.name, { type: "image/webp" }),
  ),
});

const open = (spec: SiteSpec, h: MediaHost | null = host()) =>
  render(<EditorShell spec={spec} sectionCss={sectionCss} mediaHost={h} />);
const panel = () => screen.getByRole("region", { name: "Logo" });
const box = () =>
  within(panel()).queryByRole("checkbox", {
    name: "Logo Dark site",
  });
const uploadDark = () =>
  within(panel()).queryByRole("button", { name: /Dark Logo$/ });
const status = () => screen.getByRole("status").textContent ?? "";
const srcdoc = () =>
  (screen.getByTitle(/^Preview of the/) as HTMLIFrameElement).getAttribute(
    "srcdoc",
  ) ?? "";
// The header's dark-logo picture (the class name alone is also in the stylesheet).
const DARK_IMG = /<img class="[^"]*site-header__logo--dark/;
const file = (name = "studio-north-white.png") =>
  new File([new Uint8Array(500)], name, { type: "image/png" });

async function uploadDarkFile(name?: string) {
  fireEvent.click(box()!);
  fireEvent.change(within(panel()).getByLabelText("Dark logo file"), {
    target: { files: [file(name)] },
  });
  await waitFor(() => expect(srcdoc()).toMatch(DARK_IMG));
}

describe("the Logo Dark site box", () => {
  it("is not shown on a site without a dark theme", () => {
    open(studio);
    expect(box()).toBeNull();
    expect(uploadDark()).toBeNull();
  });

  it("is shown, empty, on a site with a dark theme, and nothing else is", () => {
    open(withDark);
    expect(isChecked(box()!)).toBe(false);
    expect(uploadDark()).toBeNull();
    expect(within(panel()).queryByLabelText("Dark logo file")).toBeNull();
  });

  it("shows the upload button once ticked", () => {
    open(withDark);
    fireEvent.click(box()!);
    expect(isChecked(box()!)).toBe(true);
    expect(uploadDark()?.textContent).toBe("Upload Dark Logo");
  });

  it("uploads in one step: the file name is the alt text, and the preview header gets the dark logo", async () => {
    const h = host();
    open(withDark, h);
    await uploadDarkFile();
    expect(h.prepare).toHaveBeenCalledTimes(1);
    expect(srcdoc()).toContain(
      'class="site-header__logo site-header__logo--dark" src="https://cdn.test/orig-studio-north-white.png"',
    );
    expect(status()).toBe(UI.logo.darkUploaded("studio north white"));
    expect(
      within(panel()).getByText("Dark logo: studio north white"),
    ).toBeTruthy();
    expect(uploadDark()?.textContent).toBe("Upload New Dark Logo");
  });

  it("leaves the main logo and the tab icon as they were", async () => {
    open(withDark);
    await uploadDarkFile();
    expect(srcdoc()).not.toContain('rel="icon" href="https://cdn.test/');
  });

  it("unticking takes the dark logo out of the header; the file stays in the library", async () => {
    open(withDark);
    await uploadDarkFile();
    fireEvent.click(box()!);
    expect(isChecked(box()!)).toBe(false);
    expect(uploadDark()).toBeNull();
    expect(srcdoc()).not.toMatch(DARK_IMG);
    expect(status()).toBe(UI.logo.darkRemoved);
    // The file is still in the library, for the main logo's picker.
    fireEvent.click(
      within(panel()).getByRole("button", { name: /^Choose Image$/ }),
    );
    expect(
      screen.getByRole("radio", { name: "Use studio north white" }),
    ).toBeTruthy();
  });

  it("is ticked when the site already has a dark logo", () => {
    const image = withDark.mediaLibrary.find((m) => m.kind === "image")!;
    open({ ...withDark, meta: { ...withDark.meta, darkLogo: image.id } });
    expect(isChecked(box()!)).toBe(true);
    expect(uploadDark()?.textContent).toBe("Upload New Dark Logo");
  });

  it("says why when the file is refused, and changes nothing", async () => {
    const h = host();
    open(withDark, h);
    fireEvent.click(box()!);
    fireEvent.change(within(panel()).getByLabelText("Dark logo file"), {
      target: {
        files: [new File(["x"], "logo.svg", { type: "image/svg+xml" })],
      },
    });
    await waitFor(() =>
      expect(within(panel()).getByRole("alert").textContent).toBe(
        "This type of file is not accepted.",
      ),
    );
    expect(h.prepare).not.toHaveBeenCalled();
    expect(srcdoc()).not.toMatch(DARK_IMG);
  });

  it("has no accessibility violations, unticked, ticked and with a dark logo", async () => {
    const { container } = open(withDark);
    await expectNoA11yViolations(container, { page: true, iframes: false });
    fireEvent.click(box()!);
    await expectNoA11yViolations(container, { page: true, iframes: false });
    fireEvent.change(within(panel()).getByLabelText("Dark logo file"), {
      target: { files: [file()] },
    });
    await waitFor(() => expect(srcdoc()).toMatch(DARK_IMG));
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });
});

describe("the dark logo's button labels", () => {
  it("are in Title Case", () => {
    expect(UI.logo.darkUpload).toBe("Upload Dark Logo");
    expect(UI.logo.darkUploadReplace).toBe("Upload New Dark Logo");
    expect(titleCaseFix(UI.logo.darkUpload)).toBeNull();
    expect(titleCaseFix(UI.logo.darkUploadReplace)).toBeNull();
  });

  it("name the box in the owner's words", () => {
    expect(UI.logo.darkToggle).toBe("Logo Dark site");
  });
});
