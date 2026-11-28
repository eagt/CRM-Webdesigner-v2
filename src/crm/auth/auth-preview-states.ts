/**
 * The states the `/dev/auth/<state>` previews can show (P5.1). Kept out of
 * `AuthPreview.tsx` because a server component cannot read a value exported
 * by a client component.
 */
export const AUTH_PREVIEW_STATES = [
  "sign-in",
  "sign-in-refused",
  "set-password",
  "set-password-refused",
  "invite",
  "invite-link",
] as const;
export type AuthPreviewState = (typeof AUTH_PREVIEW_STATES)[number];
