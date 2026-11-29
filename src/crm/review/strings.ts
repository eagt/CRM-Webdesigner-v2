import type { Role } from "../auth/membership";
import type { CommentFailure } from "./comments";

/** Every word the review screens show (P6.2), in one place. */
export const REVIEW = {
  heading: "Comments",
  intro:
    "Click a place on the page, or choose a section, and say what you think. The team sees every comment.",
  aboutLabel: "What is your comment about?",
  wholeSite: "The whole site",
  bodyLabel: "Your comment",
  bodyHint: (max: number) => `Up to ${max} characters.`,
  send: "Send comment",
  sending: "Sending…",
  pinned: "Pinned to a point on the section you clicked.",
  removePin: "Remove the pin",
  sent: "Your comment is sent.",
  replyLabel: "Your reply",
  reply: "Reply",
  sendReply: "Send reply",
  resolve: "Resolve",
  reopen: "Reopen",
  showOnPage: "Show on the page",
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
    send: "Add note",
    sending: "Adding…",
    added: "Your note is added.",
    none: "No notes yet.",
    failure: {
      invalid: "That note could not be added. Check it and try again.",
      not_found: "This project is no longer available to you.",
      failed: "That did not work. Try again.",
    },
  },
} as const;

export const ROLE_LABEL: Record<Role, string> = {
  admin: "Administrator",
  team: "Team member",
  client: "Client",
};
