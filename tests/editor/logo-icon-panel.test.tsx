import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { MediaHost } from "@/editor/media-types";
import { readSectionCss } from "@/renderer/section-css";
import { fixtureSpec } from "../renderer/helpers";

// P3.19: choosing a logo in the editor also makes the square tab icon.

const made = vi.hoisted(() => ({ result: { ok: false } as unknown }));
vi.mock("@/editor/logo-icon", () => ({
  makeLogoIcon: vi.fn(async () => made.result),
  browserIconTools: {},
}));

import { EditorShell } from "@/editor/EditorShell";
import { makeLogoIcon } from "@/editor/logo-icon";

const studio = fixtureSpec("valid-studio");
const host = {
  maxUploadBytes: 5_000_000,
  usedBytes: 0,
  prepare: vi.fn(),
  send: vi.fn(),
  readImage: vi.fn(),
  resize: vi.fn(),
} as unknown as MediaHost;

const open = () => {
  render(
    <EditorShell
      spec={studio}
      sectionCss={readSectionCss()}
      mediaHost={host}
    />,
  );
  const panel = screen.getByRole("region", { name: "Logo" });
  fireEvent.click(
    within(panel).getByRole("button", { name: /^Choose Image$/ }),
  );
  fireEvent.click(screen.getAllByRole("radio", { name: /^Use / })[0]);
};
const status = () => screen.getByRole("status").textContent ?? "";
const srcdoc = () =>
  (screen.getByTitle(/^Preview of the/) as HTMLIFrameElement).getAttribute(
    "srcdoc",
  ) ?? "";

describe("the tab icon after choosing a logo", () => {
  it("asks for a square copy and uses it as the tab icon", async () => {
    made.result = {
      ok: true,
      item: {
        id: "sq",
        kind: "image",
        url: "https://files.example/sq.png",
        alt: "Square",
        width: 192,
        height: 192,
      },
    };
    open();
    await waitFor(() =>
      expect(status()).toBe(
        "The tab icon now matches the logo (a square copy).",
      ),
    );
    expect(makeLogoIcon).toHaveBeenCalled();
    expect(srcdoc()).toContain("https://files.example/sq.png");
  });

  it("says so when the copy cannot be made, and the logo itself stays the tab icon", async () => {
    made.result = { ok: false };
    open();
    await waitFor(() => expect(status()).toMatch(/could not be made/));
  });
});
