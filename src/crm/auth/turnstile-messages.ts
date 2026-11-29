/** What the sign-in form says about the Turnstile check (P5.11). Not in `actions.ts`: a "use server" file exports only async functions. */
export const CHECK_NOT_DONE =
  "Wait for the check that you are a person to finish, then sign in again.";
export const CHECK_FAILED =
  "The check that you are a person did not pass. Try again, or reload the page.";
export const CHECK_NOT_LOADED =
  "The check that you are a person could not load. Reload the page, or turn off a content blocker for this site.";
