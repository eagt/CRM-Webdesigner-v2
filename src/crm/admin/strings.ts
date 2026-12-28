import type { Capability } from "../access";

/**
 * Every word the admin screens show (P5.6, UI4.3): people and access, one
 * person, the AI service and the test email. In this file, not in the client
 * forms, because the server pages read these words too and a server component
 * cannot read a value a client module exports. Button labels are Title Case;
 * field labels, hints and messages are sentences.
 */
export const adminStrings = {
  saving: "Saving…",
  loading: "Loading…",
  roles: {
    team: "Team member",
    client: "Client",
    admin: "Administrator",
  },
  people: {
    title: "People and access",
    notAdmin: "Only an administrator can manage people and access.",
    readFailed: "The people could not be read. Try again.",
    navLabel: "Admin",
    invite: "Invite a Person",
    aiService: "AI Service",
    caption:
      "Everyone in your organisation. Administrators have every company.",
    email: "Email",
    role: "Role",
    access: "Access",
    manage: "Manage",
    manageLabel: (name: string) => `Manage ${name}`,
    noEmail: "a person without an email",
    emailHeading: "Email",
  },
  person: {
    noEmail: "A person without an email",
    back: "Back to Everyone",
    roleHeading: "Role",
    companiesHeading: "Companies",
    adminHasEverything:
      "An administrator has every company and every right. Nothing to set.",
    noCompanies: "Your organisation has no companies yet.",
  },
  role: {
    label: "Role",
    submit: "Save Role",
  },
  access: {
    works: "Works on this company",
    sees: "Can see this company",
    rightsLegend: "Rights on this company",
    rightsHint:
      "Everyone on the company can edit text and media in the sections they may change. Tick what else this person may do.",
    sectionsLegend: (siteName: string) => `Sections of ${siteName}`,
    sectionsHint:
      "Tick sections to limit this person to them. With none ticked they may change every section.",
    clientHint:
      "A client can see their company and leave feedback. They cannot change the site.",
    questionnaireLink: "Link to this company's questionnaire",
    save: (companyName: string) => `Save Access to ${companyName}`,
    /** What each right allows, in the words the brief uses. */
    capabilities: {
      design_tokens: {
        label: "Change the design",
        hint: "Colours, fonts and spacing.",
      },
      add_reorder: {
        label: "Add and reorder sections",
        hint: "And pages.",
      },
      delete: {
        label: "Delete",
        hint: "Remove sections, pages, media and links.",
      },
      publish: {
        label: "Publish and unpublish",
        hint: "Change whether the site is live.",
      },
      restore: {
        label: "Restore an earlier version",
        hint: "Copies an old version on top of the current one.",
      },
    } satisfies Record<Capability, { label: string; hint: string }>,
  },
  provider: {
    usesServerKey: "Your organisation uses the server's own Claude key.",
    usesOwnService: "Your organisation uses its own AI service.",
    service: "Service",
    kinds: {
      claude: "Claude (Anthropic)",
      openai_compatible: "Another service that speaks the OpenAI format",
    },
    address: "Service address",
    addressHint: "A web address that starts with https://.",
    localAllowed: " A service on this machine is allowed on this server.",
    localNotAllowed:
      " A service on this machine is not allowed on this server.",
    model: "Model",
    modelOptional: "Model (optional)",
    key: "Key",
    noKey: "No key is saved.",
    keySaved: (hint: string | null) =>
      `A key is saved${hint ? `, ending in ${hint}` : ""}. Leave this empty to keep it. Type a new key to replace it.`,
    keyNever:
      "A saved key is never shown again, and changing the service or its address means typing it again.",
    removeKey: "Remove the saved key",
    save: "Save the AI Service",
    useServerKey: "Use the Server's Own Claude Key Again",
    removing: "Removing…",
  },
  ai: {
    title: "AI service",
    back: "Back to People and Access",
    notAdmin: "Only an administrator can change the AI service.",
    readFailed: "The AI service settings could not be read. Try again.",
  },
  testEmail: {
    hint: "Sends a test email to your own address, then sends any queued emails that are waiting.",
    submit: "Send Test Email",
    pending: "Sending…",
  },
  testError: {
    heading: "Error Monitoring",
    hint: "Sends one test error to the error monitor, to check that it is set up. It holds no client data.",
    submit: "Send Test Error",
    pending: "Sending…",
  },
  copyLink: {
    copy: "Copy the Link",
    copied: "Copied",
  },
} as const;
