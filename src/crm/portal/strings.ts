/** Every word the client portal shows (P6.1), in one place. */
export const PORTAL = {
  tools: {
    title: "Site tools",
    written: "The site is written.",
    answersOnly: "Your answers are saved. The site has no text yet.",
    openEditor: "Open the Editor",
    editAnswers: "Edit Answers",
    writeSite: "Write My Site",
    importAgain: "Import Again",
  },
  listTitle: "Your companies",
  newSite: "New Site",
  importSite: "Import Site",
  listIntro: "The companies you can look at and give feedback on.",
  listEmpty:
    "You have no companies yet. When the agency adds you to a company, it appears here.",
  listFailed: "Your companies could not be read. Try again.",
  open: (name: string) => `Open ${name}`,
  notFound:
    "This company is not available to you. Check the address, or ask the person who sent it.",
  failed: "This company could not be read. Try again.",
  noSite:
    "There is no site to look at yet. It appears here as soon as the team has made it.",
  noSiteQuestionnaire: "Fill in the questionnaire",
  previewHeading: "The site",
  previewFrame: (page: string) => `Preview of the page ${page}`,
  pagesNav: "Pages of the site",
  homePage: "Home",
  siteChoice: "Sites in this company",
  siteLabel: (n: number) => `Site ${n}`,
  historyHeading: "Versions",
  historyIntro:
    "Every saved version of the site. You can look at any of them; none of this changes the site.",
  historyNav: "Versions of the site",
  versionLabel: (n: number) => `Version ${n}`,
  latest: "latest",
  showing: "Showing",
  viewVersion: (n: number) => `Look at version ${n}`,
  backToLatest: "Back to the latest version",
  viewingOld: (n: number, latest: number) =>
    `You are looking at version ${n}. The latest is version ${latest}.`,
  versionMissing:
    "That version does not exist, so the latest version is shown instead.",
  historyTruncated: (n: number) => `Only the newest ${n} versions are listed.`,
  noSummary: "No description",
  readOnly: "Read only: you can look, you cannot change anything here.",
} as const;
