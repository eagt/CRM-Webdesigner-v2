import { describe, expect, it } from "vitest";
import { findButtonLabels, scanSource } from "../helpers/button-labels";
import { titleCaseFix } from "@/editor/title-case";

// Every button, and every link made to look like one, reads in Title Case
// (CLAUDE.md, "Coding rules"). Labels come from the string tables, so the
// scan resolves them against the real modules.

// Strings the scan reads through an unknown key (`UI.device[id]`) that are not
// button labels: the name of the device group.
const NOT_BUTTONS = new Set(["Preview size", "fits the pane"]);

// Labels the owner chose to write in their own case, one by one (the rule
// stays as it is for every other label).
const OWNER_WORDING = new Set([
  // Owner, 2026-12-19: "Approve this Version", with "this" in lowercase.
  "Approve this Version",
]);

describe("button labels", () => {
  const { labels } = findButtonLabels();

  it("finds the buttons it should", () => {
    expect(labels.length).toBeGreaterThan(80);
    expect(labels.map((l) => l.label.toLowerCase())).toContain("sign in");
  });

  it("are all in Title Case", () => {
    const wrong = labels
      .map((l) => ({ ...l, fix: titleCaseFix(l.label) }))
      .filter(
        (l) =>
          l.fix !== null &&
          !NOT_BUTTONS.has(l.label) &&
          !OWNER_WORDING.has(l.label),
      )
      .map((l) => `${l.file}:${l.line}  "${l.label}" -> "${l.fix}"`);
    expect(wrong).toEqual([]);
  });
});

describe("button scan sees the shadcn components", () => {
  const scan = (jsx: string) =>
    scanSource(
      "app/fixture.tsx",
      `export const X = () => (${jsx});`,
    ).labels.map((l) => l.label);

  it.each([
    ["Button", `<Button>Save changes</Button>`],
    ["DropdownMenuItem", `<DropdownMenuItem>Sign out</DropdownMenuItem>`],
    [
      "DropdownMenuTrigger",
      `<DropdownMenuTrigger>Open menu</DropdownMenuTrigger>`,
    ],
    ["TabsTrigger", `<TabsTrigger value="a">First tab</TabsTrigger>`],
    ["DialogTrigger", `<DialogTrigger>Open dialog</DialogTrigger>`],
    ["SidebarMenuButton", `<SidebarMenuButton>All sites</SidebarMenuButton>`],
    [
      "render Button",
      `<TooltipTrigger render={<Button variant="outline" />}>Hover me</TooltipTrigger>`,
    ],
    [
      "render link-button",
      `<DropdownMenuItem render={<a href="#x" className="button" />}>Go home</DropdownMenuItem>`,
    ],
    [
      "icon-only aria-label",
      `<Button size="icon" aria-label="close it">x</Button>`,
    ],
  ])("reads %s", (_name, jsx) => {
    const found = scan(jsx);
    expect(found.length).toBeGreaterThan(0);
    expect(found.some((l) => titleCaseFix(l) !== null)).toBe(true);
  });

  it("leaves non-button components alone", () => {
    expect(scan(`<Badge>sentence case</Badge>`)).toEqual([]);
  });

  it("accepts a Title Case Button", () => {
    expect(scan(`<Button>Save Changes</Button>`)).toEqual(["Save Changes"]);
  });
});
