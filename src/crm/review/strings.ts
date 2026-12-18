import type { Role } from "../auth/membership";
import type { FeedKind } from "./feed";
import type { CommentFailure } from "./comments";
import type { ReviewFailure, ReviewKind } from "./review-state";

/** Every word the review screens show (P6.2), in one place. */
export const REVIEW = {
  heading: "Comments",
  intro:
    "Click a place on the page, or choose a section, and say what you think. The team sees every comment.",
  aboutLabel: "What is your comment about?",
  wholeSite: "The whole site",
  bodyLabel: "Your comment",
  bodyHint: (max: number) => `Up to ${max} characters.`,
  send: "Send Comment",
  sending: "Sending…",
  pinned: "Pinned to a point on the section you clicked.",
  /** The review modes and Mark Up (X.25 Part B). */
  modes: {
    legend: "Review mode",
    ui: "Check UI",
    uiHint: "Click anything to leave a comment.",
    functionality: "Check Functionality",
    functionalityHint: "Buttons and links work, so you can look around.",
    notSent: "This is a preview, so nothing was sent",
    quoteTooLong: (max: number) =>
      `Select fewer words. A comment can quote up to ${max} characters.`,
  },
  markUp: "Mark Up",
  wholeSiteButton: "Comment on the Whole Site",
  commentOn: (what: string) => `Comment on ${what}`,
  removeWords: "Remove the Words",
  cancel: "Cancel",
  removePin: "Remove the Pin",
  sent: "Your comment is sent.",
  replyLabel: "Your reply",
  reply: "Reply",
  sendReply: "Send Reply",
  resolve: "Resolve",
  reopen: "Reopen",
  showOnPage: "Show on the Page",
  open: "Open",
  resolved: "Resolved",
  noComments: "No comments yet.",
  openHeading: "Open comments",
  resolvedHeading: (n: number) => `Resolved comments (${n})`,
  onVersion: (n: number) => `on version ${n}`,
  sectionGone: "a section that is no longer on the site",
  you: "you",
  replies: (n: number) => (n === 1 ? "1 reply" : `${n} replies`),
  pin: (n: number) => `Pin ${n}`,
  resolvedBy: (who: string) => `Resolved by ${who}`,
  failure: {
    invalid: "That comment could not be sent. Check it and try again.",
    not_found: "This project or site is no longer available to you.",
    failed: "That did not work. Try again.",
  } satisfies Record<CommentFailure, string>,
  notes: {
    heading: "Project notes",
    intro:
      "Notes about the project as a whole. Everyone on the project reads them, and a note cannot be changed afterwards.",
    label: "Your note",
    send: "Add Note",
    sending: "Adding…",
    added: "Your note is added.",
    none: "No notes yet.",
    failure: {
      invalid: "That note could not be added. Check it and try again.",
      not_found: "This project is no longer available to you.",
      failed: "That did not work. Try again.",
    },
  },
  feed: {
    heading: "Activity",
    intro: "What happened on this project, newest first.",
    none: "Nothing has happened yet.",
    onVersion: (v: number) => `version ${v}`,
    kind: {
      comment: "commented",
      reply: "replied to a comment",
      resolved: "resolved a comment",
      note: "added a note",
      review_requested: "asked for a review",
      approved: "approved the site",
      changes_requested: "asked for changes",
      version: "saved a new version",
    } satisfies Record<FeedKind, string>,
  },
  states: {
    heading: "Review",
    none: (v: number) => `No review has been asked for on version ${v}.`,
    requested: (v: number) => `Version ${v} is waiting for your review.`,
    approved: (v: number) => `Version ${v} is approved.`,
    changes: (v: number) =>
      `Changes were asked for on version ${v}. The team will make a new version.`,
    wait: "The team will ask you for a review when the site is ready.",
    notLatest: (shown: number, latest: number) =>
      `You are looking at version ${shown}. A review always belongs to the latest version, ${latest}.`,
    askLabel: "Note for the reviewer (optional)",
    ask: "Ask for a Review",
    approve: "Approve This Version",
    changesLabel: "What needs to change?",
    changesHint: "Required. The team reads this first.",
    changes_button: "Ask for Changes",
    sending: "Sending…",
    done: "Done.",
    history: "Review steps",
    noSteps: "No steps yet.",
    kind: {
      requested: "Review asked for",
      approved: "Approved",
      changes_requested: "Changes asked for",
    } satisfies Record<ReviewKind, string>,
    onVersion: (v: number) => `version ${v}`,
    failure: {
      invalid: "That could not be sent. Check it and try again.",
      not_found: "This project is no longer available to you.",
      not_allowed: "Only the team can ask for a review.",
      stale:
        "The site has a newer version now, so this review is out of date. Reload the page.",
      wrong_state:
        "Someone else already did this, or it is not the right moment. Reload the page.",
      failed: "That did not work. Try again.",
    } satisfies Record<ReviewFailure, string>,
  },
} as const;

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Administrator",
  team: "Team member",
  client: "Client",
};
