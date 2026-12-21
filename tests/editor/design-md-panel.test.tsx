import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { expect, it } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { readSectionCss } from "@/renderer/section-css";
import { fixtureSpec } from "../renderer/helpers";
import { expectNoA11yViolations } from "../helpers/axe";

it("reports an uploaded file before applying it and allows undo", async () => {
  render(
    <EditorShell
      spec={fixtureSpec("valid-restaurant")}
      sectionCss={readSectionCss()}
    />,
  );
  const panel = screen.getByRole("region", { name: "Import Styles" });
  const preview = screen.getByTitle(/^Preview of the/) as HTMLIFrameElement;
  const before = preview.getAttribute("srcdoc");
  const file = new File(
    [
      "## Colours\n- Primary: #ffff00\n## Fonts\n- Body: Evil Font\n## Spacing\n- Gap: 19px\n## Guidelines\n- <img src=x onerror=alert(1)>",
    ],
    "DESIGN.md",
    { type: "text/markdown" },
  );
  fireEvent.change(within(panel).getByLabelText("Choose DESIGN.md"), {
    target: { files: [file] },
  });
  await waitFor(() => expect(within(panel).getByText("Adjusted")).toBeTruthy());
  expect(within(panel).getByText("Ignored")).toBeTruthy();
  expect(within(panel).getByText(/spacing.gap: 19px/).textContent).toContain(
    "16px",
  );
  expect(
    within(panel).getByText(/fonts.body: Evil Font/).textContent,
  ).toContain("unlisted font");
  expect(panel.querySelector("img")).toBeNull();
  await expectNoA11yViolations(panel);
  fireEvent.click(
    within(panel).getByRole("button", { name: "Apply DESIGN.md" }),
  );
  expect(preview.getAttribute("srcdoc")).not.toBe(before);
  expect(
    screen
      .getByRole("button", { name: "Undo Last Change" })
      .getAttribute("aria-disabled"),
  ).toBe("false");
  fireEvent.click(screen.getByRole("button", { name: "Undo Last Change" }));
  expect(preview.getAttribute("srcdoc")).toBe(before);
});

it("rejects an oversized file and clears a previous report", async () => {
  render(
    <EditorShell
      spec={fixtureSpec("valid-restaurant")}
      sectionCss={readSectionCss()}
    />,
  );
  const panel = screen.getByRole("region", { name: "Import Styles" });
  const input = within(panel).getByLabelText("Choose DESIGN.md");
  fireEvent.change(input, {
    target: { files: [new File(["## Fonts\nBody: Inter"], "DESIGN.md")] },
  });
  await waitFor(() => expect(within(panel).getByText("Applied")).toBeTruthy());
  fireEvent.change(input, {
    target: { files: [new File(["x".repeat(65537)], "large.md")] },
  });
  expect(within(panel).getByRole("alert")).toBeTruthy();
  expect(
    within(panel).queryByRole("button", { name: "Apply DESIGN.md" }),
  ).toBeNull();
});

it("saves the applied design as a new version", async () => {
  const spec = fixtureSpec("valid-restaurant");
  const calls: import("@/editor/save-types").SaveRequest[] = [];
  render(
    <EditorShell
      spec={spec}
      sectionCss={readSectionCss()}
      saveHost={{
        siteId: spec.meta.id,
        version: 3,
        drafts: null,
        save: async (request) => {
          calls.push(request);
          return { ok: true, version: 4 };
        },
      }}
    />,
  );
  const panel = screen.getByRole("region", { name: "Import Styles" });
  fireEvent.change(within(panel).getByLabelText("Choose DESIGN.md"), {
    target: {
      files: [
        new File(
          ["## Fonts\nBody: Inter\n## Guidelines\n- Keep it simple."],
          "DESIGN.md",
        ),
      ],
    },
  });
  await waitFor(() =>
    expect(
      within(panel).getByRole("button", { name: "Apply DESIGN.md" }),
    ).toBeTruthy(),
  );
  expect(calls).toHaveLength(0);
  fireEvent.click(
    within(panel).getByRole("button", { name: "Apply DESIGN.md" }),
  );
  expect(calls).toHaveLength(0);
  fireEvent.change(
    screen.getByRole("textbox", {
      name: "What changed (optional, up to 500 characters)",
    }),
    {
      target: { value: "Apply design" },
    },
  );
  fireEvent.click(screen.getByRole("button", { name: "Save Version" }));
  await waitFor(() => expect(calls).toHaveLength(1));
  expect(calls[0]!.baseVersion).toBe(3);
  expect(calls[0]!.spec.design.tokens.fonts.body.family).toBe("Inter");
  expect(calls[0]!.spec.design.designMd).toMatchObject({
    guidelines: ["Keep it simple."],
  });
  expect(calls[0]!.spec.pages).toEqual(spec.pages);
});
