import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { expectNoA11yViolations } from "./axe";

// Proves the axe wiring is live: it passes clean markup and fails bad markup.
describe("axe helper", () => {
  it("passes accessible markup", async () => {
    const { container } = render(<button type="button">Save changes</button>);
    await expectNoA11yViolations(container);
  });

  it("fails an image without alt text and names the rule", async () => {
    // eslint-disable-next-line @next/next/no-img-element, jsx-a11y/alt-text -- deliberately inaccessible markup
    const { container } = render(<img src="/x.png" />);
    await expect(expectNoA11yViolations(container)).rejects.toThrow(
      "image-alt",
    );
  });

  it("fails a button with no accessible name", async () => {
    const { container } = render(<button type="button" />);
    await expect(expectNoA11yViolations(container)).rejects.toThrow(
      "button-name",
    );
  });
});
