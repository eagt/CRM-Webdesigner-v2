import type { InviteFailure } from "./invite";

/** The words on the signed-in shell (the Sidebar, its skip link and Sign Out). */
export const shellStrings = {
  skipToMain: "Skip to main content",
  navigationLabel: "Account",
  signOut: "Sign Out",
  accountMenu: "Account Menu",
  noEmail: "an account without an email",
  links: {
    account: "Account",
    companies: "Companies",
    people: "People and access",
    ai: "AI service",
    invite: "Invite",
  },
} as const;

/**
 * The words on the sign-in, set-password and invitation screens (UI4.1).
 * Button labels are Title Case; field labels and hints are sentences.
 */
export const authStrings = {
  signIn: {
    email: "Email",
    password: "Password",
    submit: "Sign In",
    pending: "Signing In…",
  },
  setPassword: {
    password: "New password",
    hint: (min: number, max: number) =>
      `${min} to ${max} characters. A few random words work well.`,
    confirm: "Type it again",
    submit: "Save Password",
    pending: "Saving…",
  },
  invite: {
    email: "Email of the person to invite",
    role: "Role",
    roles: {
      team: "Team member",
      client: "Client",
      admin: "Administrator",
    },
    company: "Company whose questionnaire they open",
    companyHint:
      "They are put on this company, and after choosing a password they land on its questionnaire. Leave it empty to invite them without a company.",
    noCompany: "No company yet",
    submit: "Make Invitation Link",
    pending: "Making the Link…",
    ready: (email: string) => `Invitation ready for ${email}.`,
    reissued:
      "They already had an invitation waiting: this link replaces the earlier one, and their role is unchanged.",
    passOn:
      "No email was sent. Send them this link yourself. It works once and expires in 24 hours. Anyone who has it can use it, so send it only to them.",
    link: "Invitation link",
    copy: "Copy the Link",
    copied: "Copied",
  },
  password: {
    show: "Show Password",
    hide: "Hide Password",
  },
} as const;

/** The words on the account page (P5.1, P5.9, UI4.3). Button labels are Title Case. */
export const accountStrings = {
  title: "Your account",
  passwordSaved: "Your password is saved.",
  email: "Email",
  role: "Role",
  noEmail: "none",
  noOrganisation: "No organisation yet. Ask an administrator to invite you.",
  roles: {
    admin: "Administrator",
    team: "Team member",
    client: "Client",
  },
  companiesHeading: "Your companies",
  openQuestionnaire: "Open the Questionnaire",
  changePassword: "Change Your Password",
  siteLabel: (n: number) => `Site ${n}`,
} as const;

/**
 * Why an invitation was not made. In this file, not in the client
 * `InviteForm`, because the server `/invite` page shows `not_allowed` too and
 * a server component cannot read a value a client module exports.
 */
export const INVITE_PROBLEM: Record<InviteFailure, string> = {
  not_signed_in: "You are not signed in. Sign in and try again.",
  not_allowed: "Only an administrator can invite people.",
  invalid: "Enter a valid email address and choose a role.",
  exists: "That email already has an account. Nothing was changed.",
  failed: "The invitation could not be made. Try again.",
};
