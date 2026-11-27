import { BREAKPOINTS } from "@/spec";

/**
 * The device sizes of the preview (P4.6). View state only: a device choice is
 * never part of the spec and never touches the draft.
 *
 * The preview is a frame whose media queries answer the frame's own width, so a
 * device is a real frame width in px (never a CSS scale). `phone` is 390px (the
 * width the screenshots use, below the first breakpoint), `tablet` is the `md`
 * breakpoint exactly (the first width that gets the tablet layout), and
 * `desktop` has no fixed width: it fills the pane, as the preview always has.
 */
export const DEVICE_IDS = ["phone", "tablet", "desktop"] as const;
export type DeviceId = (typeof DEVICE_IDS)[number];

export const DEFAULT_DEVICE: DeviceId = "desktop";

const WIDTHS: Record<DeviceId, number | null> = {
  phone: 390,
  tablet: BREAKPOINTS.md,
  desktop: null,
};

/** The frame's width in px, or `null` when it fills the pane. */
export function deviceWidth(device: DeviceId): number | null {
  return WIDTHS[device];
}
