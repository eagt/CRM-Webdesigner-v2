import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { PublishPanel, type PublishPanelProps } from "@/editor/PublishPanel";
import type { SaveHost, SaveRequest } from "@/editor/save-types";
import { UI } from "@/editor/strings";
import { readSectionCss } from "@/renderer/section-css";
import type { PublishFinding, SiteSpec } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import { expectNoModuleClasses } from "../helpers/shadcn";
import { fixtureSpec } from "../renderer/helpers";

// P11.1: the publish panel. Findings come in as data; the buttons say why they
// cannot be used; the server is the wall (tests/crm/save-permission.test.ts).

const P = UI.publish;
const block: PublishFinding = {
  code: "placeholder",
  severity: "block",
  where: "Home",
  detail: "Your main heading",
};
const warn: PublishFinding = {
  code: "privacy",
  severity: "warn",
  where: "Studio",
  detail: "",
};

const base: PublishPanelProps = {
  liveVersion: null,
  editingVersion: 3,
  findings: [],
  canPublish: true,
  unsaved: false,
  busy: false,
  message: null,
  onPublish: vi.fn(),
  onUnpublish: vi.fn(),
};
const show = (props: Partial<PublishPanelProps> = {}) =>
  render(<PublishPanel {...base} {...props} />);
const button = (name: string) => screen.getByRole("button", { name });

describe("PublishPanel", () => {
  it("says nothing is live and offers Publish This Version", () => {
    const { container } = show();
    expect(screen.getByRole("group", { name: P.heading })).toBeTruthy();
    expect(screen.getByText(P.live(null, 3))).toBeTruthy();
    expect(button(P.publish).getAttribute("aria-disabled")).not.toBe("true");
    expect(screen.queryByRole("button", { name: P.unpublish })).toBeNull();
    expectNoModuleClasses(container);
  });

  it("says which version is live and which is being edited, and offers both buttons", () => {
    const onPublish = vi.fn();
    show({ liveVersion: 2, editingVersion: 5, onPublish });
    expect(screen.getByText("Live: Version 2, editing Version 5")).toBeTruthy();
    expect(button(P.publish).getAttribute("aria-disabled")).not.toBe("true");
    fireEvent.click(button(P.publish));
    expect(onPublish).toHaveBeenCalledTimes(1);
    fireEvent.click(button(P.unpublish));
    expect(base.onUnpublish).toHaveBeenCalled();
  });

  it("when the edited version is the live one, shows only the live line and Unpublish Site", () => {
    const { container } = show({
      liveVersion: 4,
      editingVersion: 4,
      findings: [block, warn],
    });
    expect(screen.getByText("Live: Version 4")).toBeTruthy();
    expect(screen.queryByRole("button", { name: P.publish })).toBeNull();
    expect(button(P.unpublish)).toBeTruthy();
    expect(screen.queryByRole("list")).toBeNull();
    // Heading, the live line and the button: nothing else.
    expect(container.querySelectorAll("p")).toHaveLength(2);
  });

  it("says nothing about a success: the live line is the result", () => {
    show({ liveVersion: 4, editingVersion: 4, message: null });
    expect(screen.queryByText(/^Published\./)).toBeNull();
  });

  it("publishes on click", () => {
    const onPublish = vi.fn();
    show({ onPublish });
    fireEvent.click(button(P.publish));
    expect(onPublish).toHaveBeenCalledTimes(1);
  });

  it("a blocker holds back Publish This Version but never Unpublish Site", () => {
    const onUnpublish = vi.fn();
    show({
      liveVersion: 1,
      editingVersion: 2,
      findings: [block],
      onUnpublish,
    });
    expect(button(P.publish).getAttribute("aria-disabled")).toBe("true");
    expect(button(P.unpublish).getAttribute("aria-disabled")).not.toBe("true");
    fireEvent.click(button(P.unpublish));
    expect(onUnpublish).toHaveBeenCalledTimes(1);
  });

  it("lists blockers apart from warnings, and does not publish past a blocker", () => {
    const onPublish = vi.fn();
    show({ findings: [block, warn], onPublish });
    const blockers = screen.getByRole("list", { name: P.blockersHeading });
    expect(within(blockers).getAllByRole("listitem")).toHaveLength(1);
    expect(blockers.textContent).toContain("Your main heading");
    const warnings = screen.getByRole("list", { name: P.warningsHeading });
    expect(warnings.textContent).toContain(P.finding(warn));
    const publish = button(P.publish);
    expect(publish.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText(P.blocked(1))).toBeTruthy();
    fireEvent.click(publish);
    expect(onPublish).not.toHaveBeenCalled();
  });

  it("publishes past a warning", () => {
    const onPublish = vi.fn();
    show({ findings: [warn], onPublish });
    fireEvent.click(button(P.publish));
    expect(onPublish).toHaveBeenCalledTimes(1);
  });

  it("asks for a save first when there are unsaved changes", () => {
    const onPublish = vi.fn();
    show({ unsaved: true, onPublish });
    expect(button(P.publish).getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText(P.saveFirst)).toBeTruthy();
    fireEvent.click(button(P.publish));
    expect(onPublish).not.toHaveBeenCalled();
  });

  it("says why when this person may not publish, and never calls out", () => {
    const onPublish = vi.fn();
    show({ canPublish: false, onPublish });
    expect(button(P.publish).getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText(P.noRight)).toBeTruthy();
    fireEvent.click(button(P.publish));
    expect(onPublish).not.toHaveBeenCalled();
  });

  it("shows the result of the last action as words", () => {
    show({ message: { kind: "problem", text: "Not published: x" } });
    expect(screen.getByText("Not published: x")).toBeTruthy();
  });

  it("has no accessibility violations", async () => {
    const { container } = show({ findings: [block, warn] });
    await expectNoA11yViolations(container);
  });
});

describe("publishing from the editor", () => {
  const sectionCss = readSectionCss();
  const clean = () => {
    const spec = structuredClone(fixtureSpec("valid-small")) as SiteSpec;
    return spec;
  };
  const outcome = (publishedVersion: number | null) => ({
    ok: true as const,
    publishedVersion,
  });
  const host = (extra: Partial<SaveHost> = {}): SaveHost => ({
    siteId: clean().meta.id,
    version: 3,
    save: vi.fn(),
    drafts: null,
    publishedVersion: null,
    ...extra,
  });

  it("publishes the version being edited through the host, writes no version, and then says it is live", async () => {
    const save = vi.fn();
    const publish = vi.fn(async () => outcome(3));
    render(
      <EditorShell
        spec={clean()}
        sectionCss={sectionCss}
        saveHost={host({ save, publish })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: P.publish }));
    await waitFor(() => expect(publish).toHaveBeenCalledWith({ version: 3 }));
    await screen.findByRole("button", { name: P.unpublish });
    expect(screen.getByText("Live: Version 3")).toBeTruthy();
    expect(screen.queryByRole("button", { name: P.publish })).toBeNull();
    expect(screen.queryByText(/^Published\./)).toBeNull();
    expect(save).not.toHaveBeenCalled();
  });

  it("shows a live version older than the one being edited, and unpublishes through the host", async () => {
    const save = vi.fn();
    const unpublish = vi.fn(async () => outcome(null));
    render(
      <EditorShell
        spec={clean()}
        sectionCss={sectionCss}
        saveHost={host({ save, publishedVersion: 2, unpublish })}
      />,
    );
    expect(screen.getByText("Live: Version 2, editing Version 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: P.unpublish }));
    await waitFor(() => expect(unpublish).toHaveBeenCalledTimes(1));
    await screen.findByText(P.live(null, 3));
    expect(save).not.toHaveBeenCalled();
  });

  it("saving a newer version does not change what is live", async () => {
    const save = vi.fn(async (r: SaveRequest) => ({
      ok: true as const,
      version: r.baseVersion + 1,
    }));
    render(
      <EditorShell
        spec={clean()}
        sectionCss={sectionCss}
        saveHost={host({ save, publishedVersion: 3 })}
      />,
    );
    expect(screen.getByText("Live: Version 3")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add About" }));
    fireEvent.change(
      screen.getByRole("textbox", { name: UI.save.summaryLabel }),
      { target: { value: "Added an about section" } },
    );
    fireEvent.click(screen.getByRole("button", { name: UI.save.saveVersion }));
    await screen.findByText("Live: Version 3, editing Version 4");
  });

  it("does not call the host while a blocker stands", () => {
    const spec = clean();
    spec.design.tokens.colors.text = "#eeeeee";
    const publish = vi.fn();
    render(
      <EditorShell
        spec={spec}
        sectionCss={sectionCss}
        saveHost={host({ publish })}
      />,
    );
    const button = screen.getByRole("button", { name: P.publish });
    expect(button.getAttribute("aria-disabled")).toBe("true");
    fireEvent.click(button);
    expect(publish).not.toHaveBeenCalled();
  });

  it("says in words when the server refuses, and changes nothing on screen", async () => {
    const publish = vi.fn(async () => ({
      ok: false as const,
      reason: "not-allowed" as const,
      denied: ["not_ready" as const],
    }));
    render(
      <EditorShell
        spec={clean()}
        sectionCss={sectionCss}
        saveHost={host({ publish })}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: P.publish }));
    await screen.findByText(P.refused(["not_ready"]));
    expect(screen.getByText(P.live(null, 3))).toBeTruthy();
  });

  it("compares the approved version with the version being published", async () => {
    const review = vi.fn(async () => ({
      ok: true as const,
      approvedVersion: 1,
      changesRequested: false,
    }));
    render(
      <EditorShell
        spec={clean()}
        sectionCss={sectionCss}
        saveHost={host({ review })}
      />,
    );
    const warnings = await screen.findByRole("list", {
      name: P.warningsHeading,
    });
    expect(warnings.textContent).toContain("approved version is 1");
    expect(review).toHaveBeenCalledWith({ version: 3 });
  });

  it("shows no publish panel without a host that can save", () => {
    render(<EditorShell spec={clean()} sectionCss={sectionCss} />);
    expect(screen.queryByRole("group", { name: P.heading })).toBeNull();
  });

  it("shows no publish panel to someone who cannot edit", () => {
    render(
      <EditorShell
        spec={clean()}
        sectionCss={sectionCss}
        saveHost={host()}
        rights={{
          readOnly: "client",
          design: false,
          addReorder: false,
          delete: false,
          restore: false,
          publish: false,
          siteWide: false,
          sections: [],
        }}
      />,
    );
    expect(screen.queryByRole("group", { name: P.heading })).toBeNull();
  });
});
