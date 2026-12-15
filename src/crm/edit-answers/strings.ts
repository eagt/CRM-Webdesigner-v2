/**
 * Every word the edit-answers screen shows (P4.11), in one place (English).
 * The questionnaire's own labels and the generation screen's words stay in
 * their files; this holds only what this screen adds.
 */
export const UI = {
  title: "Edit the questionnaire answers",
  intro: (version: number) =>
    `These are the answers saved in version ${version}. Changing them does not change the site's text until you write it again. The Look choice is recorded in the answers but does not change the site's design, even when you rewrite it. To change the design, choose a template in the editor.`,
  submit: "Save answers",
  saving: "Saving your answers…",
  /** The one live region says this while the form is idle. */
  idle: "",
  unavailableTitle: "Saving is not available here",
  unavailable:
    "Saving is not available here: this is a fixed example, so nothing is stored.",

  none: {
    title: "This site has no questionnaire answers",
    body: "It was made from an existing website or saved before answers were kept, so there is nothing to edit here and no form to fill in. Edit the text in the editor instead.",
  },

  saved: {
    title: "Answers saved",
    body: (version: number) =>
      `Your answers are saved as version ${version}. The text of the site has not changed yet.`,
    next: "You can write a section or the whole site again from the new answers, or leave the text as it is.",
    status: (version: number) => `Answers saved as version ${version}.`,
    notKept:
      "Writing the whole site again keeps your team's own work where the new site has a place for it: pictures, hidden sections and sections added by hand. The list before you confirm says what is replaced and what stays.",
    noWrite:
      "Writing the text again is not available here, so the site's text stays as it is.",
    editAgain: "Edit the Answers Again",
  },

  conflict: {
    title: "Someone else saved first",
    body: (current: number | null) =>
      current === null
        ? "Someone else saved a newer version first. Your changes are still here and nothing was overwritten."
        : `Someone else saved version ${current} first. Your changes are still here and nothing was overwritten.`,
    load: "Load the Newest Answers",
    loadHint: "This replaces what you typed here with the saved answers.",
    status: "Not saved: someone else saved a newer version first.",
    loadFailed:
      "The newest answers could not be loaded. Reload this page to try again.",
  },

  failed: {
    failed: {
      title: "The answers could not be saved",
      body: "Nothing was changed. Your changes are still here. Try again.",
    },
    invalid: {
      title: "The answers were refused",
      body: "They are not valid, so nothing was saved. Check the fields and try again.",
    },
    "not-found": {
      title: "The site was not found",
      body: "It may have been removed, or you may not have access to it. Nothing was saved.",
    },
    "no-answers": {
      title: "This site has no questionnaire answers",
      body: "It was not made from a questionnaire, so there are no answers to replace. Nothing was saved.",
    },
    "signed-out": {
      title: "You are not signed in here",
      body: "Nothing was saved. Your changes are still here.",
    },
    status: "Not saved.",
  },
} as const;
