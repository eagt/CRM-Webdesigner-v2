/** Every word the text-edit screen shows (P11.5), in one place. Button labels are Title Case. */
import type { DecideFailure } from "./decide";
import type { TextEditFailure, TextEditStatus } from "./text-edits";

export const TEXT_EDITS = {
  title: "Text Edits",
  link: "Text Edits",
  back: "Back to Company",
  notFound:
    "This company is not available to you. Check the address, or ask the person who sent it.",
  noSite: "There is no site in this company yet.",
  intro:
    "Change the words of your site here. A team member checks each change before it goes live.",
  teamIntro:
    "Changes a client has sent for the site. Nothing changes on the site until you approve a change. Approving saves a new version.",
  noTexts: "There is no text on the site that you can change yet.",
  off: "Text edits are not turned on for this company. Ask the agency if you would like to change the words yourself.",
  buttons: {
    send: "Send Edit",
    sending: "Sending…",
    allow: "Allow Client Text Edits",
    stop: "Stop Client Text Edits",
    working: "Working…",
  },
  state: {
    on: "Clients of this company can send changes to the words of the site. Each change waits for approval.",
    off: "Clients of this company cannot change the words of the site.",
  },
  field: (label: string) => `${label}`,
  waiting: (words: string) => `Waiting for approval: ${words}`,
  sent: "Sent. A team member will check it before it goes live.",
  historyHeading: "Changes",
  noChanges: "No changes have been sent yet.",
  status: {
    pending: "Waiting",
    approved: "Approved",
    rejected: "Not approved",
    superseded: "Replaced",
  } satisfies Record<TextEditStatus, string>,
  columns: {
    text: "Text",
    was: "Was",
    now: "Change",
    status: "Status",
    sent: "Sent",
    note: "Note",
  },
  /** The team's queue of pending changes (P11.6). */
  queue: {
    heading: "Waiting for Approval",
    empty: "No changes are waiting for approval.",
    decidedHeading: "Decided Changes",
    wasLabel: "The client read",
    liveLabel: "On the site now",
    newLabel: "The client's new words",
    sentBy: (when: string) => `Sent ${when}`,
    staleNotice:
      "The site has changed since the client read this text. Compare the words, then decide.",
    goneNotice:
      "This text can no longer be changed here, because the site has changed. You can reject it with a note.",
    noteLabel: "Note to the client",
    noteHelp: "The client reads this note on the screen and in an email.",
    buttons: {
      approve: "Approve",
      reject: "Reject",
      sendRejection: "Send Rejection",
      cancel: "Cancel",
      working: "Working…",
    },
    failure: {
      invalid: "That decision could not be read. Reload the page.",
      not_found: "This change is not available to you. Reload the page.",
      not_allowed:
        "You cannot approve this change. Ask an administrator, or check which sections you may edit.",
      not_pending: "Someone has already decided this change. Reload the page.",
      not_editable:
        "This text can no longer be changed here. Reload the page, or reject the change.",
      note_required: "Write a note for the client before you reject.",
      conflict:
        "The site was saved by someone else while you decided. Reload the page and try again.",
      failed: "Something went wrong. Try again in a moment.",
    } satisfies Record<DecideFailure, string>,
  },
  failure: {
    invalid: "That change could not be read. Check it and try again.",
    not_found: "This site is not available to you.",
    not_allowed:
      "Only a client can send text edits. Edit the site in the editor.",
    not_enabled:
      "Text edits are not turned on for this company. Ask the agency.",
    not_editable:
      "That text cannot be changed here. The site may have changed. Reload the page.",
    invalid_text: "Use plain words. A one-line text cannot have a line break.",
    empty: "A text cannot be empty. Ask the team to remove it.",
    too_long: "That text is too long.",
    unchanged: "That is the same as the text on the site.",
    failed: "Something went wrong. Try again in a moment.",
  } satisfies Record<TextEditFailure, string>,
} as const;
