import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Visual } from "@/sections/shared/Visual";
import type { ImageMedia } from "@/spec";
import type { SectionContext } from "@/sections/types";

// P4.4: responsive images. An image with variants gets a srcset and sizes; one
// without is drawn exactly as before.

const context = { media: {} } as unknown as SectionContext;
const image: ImageMedia = {
  id: "i",
  kind: "image",
  url: "https://cdn.test/o.jpg",
  alt: "A shop",
  width: 2000,
  height: 1000,
};

describe("Visual (image)", () => {
  it("has no srcset or sizes without variants", () => {
    const { container } = render(<Visual item={image} context={context} />);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("srcset")).toBeNull();
    expect(img.getAttribute("sizes")).toBeNull();
    expect(img.getAttribute("src")).toBe(image.url);
  });

  it("lists the variants and the original, keeps src, alt and size", () => {
    const { container } = render(
      <Visual
        item={{
          ...image,
          variants: [
            { url: "https://cdn.test/480.webp", width: 480 },
            { url: "https://cdn.test/960.webp", width: 960 },
          ],
        }}
        context={context}
      />,
    );
    const img = container.querySelector("img")!;
    expect(img.getAttribute("srcset")).toBe(
      "https://cdn.test/480.webp 480w, https://cdn.test/960.webp 960w, https://cdn.test/o.jpg 2000w",
    );
    expect(img.getAttribute("sizes")).toBe("(min-width: 1200px) 1200px, 100vw");
    expect(img.getAttribute("src")).toBe(image.url);
    expect(img.getAttribute("alt")).toBe("A shop");
    expect(img.getAttribute("width")).toBe("2000");
  });
});
