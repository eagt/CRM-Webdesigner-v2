import { describe, expect, it } from "vitest";
import { DEFAULT_DEVICE, DEVICE_IDS, deviceWidth } from "@/editor/devices";
import { BREAKPOINTS, MIN_VIEWPORT } from "@/spec";

// P4.6: the device sizes. Frame widths, never a CSS scale, so the page's media
// queries answer them.

describe("device widths", () => {
  it("a phone is a real phone width, below the first breakpoint", () => {
    const phone = deviceWidth("phone") as number;
    expect(phone).toBeGreaterThanOrEqual(MIN_VIEWPORT);
    expect(phone).toBeLessThan(BREAKPOINTS.sm);
  });

  it("a tablet is exactly the md breakpoint, so it gets the tablet layout", () => {
    expect(deviceWidth("tablet")).toBe(BREAKPOINTS.md);
  });

  it("a desktop fills the pane (no fixed width) and is the default", () => {
    expect(deviceWidth("desktop")).toBeNull();
    expect(DEFAULT_DEVICE).toBe("desktop");
  });

  it("offers phone, tablet and desktop, in that order, with growing widths", () => {
    expect(DEVICE_IDS).toEqual(["phone", "tablet", "desktop"]);
    expect(deviceWidth("phone") as number).toBeLessThan(
      deviceWidth("tablet") as number,
    );
  });
});
