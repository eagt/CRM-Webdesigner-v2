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
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// P3.19: the Logo panel in the editor, as a person uses it.

const sectionCss = readSectionCss();
const studio = fixtureSpec("valid-studio");
const shell = () =>
  render(<EditorShell spec={studio} sectionCss={sectionCss} />);
const panel = () => screen.getByRole("region", { name: "Logo" });
const status = () => screen.getByRole("status").textContent ?? "";
const srcdoc = () =>
  (screen.getByTitle(/^Preview of the/) as HTMLIFrameElement).getAttribute(
    "srcdoc",
  ) ?? "";

function chooseLogo() {
  fireEvent.click(
    within(panel()).getByRole("button", { name: /^Choose Image$/ }),
  );
  fireEvent.click(screen.getAllByRole("radio", { name: /^Use / })[0]);
}

describe("logo panel", () => {
  it("is the first panel on the left, before the pages", () => {
    shell();
    const pages = screen.getByRole("navigation", { name: "Pages" });
    expect(
      panel().compareDocumentPosition(pages) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("starts with none chosen and shows no style controls", () => {
    shell();
    expect(within(panel()).getByText("None chosen")).toBeTruthy();
    expect(within(panel()).queryByLabelText("Logo size")).toBeNull();
    expect(
      within(panel()).queryByRole("button", { name: "Remove Logo" }),
    ).toBeNull();
  });

  it("chooses an image from the library: the preview header shows it", () => {
    shell();
    chooseLogo();
    expect(status()).toMatch(/ chosen for Logo/);
    expect(srcdoc()).toContain('<img class="site-header__logo');
  });

  it("sets the background colour and size, and the preview follows", () => {
    shell();
    chooseLogo();
    fireEvent.change(within(panel()).getByLabelText("Logo background colour"), {
      target: { value: "#ffcc00" },
    });
    fireEvent.change(within(panel()).getByLabelText("Logo size"), {
      target: { value: "lg" },
    });
    const html = srcdoc();
    expect(html).toContain("--logo-background:#ffcc00");
    expect(html).toContain("site-header__logo--lg");
    expect(status()).toBe("Logo size changed.");
  });

  it("names a bad colour and keeps the last good one", () => {
    shell();
    chooseLogo();
    fireEvent.change(within(panel()).getByLabelText("Logo background colour"), {
      target: { value: "#12" },
    });
    expect(within(panel()).getByRole("alert").textContent).toMatch(
      /hex colour/,
    );
    expect(srcdoc()).not.toContain("--logo-background:");
  });

  it("Remove Logo takes the logo out of the header and says the file stays", () => {
    shell();
    chooseLogo();
    fireEvent.click(
      within(panel()).getByRole("button", { name: "Remove Logo" }),
    );
    expect(status()).toBe("Logo removed. The file stays in the library.");
    expect(srcdoc()).not.toContain('<img class="site-header__logo');
    expect(within(panel()).getByText("None chosen")).toBeTruthy();
  });

  it("has no accessibility violations, empty or with a logo", async () => {
    const { container } = shell();
    await expectNoA11yViolations(container, { page: true, iframes: false });
    chooseLogo();
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("offers the small footer logo only once there is a logo, off by default", () => {
    shell();
    expect(
      within(panel()).queryByRole("checkbox", {
        name: "Show a small logo in the footer",
      }),
    ).toBeNull();
    chooseLogo();
    const box = within(panel()).getByRole("checkbox", {
      name: "Show a small logo in the footer",
    }) as HTMLInputElement;
    expect(box.checked).toBe(false);
  });

  it("puts the same logo in the footer when ticked, and takes it out when cleared", () => {
    shell();
    chooseLogo();
    const box = () =>
      within(panel()).getByRole("checkbox", {
        name: "Show a small logo in the footer",
      }) as HTMLInputElement;
    fireEvent.click(box());
    expect(box().checked).toBe(true);
    expect(status()).toBe("The logo now shows in the footer.");
    // The footer's logo is now the header's logo (the first library image the picker offers).
    const chosen = studio.mediaLibrary.find((m) => m.kind === "image")!;
    const footerImg = new DOMParser()
      .parseFromString(srcdoc(), "text/html")
      .querySelector(".footer__logo");
    expect(footerImg?.getAttribute("src")).toContain(
      (chosen as { url: string }).url.replace(/^https?:\/\/[^/]+/, ""),
    );
    fireEvent.click(box());
    expect(status()).toBe("The logo no longer shows in the footer.");
  });

  it("tells what file to use, before anything is chosen", () => {
    shell();
    expect(
      within(panel()).getByText(
        "Use a PNG or WebP with a transparent background.",
      ),
    ).toBeTruthy();
  });

  it("warns when the logo is a JPEG, and not for a PNG", () => {
    const withJpeg = JSON.parse(JSON.stringify(studio)) as typeof studio;
    withJpeg.mediaLibrary.push({
      id: "img_jpeg",
      kind: "image",
      url: "https://files.example/media/org/logo.JPG",
      alt: "Photo logo",
      width: 600,
      height: 200,
    });
    withJpeg.meta.logo = "img_jpeg";
    const { unmount } = render(
      <EditorShell spec={withJpeg} sectionCss={sectionCss} />,
    );
    expect(within(panel()).getByRole("note").textContent).toBe(
      "This logo is a JPEG, so it has no transparent background and shows as a box. Use a PNG or WebP, or set a background colour below.",
    );
    unmount();
    const withPng = JSON.parse(JSON.stringify(withJpeg)) as typeof studio;
    (
      withPng.mediaLibrary.find((m) => m.id === "img_jpeg") as { url: string }
    ).url = "https://files.example/media/org/logo.png";
    render(<EditorShell spec={withPng} sectionCss={sectionCss} />);
    expect(within(panel()).queryByRole("note")).toBeNull();
  });
});

describe("logo panel: one-step upload", () => {
  const host = (over: Partial<MediaHost> = {}): MediaHost => ({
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
    ...over,
  });
  const open = (h: MediaHost | null) =>
    render(<EditorShell spec={studio} sectionCss={sectionCss} mediaHost={h} />);
  const file = (name = "solart-gold-circle-S.png") =>
    new File([new Uint8Array(500)], name, { type: "image/png" });

  it("has an Upload Logo button; choosing a file uploads and uses it with the file name as alt text", async () => {
    open(host());
    expect(
      within(panel()).getByRole("button", { name: "Upload Logo" }),
    ).toBeTruthy();
    fireEvent.change(within(panel()).getByLabelText("Logo file"), {
      target: { files: [file()] },
    });
    await waitFor(() =>
      expect(srcdoc()).toContain(
        "https://cdn.test/orig-solart-gold-circle-S.png",
      ),
    );
    const doc = srcdoc();
    expect(doc).toContain("https://cdn.test/orig-solart-gold-circle-S.png");
    expect(
      within(panel()).getByText("Current: solart gold circle S"),
    ).toBeTruthy();
  });

  it("says why when the file is refused, and changes nothing", async () => {
    const h = host();
    open(h);
    const bad = new File(["x"], "logo.svg", { type: "image/svg+xml" });
    fireEvent.change(within(panel()).getByLabelText("Logo file"), {
      target: { files: [bad] },
    });
    await waitFor(() =>
      expect(within(panel()).getByRole("alert").textContent).toBe(
        "This type of file is not accepted.",
      ),
    );
    expect(h.prepare).not.toHaveBeenCalled();
    expect(within(panel()).getByText("None chosen")).toBeTruthy();
  });

  it("is not offered without an upload host, and the library still is", () => {
    open(null);
    expect(
      within(panel()).queryByRole("button", { name: "Upload Logo" }),
    ).toBeNull();
    expect(
      within(panel()).getByRole("button", { name: /^Choose Image$/ }),
    ).toBeTruthy();
  });
});
