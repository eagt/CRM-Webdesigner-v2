import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { expectNoModuleClasses } from "./shadcn";

// UI5.1: the helper must see a CSS-module class (`_<name>_<hash>` in Vitest),
// must let a kept layout class through by name, and must not mistake a
// Tailwind class for a module class. (UI4.7c: it used to read the module
// files, which are deleted; the check is now by the shape of the class.)

describe("expectNoModuleClasses", () => {
  it("fails when a CSS-module class is on the page", () => {
    const { container } = render(
      <div className="grid">
        <span className="_frame_1a2b3">x</span>
      </div>,
    );
    expect(() => expectNoModuleClasses(container)).toThrow();
  });

  it("lets a kept class through when it is named", () => {
    const { container } = render(<span className="_shell_1a2b3">x</span>);
    expect(() => expectNoModuleClasses(container, ["shell"])).not.toThrow();
    expect(() => expectNoModuleClasses(container, ["other"])).toThrow();
  });

  it("passes when only other classes are on the page", () => {
    const { container } = render(
      <span className="grid gap-2 text-sm [&_svg]:size-4 frame_other">x</span>,
    );
    expect(() => expectNoModuleClasses(container)).not.toThrow();
  });
});
