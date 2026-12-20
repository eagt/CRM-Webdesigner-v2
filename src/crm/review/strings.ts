import type { Role } from "../auth/membership";
import type { FeedKind } from "./feed";
import type { CommentFailure } from "./comments";
import type { ReviewFailure, ReviewKind } from "./review-state";

/** Every word the review screens show (P6.2), in one place. */
export const REVIEW = {
  heading: "Comments",
  intro:
    "Highlight words on the page to comment on them, or choose a section and say what you think. The team sees every comment.",
  wholeSite: "The whole site",
  /** The header: the site name or logo, and the menu. On every page. */
  headerLabel: "The site header (name, logo and menu)",
  bodyLabel: "Your comment",
  send: "Send Comment",
  sending: "Sending…",
  /** The review modes and Mark Up (X.25 Part B). */
  modes: {
    legend: "Review mode",
    ui: "Check UI",
    uiHint: "Highlight words to leave a comment.",
    functionality: "Check Functionality",
    functionalityHint: "Buttons and links work, so you can look around.",
    notSent: "This is a preview, so nothing was sent",
    quoteTooLong: (max: number) =>
      `Select fewer words. A comment can quote up to ${max} characters.`,
  },
  /** The two buttons offered beside highlighted words, and the box they open. */
  selection: {
    legend: "What to do with the words you picked",
    comment: "Make a Comment",
    deleteThis: "Delete This",
    /** What a Delete This sends: the words are quoted above it. */
    deleteBody: "Please delete this.",
    /** What a Delete This sends for a picture (no words to quote). */
    deletePictureBody: "Please delete this picture.",
    deleteSent: "Your request to delete this is sent.",
  },
  box: { sectionTitle: "Comment on a Section", sectionLabel: "Section" },
  wholeSiteButton: "Comment on a Section",
  commentOn: (what: string) => `Comment on ${what}`,
  cancel: "Cancel",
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
  versionTitle: (n: number) => `Version ${n}`,
  cardLabel: { comment: "Comment", reply: "Reply", note: "Note" },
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
    show: "See Activity History",
    intro: "Changes made to this project, newest first.",
    none: "Nothing has happened yet.",
    onVersion: (v: number) => `Version ${v}`,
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
    notLatest: (shown: number, latest: number) =>
      `You are looking at version ${shown}. A review always belongs to the latest version, ${latest}.`,
    askLabel: "Note for the reviewer (optional)",
    ask: "Ask for a Review",
    pill: (v: number) => `Version ${v} - Awaiting review`,
    pillChanges: (v: number) => `Version ${v} - Changes requested`,
    pillApproved: (v: number) => `Version ${v} - Approved`,
    approve: "Approve this Version",
    sendChanges: "Send for Changes",
    extraComments: "Extra Comments",
    changesNote:
      "Changes asked for. See the comments on the page and the project notes.",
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

/** The project notes box, which the review box's Extra Comments button takes the person to. */
export const NOTES_BOX_ID = "project-notes-body";
