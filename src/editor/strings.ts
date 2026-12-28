import type { SectionType } from "@/spec";
import { toTitleCase } from "./title-case";

/**
 * Every word the editor shell shows (P4.1), in one place like the other CRM
 * screens, so a later task can translate them. English today.
 */

/** What a section type is called to the team. One entry for every type of the spec. */
export const SECTION_TYPE_LABEL: Record<SectionType, string> = {
  hero: "Top banner",
  about: "About",
  services: "Services",
  features: "Features",
  pricing: "Pricing",
  testimonials: "Testimonials",
  team: "Team",
  gallery: "Gallery",
  faq: "Questions and answers",
  contact: "Contact",
  cta: "Call to action",
  footer: "Footer",
  blogPost: "Blog",
  custom: "Custom section",
};

/** The label of a content field, by its key in the spec. A key not listed here is read from its name (`humanize`). */
export const FIELD_LABEL: Record<string, string> = {
  heading: "Heading",
  subheading: "Subheading",
  intro: "Introduction",
  body: "Text",
  title: "Title",
  description: "Description",
  name: "Name",
  role: "Role",
  bio: "About them",
  quote: "Quote",
  author: "Name",
  question: "Question",
  answer: "Answer",
  price: "Price",
  period: "Period",
  features: "What is included",
  highlighted: "Recommended plan",
  note: "Small print",
  tagline: "Tagline",
  copyright: "Copyright line",
  email: "Email address",
  phone: "Phone number",
  address: "Address",
  hours: "Opening hours",
  days: "Days",
  time: "Hours",
  primaryButton: "Main button",
  secondaryButton: "Second button",
  button: "Button",
  label: "Button text",
  target: "Where it goes",
  pageId: "Page",
  url: "Web address",
  anchorId: "Section anchor",
  visual: "Image or video",
  image: "Image",
  avatar: "Photo",
  video: "Video",
  photo: "Photo",
  logo: "Logo",
  formId: "Contact form",
  galleryId: "Gallery",
};

/** What one entry of a list is called, by `<section type>.<key>`. */
export const LIST_ITEM_NAME: Record<string, string> = {
  "services.items": "Service",
  "features.items": "Feature",
  "pricing.plans": "Plan",
  "pricing.features": "Feature",
  "testimonials.items": "Testimonial",
  "team.members": "Team member",
  "faq.items": "Question",
  "contact.hours": "Opening hours",
  "custom.columns": "Column",
};

/** What each kind of block of a custom section is called, by its `kind` (P8.3b). */
export const BLOCK_LABEL: Record<string, string> = {
  heading: "Heading",
  text: "Text",
  image: "Image",
  button: "Button",
  columns: "Columns",
};

/** What each choice of a link's target is called, by its value. */
export const OPTION_LABEL: Record<string, string> = {
  page: "A page of this site",
  external: "A web address elsewhere",
  anchor: "A section on this page",
};

/** What a refused rule is called in "you may not ...". By the rule's name in `Denial` (P5.5). */
const NOT_ALLOWED_PART: Record<string, string> = {
  design: "change the design",
  publish: "publish or unpublish the site",
  not_ready: "publish a site that still has problems to fix",
  status: "move the site to a status it cannot go to from here",
  add_reorder: "add or reorder sections and pages",
  delete: "remove sections, pages, media or links",
  section: "change sections you were not given",
  site_wide: "change site-wide content (page titles, navigation, forms)",
};

export const UI = {
  title: (siteName: string) => `Editing ${siteName}`,
  // The comments strip: the open comments of the review, handled in the editor.
  comments: {
    heading: "Comments to Handle",
    open: (n: number) => `${n} open`,
    resolve: "Resolve",
    reply: "Reply",
    cancel: "Cancel",
    cardLabel: (n: number) => `Comment ${n}`,
    pinNumber: (n: number) => `Pin ${n}`,
    replyLabel: "Your Reply",
    sendReply: "Send Reply",
    goneSection: "This part of the site is no longer on the site.",
    wholeSite: "About the whole site",
    replies: (n: number) => (n === 1 ? "1 reply" : `${n} replies`),
    failure: "That did not work. Try again.",
    resolved: "Comment resolved.",
  },
  editPanels: "Edit panels",
  skipToPreview: "Skip to the preview",
  // P5.7: what a person may not do, said in words next to what is closed.
  rights: {
    readOnlyClient:
      "You can look at this site but not change it: clients cannot edit it yet.",
    readOnlyUnassigned:
      "You can look at this site but not change it: you are not assigned to its company. Ask an administrator.",
    design:
      "You may not change the design. Ask an administrator for the right.",
    addReorder:
      "You may not add or reorder sections. Ask an administrator for the right.",
    section:
      "You may change only some sections of this site, and this is not one of them.",
    siteWide:
      "You may change only some sections, so page titles, search and navigation are closed to you.",
    removeLinks:
      "You may not remove links. Ask an administrator for the right.",
    noRestore:
      "You can look at earlier versions but not restore them. Ask an administrator for the right.",
  },
  // P5.1a: where the editor leads, when the host gives links.
  site: {
    nav: "This site",
    answers: "Edit Answers",
    keptOnLeave:
      "Unsaved changes are kept as a draft on this device when you leave. They are offered again when you open this site.",
    notKept:
      "The draft could not be kept on this device, so you stay here. Save a version first, then leave.",
  },
  pagesHeading: "Pages",
  // X.13: a page added by hand.
  addPage: {
    open: "Add a Page",
    legend: "New page",
    title: "Title",
    address: "Address",
    addressHelp: (slug: string) =>
      slug === ""
        ? "Lowercase letters, numbers and hyphens, such as privacy-notice."
        : `The page will be at /${slug}`,
    text: "Text",
    textHelp:
      "Paste the client's text. The words are not changed, and each line becomes a paragraph.",
    footerLink: "Link it from the footer menu",
    navbarLink: "Link it from the navbar",
    submit: "Add Page",
    cancel: "Cancel",
    added: (title: string) => `${title} page added and selected.`,
    refusal: {
      "no-title": "Give the page a title.",
      "no-text": "Paste or type the page's text.",
      "bad-address":
        "Use lowercase letters, numbers and hyphens for the address, such as privacy-notice.",
      taken: "This site already has a page at that address. Choose another.",
      redirected:
        "That address is an old address that redirects elsewhere. Choose another.",
      invalid: "This page could not be added.",
    },
  },
  pagesNav: "Pages of this site",
  noPages: "This site has no pages.",
  homePath: "Home page",
  sectionsHeading: (pageTitle: string) => `Sections on ${pageTitle}`,
  noSections: "This page has no sections yet.",
  hidden: "Hidden on the live site",
  notDrawn: "Not drawn yet",
  notDrawnHelp:
    "This type of section has no design yet, so the preview and the site leave it out.",
  sectionCount: (count: number) =>
    count === 1 ? "1 section" : `${count} sections`,
  previewHeading: "Preview",
  previewFrame: (pageTitle: string) => `Preview of the ${pageTitle} page`,
  previewPost: (postTitle: string) => `Preview of the post ${postTitle}`,
  previewHelp:
    "This is the site as visitors see it. Click a section to edit it, and click its text to type on the page. Links and forms do nothing here.",
  // P3.20a: the preview of a site with a dark theme.
  previewTheme: {
    toggle: "Show the Dark Theme",
    shown: (dark: boolean) =>
      dark
        ? "The preview shows the dark theme."
        : "The preview shows the light theme.",
  },
  device: {
    group: "Preview size",
    phone: "Phone",
    tablet: "Tablet",
    desktop: "Desktop",
    widthNote: (px: number) => `${px}px wide`,
    fitsPane: "fits the pane",
    chosen: (name: string, px: number | null) =>
      px === null
        ? `Preview size: ${name}, as wide as the pane.`
        : `Preview size: ${name}, ${px} pixels wide.`,
  },
  pageSelected: (pageTitle: string, count: number) =>
    `${pageTitle} page selected, ${UI.sectionCount(count)}.`,
  sectionSelected: (label: string, position: number, total: number) =>
    `${label} selected, section ${position} of ${total}. It is shown in the preview.`,
  sectionSelectedNotShown: (label: string, position: number, total: number) =>
    `${label} selected, section ${position} of ${total}. It is not shown in the preview.`,

  // P4.2: the draft, reorder, add, change variant.
  // P4.7: undo, redo, drafts and versions. `notSaved` (P4.2) is replaced by `save.status`.
  save: {
    region: "Save and undo",
    undoRedo: "Undo and Redo",
    undo: "Undo Last Change",
    redo: "Redo Change",
    undone: (remaining: number) =>
      remaining === 0
        ? "Undone. Nothing more to undo."
        : `Undone. ${remaining === 1 ? "1 more change" : `${remaining} more changes`} can be undone.`,
    redone: (remaining: number) =>
      remaining === 0
        ? "Redone. Nothing more to redo."
        : `Redone. ${remaining === 1 ? "1 more change" : `${remaining} more changes`} can be redone.`,
    nothingToUndo: "There is nothing to undo.",
    nothingToRedo: "There is nothing to redo.",
    summaryLabel: "What changed (required, up to 500 characters)",
    summaryHelp:
      "A few words for the history, for example: New opening hours on the contact page.",
    summaryRequired: "Say what changed, in a few words.",
    saveVersion: "Save Version",
    saving: "Saving Version…",
    nothingToSave: "There is nothing new to save.",
    // The one live status line. It changes only when the situation does.
    status: {
      clean: (version: number | null) =>
        version === null
          ? "No changes."
          : `No unsaved changes. This is version ${version}.`,
      unsaved: "Unsaved changes.",
      saving: "Saving a version…",
      saved: (version: number) => `Version ${version} saved.`,
      conflict: (current: number | null) =>
        current === null
          ? "Not saved: someone saved a newer version first. Your changes are still here and nothing was overwritten. Choose what to do in the message about the newer version."
          : `Not saved: someone saved version ${current} first. Your changes are still here and nothing was overwritten. Choose what to do in the message about version ${current}.`,
      failed:
        "Not saved: the version could not be written. Your changes are still here. Try again.",
      signedOut:
        "Not saved: you are not signed in here. Your changes are still here.",
      // P5.5: the server refused the change because of who is making it.
      notAllowed: (denied: readonly string[]) => {
        if (denied.includes("client")) {
          return "Not saved: clients cannot change the site here. Your changes are still here.";
        }
        if (denied.includes("unassigned")) {
          return "Not saved: you are not assigned to this company. Your changes are still here. Ask an administrator.";
        }
        const parts = denied.map((d) => NOT_ALLOWED_PART[d] ?? d);
        return `Not saved: you may not ${parts.join(", ")}. Your changes are still here. Undo those changes, or ask an administrator for the right.`;
      },
      invalid:
        "Not saved: the site was refused as invalid. Your changes are still here.",
      behind: (newer: number, mine: number | null) =>
        `Version ${newer} was saved by someone else${mine === null ? "" : `; you are on version ${mine}`}. Saving will be refused until you load it or combine your changes with it.`,
      unsavedHere:
        "Unsaved changes. Saving is not available here: this is a fixed example, so nothing is stored and a reload loses them.",
    },
    // The part of the line that says where the draft is. Not announced on its own.
    draft: {
      kept: "Draft kept on this device.",
      notKept:
        "The draft could not be kept on this device, so a reload would lose these changes.",
      none: "",
    },
    draftFound: {
      heading: "Unsaved draft found",
      usable: (when: string) =>
        `A draft from ${when} was kept on this device. Restore it, or discard it and keep the saved version.`,
      stale: (
        when: string,
        base: number,
        current: number,
        canCombine: boolean,
      ) =>
        `A draft from ${when} was started from version ${base}, but the site is now at version ${current}, so it cannot be applied as it is. ${canCombine ? "You can combine it with the current version, or discard it." : "You can discard it."}`,
      restore: "Restore Draft",
      discard: "Discard Draft",
      restored: "Draft restored. You can undo it.",
      combine: "Combine Draft with the Current Version",
      combining: "Combining…",
      combined: (current: number) =>
        `Draft combined with version ${current}. It is not saved yet: check the preview, then save a version. Undo last change brings back the way it was.`,
      combineBlocked: (count: number) =>
        count === 1
          ? "Not combined: the draft and the current version change the same thing:"
          : `Not combined: the draft and the current version change the same ${count} things:`,
      combineFailed:
        "Not combined: the version the draft started from could not be read. You can discard the draft.",
      combineInvalid:
        "Not combined: the two together would not make a valid site. You can discard the draft.",
      discarded: "Draft discarded.",
    },
  },
  // P4.10: a newer version was saved by someone else.
  // The custom domains panel (P11.3).
  domains: {
    heading: "Custom Domains",
    intro:
      "Show the live site at your own address. Add the domain, create the DNS records shown, then check.",
    emailWarning:
      "Do not change MX records or email TXT records at your DNS provider. That can stop your email.",
    noRight: "You do not have the right to manage domains for this site.",
    loading: "Loading domains.",
    none: "No domains yet.",
    addLabel: "Domain",
    addHelp:
      "For example www.example.com. Add the bare domain and the www address one at a time.",
    add: "Add Domain",
    check: "Check Now",
    remove: "Remove",
    removeConfirm: "Remove Domain",
    keep: "Keep Domain",
    removeAsk: (host: string) =>
      `Remove ${host}? The site stops answering at this address.`,
    state: {
      pending: "Waiting for proof that you own it",
      verified: "Ownership proved. Waiting for DNS",
      live: "Live",
    },
    ssl: {
      waiting: "Certificate: issued once DNS is right",
      automatic: "Certificate: issued automatically by hosting",
    },
    step1:
      "Step 1: create this TXT record at your DNS provider to prove you own the domain.",
    step2:
      "Step 2: point the domain to us. Create this record at your DNS provider.",
    record: { type: "Type", name: "Name", value: "Value" },
    hostingOff:
      "Hosting is not connected yet, so nothing is served at this address. The site owner has to finish setup.",
    notices: {
      noRecord:
        "The TXT record was not found yet. DNS changes can take a while: try again later.",
      hostingTaken:
        "Ownership is proved, but the hosting project already holds this domain somewhere else. Ask the site owner.",
      hostingUnavailable:
        "Ownership is proved, but hosting could not be reached. Check again in a few minutes.",
    },
    problems: {
      invalid: "That is not a domain name. Use a name such as www.example.com.",
      reserved:
        "That address belongs to hosting or to this computer. Use your own domain.",
      own: "That is this application's own address. Use your own domain.",
      exists: "This domain is already on this site.",
      taken: "Another site has already proved that it owns this domain.",
      takenAtCheck:
        "Another site proved that it owns this domain first. Remove it here.",
      limit: "This site has the most domains it can have. Remove one first.",
      notAllowed: "You do not have the right to manage domains for this site.",
      failed: "Not done: something went wrong. Try again.",
      removeFailed:
        "Not removed: hosting could not drop the domain. The domain is still here. Try again.",
      listFailed:
        "The domains could not be loaded. Reload the page to try again.",
    },
  },
  // The publish panel (P11.1).
  publish: {
    heading: "Publishing",
    // Which version is live, and which one is being edited.
    live: (live: number | null, editing: number) =>
      live === null
        ? `Not published. Editing Version ${editing}.`
        : live === editing
          ? `Live: Version ${live}`
          : `Live: Version ${live}, editing Version ${editing}`,
    publish: "Publish This Version",
    unpublish: "Unpublish Site",
    blockersHeading: "Fix before publishing",
    warningsHeading: "Check before publishing",
    blocked: (n: number) =>
      n === 1
        ? "Publishing is off until the problem above is fixed."
        : `Publishing is off until the ${n} problems above are fixed.`,
    saveFirst:
      "Save your changes as a version first. Publishing uses the saved version.",
    noRight: "You do not have the right to publish or unpublish this site.",
    refused: (denied: readonly string[]) =>
      denied.includes("not_ready")
        ? "Not published: the site still has problems to fix. Nothing was changed."
        : denied.includes("publish")
          ? "Not published: you may not publish or unpublish this site. Nothing was changed."
          : "Not changed: the server refused the move. Nothing was changed.",
    failed: "Not changed: the live version could not be saved. Try again.",
    finding: (f: { code: string; where: string; detail: string }): string => {
      switch (f.code) {
        case "contrast":
          return `A colour is too faint to read (${f.where}): ${f.detail}. Fix it in Design.`;
        case "placeholder":
          return `Page "${f.where}" still says "${f.detail}". Replace it, or hide the section.`;
        case "alt":
          return `An image has no real alt text (${f.where}). Describe it in the media library.`;
        case "captions":
          return `The video "${f.detail}" has no captions. Add them, unless it has no sound.`;
        case "privacy":
          return "The site has a contact form but no privacy notice page. Add the client's privacy notice as a page.";
        default:
          return f.detail;
      }
    },
  },
  newer: {
    heading: "A newer version was saved",
    found: (newer: number) =>
      `Someone else saved version ${newer} while you were editing. Choose what to do in the message about the newer version.`,
    summary: (newer: number, mine: number) =>
      `Someone else saved version ${newer}. You started from version ${mine}. Nothing of yours was overwritten.`,
    loading: "Loading what changed…",
    unreadable:
      "What changed could not be read, so the newer version cannot be loaded or combined here. Keep editing, or reload this page to open the newer version: your changes are kept on this device as a draft.",
    changesHeading: (newer: number) => `What changed in version ${newer}`,
    changesNone:
      "No changes to the content. Only the version details are different.",
    noUnsaved:
      "You have no unsaved changes, so loading the newer version loses nothing.",
    canCombine: (newer: number) =>
      `Your unsaved changes and version ${newer} change different things, so they can be combined.`,
    blocked: (count: number, newer: number) =>
      count === 1
        ? `Your unsaved changes and version ${newer} change the same thing, so they cannot be combined:`
        : `Your unsaved changes and version ${newer} change the same ${count} things, so they cannot be combined:`,
    blockedHelp:
      "Nothing was merged or overwritten. Keep editing and change one side, or load the newer version and keep your changes as a draft.",
    invalid:
      "Your unsaved changes and the newer version do not clash, but together they would not make a valid site, so they cannot be combined.",
    keep: "Keep Editing",
    load: (newer: number) => `Load Version ${newer}`,
    loadKeep: (newer: number) =>
      `Load Version ${newer} and Keep My Changes as a Draft`,
    combine: (newer: number) => `Combine My Changes with Version ${newer}`,
    needsStorage:
      "Your changes cannot be kept as a draft on this device, so the newer version is not loaded.",
    kept: (newer: number, mine: number | null) =>
      `Still on ${mine === null ? "your version" : `version ${mine}`}. Saving will be refused until you load version ${newer} or combine your changes with it.`,
    loaded: (newer: number, keptDraft: boolean) =>
      keptDraft
        ? `Version ${newer} loaded. Your changes were kept as a draft on this device: combine them with this version, or discard them.`
        : `Version ${newer} loaded.`,
    notLoaded:
      "Not loaded: your changes could not be kept as a draft on this device. Nothing was changed.",
    combined: (newer: number) =>
      `Your changes were combined with version ${newer}. They are not saved yet: check the preview, then save a version. Undo last change brings back the way it was.`,
    notCombined: (count: number) =>
      count === 1
        ? "Not combined: 1 clash. Nothing was changed."
        : `Not combined: ${count} clashes. Nothing was changed.`,
    notCombinedInvalid:
      "Not combined: the two together would not make a valid site. Nothing was changed.",
  },
  // P4.8: the version history panel.
  history: {
    heading: "Version history",
    unavailable:
      "Version history is not available here: this is a fixed example with no saved versions. Checking for newer versions is not available either.",
    show: "Show Version History",
    hide: "Hide Version History",
    help: "Every save and every restore is one more version. Nothing is overwritten or deleted.",
    loading: "Loading the history…",
    loaded: (count: number) =>
      count === 1 ? "1 version shown." : `${count} versions shown.`,
    listLabel: "Versions, newest first",
    current: "current",
    entry: (version: number, when: string) => `Version ${version}, ${when}`,
    showChanges: (version: number) => `Show Changes in Version ${version}`,
    restore: (version: number) => `Restore Version ${version}`,
    more: "Show Older Versions",
    moreLoaded: (count: number) => `${count} older versions added to the list.`,
    failed: "The history could not be read. Try again.",
    notAllowed:
      "You are not allowed to see the history of this site. Ask an administrator.",
    signedOut: "The history is not available: you are not signed in here.",
    diffHeading: (version: number) => `Changes in version ${version}`,
    diffAgainst: (version: number, previous: number) =>
      `Version ${version} compared with version ${previous}.`,
    diffFirst: (version: number) =>
      `Version ${version} is the first version: there is nothing earlier to compare.`,
    diffNone:
      "No changes to the content. Only the version details are different.",
    diffShown: (version: number, count: number) =>
      count === 0
        ? `Showing version ${version}: no changes to the content.`
        : `Showing version ${version}: ${count === 1 ? "1 change" : `${count} changes`}.`,
    diffClose: "Close the Changes",
    confirmHeading: (version: number) => `Restore version ${version}?`,
    confirmText: (version: number, next: number) =>
      `This saves a copy of version ${version} as version ${next}. Version ${version} and every other version stay as they are.`,
    confirmUnsaved:
      "You have unsaved changes. They stay in this session: after the restore, Undo last change brings them back. They are not part of any version until you save them.",
    confirmYes: (version: number) => `Yes, Restore Version ${version}`,
    confirmCancel: "Cancel the Restore",
    restoring: "Restoring…",
    restored: (version: number, next: number, kept: boolean) =>
      kept
        ? `Version ${version} restored as version ${next}. Your unsaved changes were kept: Undo last change brings them back.`
        : `Version ${version} restored as version ${next}.`,
    restoreConflict: (current: number | null) =>
      current === null
        ? "Not restored: someone saved a newer version first. Nothing was changed. Reload to see it."
        : `Not restored: someone saved version ${current} first. Nothing was changed. Reload to see version ${current}.`,
    restoreNotAllowed:
      "You are not allowed to restore versions of this site. Ask an administrator.",
    restoreFailed: "Not restored: the version could not be written. Try again.",
    restoreSignedOut: "Not restored: you are not signed in here.",
    restoreNotFound: "Not restored: that version could not be found.",
  },
  reorderHelp:
    "Use Move up and Move down to change the order, or drag a section by its row.",
  moveUp: "Move Up",
  moveDown: "Move Down",
  moveUpName: (name: string) => `Move up: ${name}`,
  moveDownName: (name: string) => `Move down: ${name}`,
  moved: (label: string, position: number, total: number) =>
    `${label} moved to position ${position} of ${total}.`,
  notMoved: (label: string, reason: string) =>
    `${label} did not move. ${reason}`,
  refusal: {
    footerLast: "A footer always stays at the end of the page.",
    unchanged: "It is already there.",
    other: "That change is not possible.",
  },
  dragging: (label: string) => `Dragging ${label}. Drop it on another section.`,
  libraryHeading: "Add a section",
  libraryHelp:
    "Adds a section with placeholder text, after the selected one. Replace the text before the site goes live.",
  addName: (label: string) => `Add ${toTitleCase(label)}`,
  addFooterTaken: "This page already has a footer.",
  added: (label: string, position: number, total: number) =>
    `${label} added at position ${position} of ${total} and selected.`,
  variantLabel: (label: string) => `Layout of ${label}`,
  variantNone: "Select a section to change its layout.",
  variantOnly: (label: string) => `${label} has one layout.`,
  variantChanged: (label: string, variant: string) =>
    `${label} layout changed to ${variant}.`,

  // P4.5: the design token editor.
  /** The box that changes one section's own look (P3.16). */
  sectionStyle: {
    legend: "Style of this section",
    help: (label: string) =>
      `Changes only the ${label} section. Anything left as the site's follows the Design panel.`,
    siteFont: "Site font",
    siteSize: "Site size",
    siteColour: "(site colour)",
    background: "Background colour",
    text: "Text colour",
    button: "Button colour",
    headingFont: "Heading font",
    bodyFont: "Text font",
    headingSize: "Heading size",
    bodySize: "Text size",
    pick: (name: string) => `Pick ${name}`,
    useSite: "Use Site Colour",
    reset: "Reset to Site Style",
    resetHelp: "Takes every part of this section back to the site's design.",
    badHex: "Enter a 6-digit hex colour such as #1d4ed8.",
    textHard: "Text colour is hard to read on this background.",
    buttonHard: "Button colour is hard to read on this background.",
    fix: "Fix Colours",
    fixHelp:
      "Moves the colours that are hard to read to the nearest shade that reads well.",
    changed: (label: string) => `Style of the ${label} section changed.`,
    resetDone: (label: string) =>
      `The ${label} section follows the site's design again.`,
  },
  /** The header's own look (X.14). */
  headerStyle: {
    heading: "Navbar style",
    help: "The bar at the top of every page. Anything left as the site's follows the Design panel. A navbar with its own background looks the same in the light and dark themes.",
    background: "Navbar background colour",
    text: "Navbar text colour",
    font: "Navbar font",
    textSize: "Navbar text size",
    height: "Navbar height",
    heightNormal: "Normal",
    heights: { short: "Short", tall: "Tall" },
    width: "Navbar width",
    widthFull: "Full width",
    widthContent: "Lined up with the sections",
    textHard: "Navbar text is hard to read on this background.",
    fix: "Fix Colours",
    reset: "Reset to Site Style",
    selected: "Navbar selected. Its style is in the panel on the right.",
  },
  textStyle: {
    legend: "Style of the selected text",
    help: "Click a text on the page, or select some words in it. Only that text changes; the rest of the section stays as it is.",
    chosen: (text: string, whole: boolean) =>
      whole
        ? `The whole text: \u201c${text}\u201d`
        : `Selected: \u201c${text}\u201d`,
    colour: "Colour of the selected text",
    highlight: "Highlight colour of the selected text",
    noHighlight: "None",
    font: "Font of the selected text",
    size: "Size of the selected text",
    bold: "Bold",
    clear: "Clear Text Style",
    clearHelp:
      "Takes the colour, highlight, font, size and bold off the selected text.",
    changed: "Style of the selected text changed.",
    cleared: "Style of the selected text cleared.",
    // P3.20b: contrast of styled words.
    hard: (ratio: string, required: number) =>
      `The selected text is hard to read on its background: ${ratio}:1, and text needs ${required}:1.`,
    shadeButton: (hex: string) => `Use ${hex} for the Text`,
    shadeButtonHelp:
      "The nearest shade of the text's colour that reads well on its background.",
    typing: {
      paragraphs:
        "Typing on the page: Enter starts a new paragraph; Ctrl+Enter, Cmd+Enter or clicking away finishes.",
      lines:
        "Typing on the page: Enter starts a new line; Ctrl+Enter, Cmd+Enter or clicking away finishes.",
      single: "Typing on the page: Enter or clicking away finishes.",
    },
  },
  // X.17: the box of a text.
  textBox: {
    legend: "Size of the selected text",
    help: "Drag the edges of the selected text on the page, or use these controls. The words wrap onto more or fewer lines; the font size stays as it is.",
    width: "Width of the selected text",
    widthHelp:
      "A share of the space the text sits in. On a phone the text is always full width.",
    above: "Space above the selected text",
    below: "Space below the selected text",
    none: "None",
    reset: "Reset Box",
    resetHelp: "Takes the width and the spaces off the selected text.",
    changed: "Size of the selected text changed.",
    handle: {
      left: "Drag to change the width from the left",
      right: "Drag to change the width from the right",
      top: "Drag to change the space above",
      bottom: "Drag to change the space below",
    },
  },
  fontUpload: {
    heading: "Custom Font",
    help: "Upload a single-font WOFF2 file up to 4 MiB that you are licensed to use on the website and include in its export. Choose a family name distinct from the curated fonts.",
    family: "Font family",
    slot: "Use for",
    headingSlot: "Headings",
    bodySlot: "Body text",
    file: "Choose WOFF2 file",
    note: "Licence note",
    confirm: "I confirm the licence permits website use and export.",
    error:
      "Check the family, file, licence note and confirmation, then try again.",
    apply: "Upload Font",
    applied: "Font added to the draft. Save to keep it as a new version.",
  },
  designMd: {
    heading: "Import Styles",
    help: "Choose a DESIGN.md file to review its report. Applying it replaces the current design tokens with the file’s values and defaults, and replaces any previous DESIGN.md guidelines. Your content stays.",
    file: "Choose DESIGN.md",
    error: "The file could not be read or is too large (maximum 64 KB).",
    apply: "Apply DESIGN.md",
    applied:
      "DESIGN.md applied to the draft. Save to keep it as a new version.",
    invalid: "The design could not be applied.",
    appliedHeading: "Applied",
    adjustedHeading: "Adjusted",
    ignoredHeading: "Ignored",
    empty: "None.",
  },
  template: {
    heading: "Template",
    help: "A template sets the shapes, type sizes and the layout of each section. Your text, pictures, styled text and the order of your sections stay as they are.",
    current: (name: string | null) =>
      name === null
        ? "Current template: custom. The design was edited by hand."
        : `Current template: ${name}.`,
    choose: "Choose a template",
    keepColours:
      "Keep my colours (a switch would otherwise use the template's colours)",
    keepFonts:
      "Keep my fonts (a switch would otherwise use the template's fonts)",
    apply: "Apply Template",
    parts: {
      typeScale: "type scale",
      spacing: "spacing",
      radius: "corner radius",
      shadows: "shadows",
      buttonStyle: "button style",
      motion: "motion",
      colours: "colours",
      fonts: "fonts",
    },
    confirm: (name: string, parts: string) =>
      `Switching to ${name} replaces settings you changed: ${parts}. Your content stays.`,
    confirmYes: "Replace My Settings",
    confirmNo: "Cancel",
    applied: (name: string) =>
      `Template ${name} applied. Save to keep it as a new version.`,
    already: (name: string) => `The site already uses ${name}.`,
    refused: "That template could not be applied.",
    cancelled: "Template not changed.",
  },
  tokens: {
    heading: "Design",
    help: "Colours, fonts and shapes are chosen from fixed lists, so the site stays consistent and readable.",
    template: (name: string | null) =>
      name === null
        ? "Template: custom. The design was edited by hand."
        : `Template: ${name}.`,
    customised:
      "Template changed to custom: the design no longer matches the preset.",
    colours: "Colours",
    colourNames: {
      primary: "Primary colour",
      secondary: "Secondary colour",
      background: "Background colour",
      text: "Text colour",
      success: "Success colour",
      warning: "Warning colour",
      error: "Error colour",
      info: "Information colour",
    },
    hexHelp: "A 6-digit hex colour such as #1d4ed8.",
    badHex: "Enter a 6-digit hex colour such as #1d4ed8.",
    pick: (name: string) => `Pick ${name}`,
    useSuggestion: (name: string, hex: string) =>
      `Set ${toTitleCase(name)} to ${hex}`,
    fixAll: "Fix Every Colour That Is Too Faint",
    fixAllHelp:
      "Moves each failing colour to the nearest shade that reads well. The background and colours that pass stay as they are.",
    palette: "Make a Palette from the Primary Colour",
    paletteHelp:
      "Replaces every colour with a matching set. A primary that is too light is darkened until text on it is readable.",
    warningCount: (n: number) =>
      n === 0
        ? "All colours have enough contrast."
        : n === 1
          ? "1 colour has too little contrast."
          : `${n} colours have too little contrast.`,
    fonts: "Fonts",
    pairing: "Font pairing",
    pairingMixed: "Your own combination",
    pairingOption: (heading: string, body: string, mood: string) =>
      heading === body
        ? `${heading} (${mood})`
        : `${heading} with ${body} (${mood})`,
    headingFont: "Heading font",
    bodyFont: "Body font",
    notListed: (family: string) => `${family} (not on the list)`,
    fontsHelp: "Only fonts from the curated list can be chosen.",
    type: "Text size",
    ratio: "Heading scale",
    ratioOption: (name: string, ratio: number) => `${name} (${ratio})`,
    baseSize: "Body text size",
    baseSizeOption: (px: number) => `${px} px`,
    fluid: "Headings grow with the screen width",
    largeFixed: (px: number) =>
      `The largest heading is ${Math.round(px)} px on every screen, so it can wrap into many short lines on a phone. Turn on growing headings, or choose a smaller scale.`,
    makeFluid: "Turn On Growing Headings",
    shape: "Shape and motion",
    radius: "Corners",
    shadows: "Shadows",
    buttonStyle: "Buttons",
    motion: "Motion",
    steps: {
      radius: {
        none: "Square",
        sm: "Slightly rounded",
        md: "Rounded",
        lg: "Very rounded",
        full: "Pill",
      },
      shadows: { none: "Flat", sm: "Light", md: "Medium", lg: "Deep" },
      buttonStyle: { solid: "Solid", outline: "Outline", soft: "Soft" },
      motion: { none: "None", subtle: "Subtle" },
    },
    changed: (what: string, to: string) => `${what} changed to ${to}.`,
    notChanged: (what: string) => `${what}: it is already set that way.`,
    notAllowed: (what: string) =>
      `${what} was not changed: that value is not on the list.`,
    paletteMade: (n: number) =>
      n === 0
        ? "Palette made from the primary colour."
        : `Palette made from the primary colour. ${n === 1 ? "1 colour was" : `${n} colours were`} darkened so text stays readable.`,
    fixed: (n: number) => (n === 1 ? "1 colour fixed." : `${n} colours fixed.`),
    nothingToFix: "Every colour already has enough contrast.",
    // P3.20a: the dark theme's own colours.
    dark: {
      legend: "Dark theme colours",
      help: "Visitors can switch between the light and the dark theme. These colours are the dark theme's; the colours above are the light theme's.",
      name: (name: string) => `${name} (dark theme)`,
      fixAll: "Fix Every Dark Colour That Is Too Faint",
      remake: "Make the Dark Colours from the Primary Colour",
      remakeHelp:
        "Replaces every dark colour with a set made from the light theme's primary colour.",
      remove: "Remove the Dark Theme",
      removeHelp:
        "The site goes back to one theme and the switch is taken away. Undo brings it back.",
      add: "Add a Dark Theme",
      addHelp:
        "Adds a dark set of colours made from the primary colour, and a switch on the site so visitors can choose.",
      darkOnly:
        "This site is dark only: its colours above are the dark ones, and it has no switch.",
      added:
        "Dark theme added. Visitors can now switch between light and dark.",
      remade: "Dark colours made from the primary colour.",
      removed: "Dark theme removed. The site has one theme again.",
    },
  },

  // P4.3: the copy forms.
  form: {
    panelHeading: "Edit text",
    heading: (label: string) => `Edit ${label}`,
    selectFirst: "Select a section to edit its text.",
    nothingToEdit: (label: string) =>
      `${label} has no text to edit yet. You can still change its layout.`,
    notDrawnHere:
      "This type of section has no design yet, so changes to it do not show in the preview.",
    required: "Required",
    requiredWord: "required",
    requiredNote: "Fields marked required must be filled in.",
    item: "Item",
    atLeast: (n: number) =>
      n === 1 ? "Add at least one." : `Add at least ${n}.`,
    badEmail: "Enter an email address such as name@example.com.",
    badUrl: "Enter a web address that starts with http:// or https://.",
    problems: (n: number) =>
      n === 1
        ? "1 problem. The preview still shows the last version that was correct."
        : `${n} problems. The preview still shows the last version that was correct.`,
    fieldProblem: (label: string, message: string) =>
      `${label}: ${message} The preview still shows the last correct version.`,
    visibleLabel: "Show this section on the live site",
    visibleHelp: "The preview always shows hidden sections.",
    visibleChanged: (label: string, visible: boolean) =>
      visible
        ? `${label} will show on the live site.`
        : `${label} is hidden on the live site.`,
    reference: {
      media: "Images and videos cannot be changed from here.",
      form: "The form is set up elsewhere.",
      gallery: "The gallery is set up elsewhere.",
    },
    referenceNone: "None chosen",
    referenceCurrent: (id: string) => `Current: ${id}`,
    choiceLabel: "Link to",
    choosePage: "Choose a page",
    add: (name: string) => `Add ${toTitleCase(name)}`,
    addAnother: (name: string) => `Add Another ${toTitleCase(name)}`,
    remove: (name: string) => `Remove ${toTitleCase(name)}`,
    removeNeeded: (n: number) =>
      n === 1 ? "At least one is needed." : `At least ${n} are needed.`,
    added: (name: string) => `${name} added.`,
    removed: (name: string) => `${name} removed.`,
    entry: (name: string, position: number) => `${name} ${position}`,
  },

  // P8.3b: the blocks of a custom section.
  blocks: {
    name: (n: number, kind: string) => `Block ${n}: ${kind}`,
    kindLabel: "Kind of block to add",
    add: "Add Block",
    remove: "Remove",
    noRemove: "You may not remove blocks or columns.",
    moved: (kind: string, n: number, total: number) =>
      `${kind} block moved to position ${n} of ${total}.`,
  },

  // P8.2b: the items of a gallery.
  gallery: {
    heading: "Gallery Items",
    help: "The images and videos of this gallery, in order. A gallery belongs to the whole site: every section that shows it changes with it.",
    empty: "This gallery is empty. Add an image or a video below.",
    itemLabel: (n: number, name: string) => `item ${n} (${name})`,
    captionOf: (n: number) => `Caption of item ${n}`,
    remove: "Remove",
    removed: (name: string) =>
      `${name} removed from the gallery. The file stays in the library.`,
    noRemove: "You may not remove items from a gallery.",
    moved: (name: string, n: number, total: number) =>
      `${name} moved to position ${n} of ${total}.`,
    add: "Add to the gallery",
  },

  // P8.5a: the blog's posts and settings.
  blog: {
    heading: "Blog Posts",
    help: "Every post of the site's blog, newest first. A draft is never on the live site. Posts belong to the whole site.",
    listLabel: "Posts",
    empty: "No posts yet.",
    newPost: "New Post",
    newTitle: "New post",
    added: "New post added as a draft.",
    statusWord: { draft: "Draft", published: "Published" },
    rowDetails: (status: string, date: string) => `${status}, ${date}`,
    postGroup: (title: string) => `Post: ${title}`,
    title: "Title",
    slug: "Address",
    slugHelp: (path: string) => `The post's page: ${path}`,
    slugHelpDraft: (path: string) =>
      `Once published, the post's page will be ${path}`,
    slugHelpNoList:
      "No page shows the list of posts, so posts have no page yet.",
    slugTaken: "Another post has this address.",
    date: "Date",
    badDate: "Enter a date.",
    author: "Author",
    category: "Category",
    noCategory: "No category",
    unknownCategory: "Choose one of the blog's categories.",
    noCategories: "To file posts, add categories under Blog Settings.",
    tags: "Tags",
    tagsHelp: "Separate tags with commas.",
    excerpt: "Excerpt",
    excerptHelp:
      "Shown in the list of posts and as the description of the post's page.",
    cover: "Cover image",
    badCover: "Choose an image from the library.",
    body: "Text (Markdown)",
    bodyHelp:
      "Markdown: ## before a heading, **bold**, *italic*, - at the start of a list item, [words](https://example.com) for a link. A blank line starts a new paragraph.",
    status: "Status",
    published: (title: string) => `${title} is published.`,
    drafted: (title: string) =>
      `${title} is a draft: it is not on the live site.`,
    changed: (label: string) => `${label} changed.`,
    remove: "Remove Post",
    removed: (title: string) => `${title} removed. Undo brings it back.`,
    inPreview:
      "The preview shows this post's page as the site will show it once published.",
    closePost: "Close Post",
    closed: "Post closed. The preview shows the page again.",
    picture: "Picture in the text",
    pictureHelp:
      "A picture from the library goes at the end of the text as ![](media:…). Move that line to where the picture belongs. Its description is the one in the library.",
    pictureAdded: (name: string) => `${name} added at the end of the text.`,
    noRemove: "You may not remove posts.",
    settings: "Blog Settings",
    perPage: "Posts per page",
    perPageProblem: "Enter a whole number from 1 to 100.",
    categories: "Categories",
    noCategoriesYet: "No categories yet.",
    newCategory: "New category",
    addCategory: "Add Category",
    removeCategory: "Remove Category",
    categoryAdded: (name: string) => `Category ${name} added.`,
    categoryRemoved: (name: string) => `Category ${name} removed.`,
    categoryInUse: (name: string) =>
      `Category ${name} is still used by a post. Choose another category for those posts first.`,
    categoryExists: (name: string) => `The blog has the category ${name}.`,
  },

  // P4.4: the media library.
  media: {
    none: "None chosen",
    current: (name: string) => `Current: ${name}`,
    choose: (kind: string) => `Choose ${toTitleCase(kind, false)}`,
    replace: (kind: string) => `Replace ${toTitleCase(kind, false)}`,
    kindWord: { image: "an image", video: "a video", any: "an image or video" },
    removeFromSection: "Remove from This Section",
    removeHelp: "The file stays in the library.",
    removed: (label: string) => `${label} removed from this section.`,
    editDetails: "Edit Details",
    attached: (name: string, label: string) => `${name} chosen for ${label}.`,
    pickerHeading: (label: string) => `Choose media for ${label}`,
    close: "Close",
    escapeHint: "Press Escape to close.",
    libraryHeading: "From the library",
    libraryEmpty: "Nothing in the library fits this place yet.",
    pickItem: (name: string) => `Use ${name}`,
    useThis: "Use this",
    uploadHeading: "Upload a file",
    uploadUnavailable:
      "Uploading needs a signed-in session, which is not available here yet. You can still use the library or add a video link.",
    linkHeading: "Add a video link",
    linkHelp:
      "A YouTube or Vimeo address (only its id is kept), or the address of an .mp4 or .webm file on your own host.",
    fileLabel: "File",
    imageFileHelp: (limit: string) =>
      `JPEG, PNG, WebP, AVIF or GIF, up to ${limit}.`,
    videoFileHelp: (limit: string) =>
      `MP4 or WebM, up to ${limit}. Long videos are better as a YouTube or Vimeo link.`,
    altLabel: "Alt text",
    altHelp:
      "Describe what the picture shows, for people who cannot see it. Required.",
    titleLabel: "Video title",
    titleHelp: "Names the video for screen readers. Required.",
    creditLabel: "Credit or licence",
    creditHelp: "Optional, for example: Photo by A. Smith, CC BY 4.0.",
    linkLabel: "Video address",
    soundLegend: "Sound and captions",
    noSound: "This video has no sound",
    captionsFile: "Captions file (.vtt)",
    captionsLanguage: "Captions language",
    captionsHelp:
      "Video with sound needs captions (WCAG 1.2.2). Add a WebVTT file, or say the video has no sound.",
    embedCaptions:
      "Captions for YouTube and Vimeo videos are set on that service. Turn them on there before you publish.",
    submitUpload: "Upload and Use",
    imageAuto:
      "The image is used as soon as you choose it. Its file name becomes its alt text; change it with Edit Details.",
    submitLink: "Add and Use",
    working: "Uploading. Please Wait.",
    uploaded: (name: string) => `${name} uploaded.`,
    problems: (n: number) => (n === 1 ? "1 problem." : `${n} problems.`),
    errors: {
      fileRequired: "Choose a file.",
      type: "This type of file is not accepted.",
      empty: "This file is empty.",
      tooLarge: (limit: string) => `This file is larger than ${limit}.`,
      altRequired: "Enter alt text.",
      titleRequired: "Enter a title.",
      linkRequired: "Enter an address.",
      linkUnknown:
        "Enter a YouTube or Vimeo link, or a web address ending in .mp4 or .webm.",
      captionsRequired:
        "Add a captions file, or tick that the video has no sound.",
      unreadable: "This image could not be read. Try another file.",
      storageFull:
        "The free storage is full. Remove files or use a video link.",
      content:
        "This file is not what its type says, so it was removed. Try another file.",
      failed: "The upload did not work. Try again.",
      signedOut: "You are not signed in, so nothing can be uploaded.",
      invalid: "The upload was refused.",
    },
    storage: {
      warn: (percent: number) =>
        `The free storage is ${percent}% full (1 GB in all). Prefer video links and smaller images.`,
      full: (percent: number) =>
        `The free storage is ${percent}% full (1 GB in all). New uploads may be refused.`,
    },
    detailsHeading: (name: string) => `Details of ${name}`,
    saveDetails: "Save Details",
    detailsSaved: (name: string) => `${name} details saved.`,
    detailsUsedElsewhere:
      "Changes apply wherever this file is used on the site.",
  },
  // P3.19: the logo panel.
  logo: {
    heading: "Logo",
    help: "The picture in the site's navbar, and, resized, the browser-tab icon. Pick one from the library or upload a new file.",
    name: "Logo",
    upload: "Upload Logo",
    uploadReplace: "Upload New Logo",
    fileLabel: "Logo file",
    uploading: "Uploading the logo. Please wait.",
    uploaded: (alt: string) => `The logo ${alt} is in the navbar.`,
    fileHint: "Use a PNG or WebP with a transparent background.",
    jpegWarning:
      "This logo is a JPEG, so it has no transparent background and shows as a box. Use a PNG or WebP, or set a background colour below.",
    background: "Logo background colour",
    noBackground: "(none)",
    clearBackground: "Remove Background Colour",
    size: "Logo size",
    sizeHelp: "How tall the logo is in the navbar.",
    sizes: { sm: "Small", md: "Medium", lg: "Large" },
    remove: "Remove Logo",
    removeHelp: "The file stays in the library.",
    removed: "Logo removed. The file stays in the library.",
    sizeChanged: "Logo size changed.",
    backgroundChanged: "Logo background colour changed.",
    backgroundRemoved: "Logo background colour removed.",
    chosen: "Logo changed.",
    iconMade: "The tab icon now matches the logo (a square copy).",
    iconFallback:
      "The square tab icon could not be made, so the tab icon uses the logo as it is.",
    footer: "Show a small logo in the footer",
    footerHelp: "The same logo, drawn small, in the footer.",
    noFooter: "This site has no footer section, so there is no footer logo.",
    footerOn: "The logo now shows in the footer.",
    footerOff: "The logo no longer shows in the footer.",
    notAllowed: "That change to the logo was not allowed.",
    // P3.21: a second logo for the dark theme. The box's name is the owner's.
    darkToggle: "Logo Dark site",
    darkHelp:
      "Shown in the navbar instead of the logo while the site is in the dark theme. Use a light version, such as white on a transparent background.",
    darkUpload: "Upload Dark Logo",
    darkUploadReplace: "Upload New Dark Logo",
    darkFileLabel: "Dark logo file",
    darkUploading: "Uploading the dark logo. Please wait.",
    darkCurrent: (alt: string) => `Dark logo: ${alt}`,
    darkUploaded: (alt: string) =>
      `The dark logo ${alt} is in the navbar in the dark theme.`,
    darkRemoved: "Dark logo no longer used. The file stays in the library.",
  },
  // P4.9: navigation and search/sharing details.
  nav: {
    heading: "Navigation",
    help: "The links in the site's navbar and footer. A link goes to a page of this site or to a web address.",
    onePage: "One-page site",
    onePageHelp:
      "All pages sit on one page. A click on a navbar link shows just that part, and scrolling shows them all again. The preview here stays page by page.",
    stickyHeader: "Sticky navbar",
    stickyHeaderHelp:
      "The navbar stays at the top of the window while the page scrolls.",
    stickyHeaderChanged: (on: boolean) =>
      on ? "The navbar is now sticky." : "The navbar is no longer sticky.",
    onePageChanged: (on: boolean) =>
      on
        ? "The site is now one page."
        : "The site is now one page per address.",
    header: "Navbar links",
    footer: "Footer links",
    none: "No links yet.",
    labelOf: (area: string, n: number) => `${area} link ${n} text`,
    targetOf: (area: string, n: number) => `${area} link ${n} goes to`,
    urlOf: (area: string, n: number) => `${area} link ${n} web address`,
    externalOption: "A web address",
    newLabel: (area: string) => `New ${area} link text`,
    newTarget: (area: string) => `New ${area} link goes to`,
    newUrl: (area: string) => `New ${area} link web address`,
    add: (area: string) => `Add Link to ${toTitleCase(area)}`,
    removeShort: "Remove",
    remove: (label: string, area: string) =>
      `Remove link ${label} from ${area}`,
    up: (label: string) => `Move up link: ${label}`,
    down: (label: string) => `Move down link: ${label}`,
    emptyLabel: "Enter the text of the link.",
    badUrl: "Enter a web address starting with https:// or http://.",
    added: (label: string, area: string, n: number) =>
      `Link ${label} added to the ${area}, position ${n}.`,
    removed: (label: string, area: string) =>
      `Link ${label} removed from the ${area}.`,
    moved: (label: string, n: number, total: number) =>
      `Link ${label} moved to position ${n} of ${total}.`,
    retargeted: (label: string, to: string) =>
      `Link ${label} now goes to ${to}.`,
    relabelled: (label: string) => `Link text changed to ${label}.`,
    notChanged: "Nothing changed.",
    notAllowed: "That change is not possible.",
    areaName: { header: "navbar", footer: "footer" },
    areaTitle: { header: "Navbar", footer: "Footer" },
  },
  seo: {
    heading: "Search and sharing",
    help: "What search engines and social cards show. Pages use the site defaults unless you override them.",
    siteGroup: "Site defaults",
    pageGroup: (title: string) => `Page: ${title}`,
    titleTemplate: "Title template",
    titleTemplateHelp:
      "Use %s where the page title goes, for example %s | Acme Bakery.",
    description: "Description",
    pageTitle: "Page title override",
    pageDescription: "Page description override",
    ogImage: "Sharing image",
    pageOgImage: "Page sharing image",
    noIndex: "Ask search engines not to list this page",
    clear: "Remove This Page's Search Overrides",
    cleared: (title: string) =>
      `Search overrides of ${title} removed. The site defaults apply.`,
    nothingToClear: "This page has no overrides.",
    templateEmpty: "Enter a title template.",
    advice: (kind: string, length: number, max: number) =>
      `${kind} is ${length} characters. Search results usually show about ${max}.`,
    changed: (what: string) => `${what} changed.`,
    removedOverride: (what: string) =>
      `${what} removed. The site default applies.`,
    preview: (title: string) => `Search title: ${title}`,
    inherits: (value: string) => `Uses the site default: ${value}`,
    noImage: "none",
  },
} as const;

/** A variant id as a person reads it: `image-left` becomes `Image left`. */
export function variantName(variant: string): string {
  const words = variant.replace(/-/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
