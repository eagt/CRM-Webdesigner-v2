import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import type { PrepareRequest } from "@/crm/media/uploads";
import type { MediaHost } from "@/editor/media-types";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";

// P4.4: the media picker as a person uses it, with the keyboard where it
// matters. A fake host stands in for storage and the browser's image code.

const sectionCss = readSectionCss();
const studio = fixtureSpec("valid-studio");
const MB = 1024 * 1024;

function fakeHost(overrides: Partial<MediaHost> = {}): MediaHost {
  return {
    maxUploadBytes: 5 * MB,
    usedBytes: 100 * MB,
    prepare: vi.fn(async (request: PrepareRequest) => ({
      ok: true as const,
      limitBytes: 5 * MB,
      uploads: request.files.map((f) => ({
        path: "org/x/y",
        signedUrl: "https://signed.test/u",
        publicUrl: `https://cdn.test/${f.width ?? "orig"}-${f.name}`,
      })),
    })),
    send: vi.fn(async () => ({ ok: true })),
    readImage: vi.fn(async () => ({ width: 1000, height: 500 })),
    resize: vi.fn(
      async (f, width) =>
        new File([new Uint8Array(width)], f.name, { type: "image/webp" }),
    ),
    ...overrides,
  };
}

const shell = (host: MediaHost | null = fakeHost()) =>
  render(
    <EditorShell spec={studio} sectionCss={sectionCss} mediaHost={host} />,
  );

const select = (row: number) =>
  within(screen.getByRole("region", { name: /^Sections on/ }))
    .getAllByRole("listitem")
    [row].querySelector("button")!;
const srcdoc = () =>
  (screen.getByTitle(/^Preview of the/) as HTMLIFrameElement).getAttribute(
    "srcdoc",
  ) ?? "";
const status = () => screen.getByRole("status").textContent ?? "";
const user = {
  type: async (el: HTMLElement, text: string) => {
    fireEvent.change(el, { target: { value: text } });
  },
  click: async (el: HTMLElement) => {
    fireEvent.click(el);
  },
  upload: async (el: HTMLElement, file: File) => {
    fireEvent.change(el, { target: { files: [file] } });
  },
};
const panel = (name: RegExp) => screen.getByRole("region", { name });

/** The About section's picture slot, opened. */
function openAbout() {
  const view = shell();
  fireEvent.click(select(1));
  const form = panel(/^Edit About/);
  const opener = within(form).getByRole("button", {
    name: "Replace Image or Video",
  });
  fireEvent.click(opener);
  return { ...view, form, opener };
}

/** The first picture slot of the Features section: it takes images only. */
function openImageOnly() {
  shell();
  fireEvent.click(select(2));
  fireEvent.click(
    within(panel(/^Edit Features/)).getAllByRole("button", {
      name: /^(Choose|Replace) Image$/,
    })[0],
  );
}

describe("opening and closing", () => {
  it("moves focus to the picker's heading, and back to the button on Escape", async () => {
    const { opener } = openAbout();
    const heading = screen.getByRole("heading", { name: /^Choose media for/ });
    expect(document.activeElement).toBe(heading);
    expect(opener.getAttribute("aria-expanded")).toBe("true");
    fireEvent.keyDown(heading, { key: "Escape" });
    await waitFor(() => expect(document.activeElement).toBe(opener));
    expect(
      screen.queryByRole("heading", { name: /^Choose media for/ }),
    ).toBeNull();
  });

  it("closes with the Close button and returns focus", async () => {
    const { opener } = openAbout();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("has no axe violations open, with its forms", async () => {
    const { container } = openAbout();
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });
});

describe("choosing from the library", () => {
  it("lists the library with a Use this column of radio buttons, and no Use buttons", () => {
    openAbout();
    expect(screen.getByText("Use this")).toBeTruthy();
    expect(screen.queryAllByRole("button", { name: /^Use / })).toHaveLength(0);
    expect(
      screen.getAllByRole("radio", { name: /^Use / }).length,
    ).toBeGreaterThan(0);
  });

  it("marks the item in use", () => {
    openAbout();
    const checked = screen
      .getAllByRole("radio", { name: /^Use / })
      .filter((r) => r.getAttribute("aria-checked") === "true");
    expect(checked).toHaveLength(1);
  });

  it("lists only the images for an image slot", () => {
    openImageOnly();
    expect(screen.getAllByRole("radio", { name: /^Use / }).length).toBe(
      studio.mediaLibrary.filter((m) => m.kind === "image").length,
    );
  });

  it("attaches the chosen item, changes the preview and closes", () => {
    openAbout();
    const use = screen.getAllByRole("radio", { name: /^Use / });
    const before = srcdoc();
    fireEvent.click(use[use.length - 1]);
    expect(status()).toMatch(/ chosen for /);
    expect(srcdoc()).not.toBe(before);
    expect(
      screen.queryByRole("heading", { name: /^Choose media for/ }),
    ).toBeNull();
  });

  it("offers images and videos for a visual that takes either", () => {
    shell();
    fireEvent.click(select(0));
    fireEvent.click(
      within(panel(/^Edit Top banner/)).getByRole("button", {
        name: "Replace Image or Video",
      }),
    );
    expect(screen.getAllByRole("radio", { name: /^Use / }).length).toBe(
      studio.mediaLibrary.length,
    );
  });
});

describe("uploading an image", () => {
  // Choosing the file is the whole step: it is uploaded and used at once,
  // with its file name as the alt text (changed later with Edit Details).
  const upload = async (file: File) => {
    await user.upload(screen.getByLabelText(/^File/), file);
  };
  const png = () =>
    new File([new Uint8Array(500)], "Shop Front.png", { type: "image/png" });

  it("asks for nothing but the file: no alt text field, no Upload and Use button", async () => {
    openAbout();
    expect(screen.getByLabelText(/^File/)).toBeTruthy();
    expect(screen.queryByRole("textbox", { name: /^Alt text/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Upload and Use" })).toBeNull();
    expect(
      screen.getByText(/Edit Details/, { selector: "p, span" }),
    ).toBeTruthy();
    await expectNoA11yViolations(document.body, { page: true, iframes: false });
  });

  it("has one file field and no Type of file choice, for a slot that takes images and videos", () => {
    shell();
    fireEvent.click(select(0));
    fireEvent.click(
      within(panel(/^Edit Top banner/)).getByRole("button", {
        name: "Replace Image or Video",
      }),
    );
    expect(screen.queryByRole("group", { name: "Type of file" })).toBeNull();
    expect(screen.queryByRole("radio", { name: "Video" })).toBeNull();
    const field = screen.getByLabelText(/^File/) as HTMLInputElement;
    expect(field.accept).toContain("image/png");
    expect(field.accept).toContain("video/mp4");
  });

  it("uploads an image chosen in a slot that also takes videos, at once", async () => {
    shell();
    fireEvent.click(select(0));
    fireEvent.click(
      within(panel(/^Edit Top banner/)).getByRole("button", {
        name: "Replace Image or Video",
      }),
    );
    await upload(png());
    await waitFor(() => expect(status()).toMatch(/ chosen for /));
    expect(srcdoc()).toContain('alt="Shop Front"');
  });

  it("asks only what a video needs when a video file is chosen: its title (from the name) and captions", async () => {
    shell();
    fireEvent.click(select(0));
    fireEvent.click(
      within(panel(/^Edit Top banner/)).getByRole("button", {
        name: "Replace Image or Video",
      }),
    );
    await upload(
      new File([new Uint8Array(500)], "studio-tour.mp4", { type: "video/mp4" }),
    );
    const title = screen
      .getAllByRole("textbox", { name: /^Video title/ })
      .at(0) as HTMLInputElement;
    expect(title.value).toBe("studio tour");
    expect(screen.getByRole("button", { name: "Upload and Use" })).toBeTruthy();
  });

  it("uses the file name as the alt text", async () => {
    openAbout();
    await upload(png());
    await waitFor(() => expect(status()).toMatch(/ chosen for /));
    expect(srcdoc()).toContain('alt="Shop Front"');
  });

  it("uploads, adds the item to the library and uses it, with its smaller copies", async () => {
    const host = fakeHost();
    shell(host);
    fireEvent.click(select(1));
    fireEvent.click(
      within(panel(/^Edit About/)).getByRole("button", {
        name: "Replace Image or Video",
      }),
    );
    await upload(png());
    await waitFor(() => expect(status()).toMatch(/ chosen for /));
    expect(host.send).toHaveBeenCalledTimes(3); // the original and two copies (1000px wide: 480 and 960)
    const doc = srcdoc();
    expect(doc).toContain(
      "https://cdn.test/orig-Shop Front.png".replace(/ /g, " "),
    );
    expect(doc).toContain('alt="Shop Front"');
    expect(doc).toMatch(/srcSet|srcset/);
    expect(document.activeElement?.textContent).toMatch(/Replace Image/);
  });

  it("shows a refusal from the server next to the file field", async () => {
    const host = fakeHost({
      prepare: async () => ({ ok: false, reason: "storage-full" }),
    });
    shell(host);
    fireEvent.click(select(1));
    fireEvent.click(
      within(panel(/^Edit About/)).getByRole("button", {
        name: "Replace Image or Video",
      }),
    );
    await upload(png());
    await waitFor(() =>
      expect(screen.getAllByText(/free storage is full/)[0]).toBeTruthy(),
    );
    expect(document.activeElement).toBe(screen.getByLabelText(/^File/));
  });

  it("refuses a file over the limit before anything is sent", async () => {
    const host = fakeHost({ maxUploadBytes: 100 });
    shell(host);
    fireEvent.click(select(1));
    fireEvent.click(
      within(panel(/^Edit About/)).getByRole("button", {
        name: "Replace Image or Video",
      }),
    );
    await upload(png());
    await waitFor(() =>
      expect(screen.getAllByText(/larger than/)[0]).toBeTruthy(),
    );
    expect(host.prepare).not.toHaveBeenCalled();
  });

  it("says uploads are unavailable without a host, and still offers the library", () => {
    shell(null);
    fireEvent.click(select(1));
    fireEvent.click(
      within(panel(/^Edit About/)).getByRole("button", {
        name: "Replace Image or Video",
      }),
    );
    expect(screen.getByText(/needs a signed-in session/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Upload and Use" })).toBeNull();
    expect(
      screen.getAllByRole("radio", { name: /^Use / }).length,
    ).toBeGreaterThan(0);
  });

  it("warns early when the free storage is nearly full", () => {
    shell(fakeHost({ usedBytes: 900 * MB }));
    fireEvent.click(select(1));
    fireEvent.click(
      within(panel(/^Edit About/)).getByRole("button", {
        name: "Replace Image or Video",
      }),
    );
    expect(screen.getByRole("note").textContent).toMatch(/88% full/);
  });
});

describe("adding a video", () => {
  const openHero = () => {
    shell();
    fireEvent.click(select(0));
    fireEvent.click(
      within(panel(/^Edit Top banner/)).getByRole("button", {
        name: "Replace Image or Video",
      }),
    );
  };

  it("takes a YouTube link, keeps only the id, and uses it", async () => {
    openHero();
    await user.type(
      screen.getByRole("textbox", { name: /^Video address/ }),
      "https://youtu.be/dQw4w9WgXcQ?si=zz",
    );
    await user.type(
      screen.getAllByRole("textbox", { name: /^Video title/ }).at(-1)!,
      "Studio tour",
    );
    await user.click(screen.getByRole("button", { name: "Add and Use" }));
    await waitFor(() => expect(status()).toMatch(/Studio tour chosen for/));
    const doc = srcdoc();
    expect(doc).toContain("youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(doc).not.toContain("si=zz");
  });

  it("explains what to enter for an address it cannot use, tied to the field", async () => {
    openHero();
    const address = screen.getByRole("textbox", { name: /^Video address/ });
    await user.type(address, "https://example.com/page");
    await user.click(screen.getByRole("button", { name: "Add and Use" }));
    expect(address.getAttribute("aria-invalid")).toBe("true");
    expect(screen.getByText(/ending in \.mp4 or \.webm/)).toBeTruthy();
    expect(document.activeElement).toBe(address);
  });

  it("asks for captions for a video file unless it has no sound", async () => {
    openHero();
    await user.type(
      screen.getByRole("textbox", { name: /^Video address/ }),
      "https://cdn.example/a.mp4",
    );
    await user.type(
      screen.getAllByRole("textbox", { name: /^Video title/ }).at(-1)!,
      "Clip",
    );
    await user.click(screen.getByRole("button", { name: "Add and Use" }));
    expect(screen.getByText(/Add a captions file, or tick/)).toBeTruthy();
    // Two "no sound" boxes can exist (upload form and link form); the link form's is last.
    await user.click(
      screen
        .getAllByRole("checkbox", { name: "This video has no sound" })
        .at(-1)!,
    );
    await user.click(screen.getByRole("button", { name: "Add and Use" }));
    await waitFor(() => expect(status()).toMatch(/Clip chosen for/));
  });

  it("only offers video links where a video fits", () => {
    openImageOnly();
    expect(
      screen.queryByRole("textbox", { name: /^Video address/ }),
    ).toBeNull();
  });
});

describe("details and removing", () => {
  it("edits the alt text of the chosen image, and refuses an empty one", async () => {
    shell();
    fireEvent.click(select(1));
    fireEvent.click(
      within(panel(/^Edit About/)).getByRole("button", {
        name: "Edit Details",
      }),
    );
    const alt = screen.getByRole("textbox", { name: /^Alt text/ });
    fireEvent.change(alt, { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Details" }));
    expect(alt.getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(alt, { target: { value: "A bright studio" } });
    fireEvent.click(screen.getByRole("button", { name: "Save Details" }));
    expect(status()).toMatch(/A bright studio details saved/);
    expect(srcdoc()).toContain('alt="A bright studio"');
  });

  it("removes the image from the section but keeps it in the library", () => {
    shell();
    fireEvent.click(select(1));
    const form = panel(/^Edit About/);
    fireEvent.click(
      within(form).getByRole("button", { name: "Remove from This Section" }),
    );
    expect(within(form).getByText("None chosen")).toBeTruthy();
    expect(
      within(form).getByRole("button", { name: "Choose Image or Video" }),
    ).toBeTruthy();
    fireEvent.click(
      within(form).getByRole("button", { name: "Choose Image or Video" }),
    );
    expect(screen.getAllByRole("radio", { name: /^Use / }).length).toBe(
      studio.mediaLibrary.length,
    );
  });
});
