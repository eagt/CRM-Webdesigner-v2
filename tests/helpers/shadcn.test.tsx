import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import oldStyles from "@/editor/editor.module.css";
import { expectNoOldClasses } from "./shadcn";

// UI4.7c: a CSS module is a proxy in Vitest (`Object.values` of it is empty),
// so the helper used to find nothing and every check passed. It must see a
// class of the module, and must not mistake a Tailwind class for one.

describe("expectNoOldClasses", () => {
  it("fails when a class of the CSS module is on the page", () => {
    const { container } = render(
      <div className="grid">
        <span className={oldStyles.frame}>x</span>
      </div>,
    );
    expect(() => expectNoOldClasses(container, oldStyles)).toThrow();
  });

  it("fails for a class of a plain object module too", () => {
    const { container } = render(<span className="old_name">x</span>);
    expect(() => expectNoOldClasses(container, { name: "old_name" })).toThrow();
  });

  it("passes when only other classes are on the page", () => {
    const { container } = render(
      <span className="grid gap-2 text-sm _frame_other">x</span>,
    );
    expect(() => expectNoOldClasses(container, oldStyles)).not.toThrow();
  });
});
