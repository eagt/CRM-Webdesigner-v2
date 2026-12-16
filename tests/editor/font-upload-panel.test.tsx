import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { FontUploadPanel } from "@/editor/FontUploadPanel";
import { fixtureSpec } from "../renderer/helpers";
import { expectNoA11yViolations } from "../helpers/axe";

afterEach(() => vi.unstubAllGlobals());

it("requires explicit licence confirmation before upload and is accessible", async () => {
  const upload = vi.fn();
  render(
    <FontUploadPanel
      spec={fixtureSpec("valid-small")}
      upload={upload}
      onSpec={() => {}}
      announce={() => {}}
    />,
  );
  const panel = screen.getByRole("region", { name: "Custom Font" });
  fireEvent.change(within(panel).getByLabelText("Font family"), {
    target: { value: "My Face" },
  });
  fireEvent.change(within(panel).getByLabelText("Licence note"), {
    target: { value: "Licensed for web" },
  });
  fireEvent.change(within(panel).getByLabelText("Choose WOFF2 file"), {
    target: {
      files: [new File(["test"], "test.woff2", { type: "font/woff2" })],
    },
  });
  fireEvent.click(within(panel).getByRole("button", { name: "Upload Font" }));
  expect(upload).not.toHaveBeenCalled();
  await expectNoA11yViolations(panel);
});

it("adds the uploaded file to one draft edit and can be undone", async () => {
  vi.stubGlobal(
    "FontFace",
    class {
      async load() {
        return this;
      }
    },
  );
  const { EditorShell } = await import("@/editor/EditorShell");
  const path =
    "org/11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/font.woff2";
  const url = `https://storage.example.invalid/storage/v1/object/public/media/${path}`;
  const upload = vi.fn(async () => ({
    path,
    url,
    licenceNote: "Licensed for web",
  }));
  render(
    <EditorShell
      spec={fixtureSpec("valid-small")}
      sectionCss={[]}
      fontUpload={upload}
    />,
  );
  const panel = screen.getByRole("region", { name: "Custom Font" });
  fireEvent.change(within(panel).getByLabelText("Font family"), {
    target: { value: "My Face" },
  });
  fireEvent.change(within(panel).getByLabelText("Licence note"), {
    target: { value: "Licensed for web" },
  });
  fireEvent.change(within(panel).getByLabelText("Choose WOFF2 file"), {
    target: { files: [new File(["test"], "test.woff2")] },
  });
  fireEvent.click(within(panel).getByRole("checkbox"));
  fireEvent.click(within(panel).getByRole("button", { name: "Upload Font" }));
  await waitFor(() =>
    expect(
      screen.getByTitle(/^Preview of the/).getAttribute("srcdoc"),
    ).toContain(url),
  );
  fireEvent.click(screen.getByRole("button", { name: "Undo Last Change" }));
  expect(
    screen.getByTitle(/^Preview of the/).getAttribute("srcdoc"),
  ).not.toContain(url);
});

it("does not replace a curated family with an uploaded face of the same name", () => {
  const upload = vi.fn();
  render(
    <FontUploadPanel
      spec={fixtureSpec("valid-small")}
      upload={upload}
      onSpec={() => {}}
      announce={() => {}}
    />,
  );
  const panel = screen.getByRole("region", { name: "Custom Font" });
  fireEvent.change(within(panel).getByLabelText("Font family"), {
    target: { value: "Inter" },
  });
  fireEvent.change(within(panel).getByLabelText("Licence note"), {
    target: { value: "Licensed" },
  });
  fireEvent.change(within(panel).getByLabelText("Choose WOFF2 file"), {
    target: { files: [new File(["test"], "test.woff2")] },
  });
  fireEvent.click(within(panel).getByRole("checkbox"));
  fireEvent.click(within(panel).getByRole("button", { name: "Upload Font" }));
  expect(upload).not.toHaveBeenCalled();
  expect(within(panel).getByRole("alert")).toBeTruthy();
});

it("refuses a font the browser cannot decode before sending it", async () => {
  vi.stubGlobal(
    "FontFace",
    class {
      load() {
        return Promise.reject(new Error("invalid font"));
      }
    },
  );
  try {
    const upload = vi.fn();
    render(
      <FontUploadPanel
        spec={fixtureSpec("valid-small")}
        upload={upload}
        onSpec={() => {}}
        announce={() => {}}
      />,
    );
    const panel = screen.getByRole("region", { name: "Custom Font" });
    fireEvent.change(within(panel).getByLabelText("Font family"), {
      target: { value: "My Face" },
    });
    fireEvent.change(within(panel).getByLabelText("Licence note"), {
      target: { value: "Licensed" },
    });
    fireEvent.change(within(panel).getByLabelText("Choose WOFF2 file"), {
      target: { files: [new File(["bad"], "bad.woff2")] },
    });
    fireEvent.click(within(panel).getByRole("checkbox"));
    fireEvent.click(within(panel).getByRole("button", { name: "Upload Font" }));
    await waitFor(() => expect(within(panel).getByRole("alert")).toBeTruthy());
    expect(upload).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllGlobals();
  }
});
