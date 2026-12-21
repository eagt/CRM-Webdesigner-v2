import { describe, expect, it } from "vitest";
import { placeBox } from "@/crm/review/box-place";

// The frame sits 100px down and 10px right inside the preview area (all
// numbers are in the area's own coordinates). The box is 320 wide and about
// 280 tall.
const area = { width: 800, height: 1000 };
const frame = { left: 10, top: 100, bottom: 700 };

describe("placeBox", () => {
  it("opens just below the point", () => {
    expect(placeBox({ x: 50, y: 40 }, frame, area)).toEqual({
      left: 60,
      top: 148,
    });
  });

  it("keeps the box inside the area on the right", () => {
    expect(placeBox({ x: 700, y: 40 }, frame, area).left).toBe(480);
  });

  it("places the controls just below text at the bottom of the frame", () => {
    expect(placeBox({ x: 50, y: 580 }, frame, area).top).toBe(688);
  });

  it("keeps a wider box inside the area too", () => {
    expect(placeBox({ x: 700, y: 40 }, frame, area, 400).left).toBe(400);
  });
});
