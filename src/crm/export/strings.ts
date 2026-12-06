/** Every word the export screen shows (P9.8b), in one place. Button labels are Title Case. */
import type { ExportFailure, ExportKind } from "./export-access";

export const EXPORT = {
  title: "Export",
  intro:
    "A zip of the site that runs on any web host, with its content, blog files, redirects and a README that explains how to put it online.",
  openLink: "Export Site",
  back: "Back to Project",
  notFound:
    "This project is not available to you. Check the address, or ask the person who sent it.",
  notAllowed: "You cannot export this project.",
  noSite: "There is no site in this project to export yet.",
  fieldRequired: (label: string) => `${label} is required.`,
  buttons: {
    check: "Check Export",
    checking: "Checking…",
    download: "Download Zip",
    allow: "Allow Client Export",
    stop: "Stop Client Export",
    request: "Request Export",
    decline: "Decline Request",
    fulfil: "Mark Done",
    working: "Working…",
    openEditor: "Open the Editor",
  },
  fields: {
    site: "Site to export",
    requestNote: "Note for the administrator (optional)",
    declineNote: "Reason for declining",
  },
  state: {
    admin: "You can export any site of this project at any time.",
    clientOpen: "The agency has opened export for you. You can export now.",
    clientClosed:
      "Export is not open yet. Ask the agency to open it, for example when you leave your plan.",
    clientWaiting:
      "Your request is with the agency. They will export the site for you or open export for you.",
    team: "Only an administrator can export. Ask one if you need the package.",
    adminAccessOpen: "The client can export by themselves.",
    adminAccessClosed: "The client cannot export by themselves.",
    adminRequest: "The client has asked for an export.",
  },
  summary: {
    heading: "Ready to download",
    line: (siteName: string, version: number) =>
      `${siteName}, version ${version}`,
    files: (n: number) => `${n} ${n === 1 ? "file" : "files"} in the site`,
    media: (n: number) =>
      `${n} ${n === 1 ? "picture or video" : "pictures and videos"}`,
    size: (text: string) => `${text} in all`,
    large: (text: string) =>
      `This package is large (${text}). Downloading it can take a while and some hosts limit the size of an upload.`,
    layout:
      "In the zip: README.md, the site folder (upload its contents to your host) and the data folder (never upload it).",
  },
  forms: {
    heading: "A form cannot be exported yet",
    intro:
      "These forms would send messages somewhere that stops working after the export. Change each form's address to a form service of your own in the editor, then check again.",
    page: "Page file",
    address: "Address",
    reason: "Reason",
    none: "(no address)",
    tableLabel: "Forms that cannot be exported",
  },
  failure: {
    invalid: "That request was not valid.",
    not_found: "This site is not available to you.",
    not_allowed: "You cannot export this site.",
    wrong_state: "This has already changed. The page shows what is current.",
    failed: "The export could not be made. Try again.",
    fonts:
      "A font for the site could not be downloaded, so the export was not made. Try again in a few minutes. If it keeps happening, tell the person who looks after this system.",
  } satisfies Record<ExportFailure | "failed" | "fonts", string>,
  log: {
    heading: "Export history",
    empty: "Nothing has been exported or requested yet.",
    tableLabel: "Export history table",
    when: "When",
    who: "Who",
    what: "What",
    details: "Details",
    roles: { admin: "Administrator", team: "Team", client: "Client" },
    unknown: "Someone",
    kinds: {
      access_opened: "Opened export for the client",
      access_closed: "Closed export for the client",
      requested: "Asked for an export",
      declined: "Declined the request",
      fulfilled: "Marked the request done",
      exported: "Exported a site",
    } satisfies Record<ExportKind, string>,
    export: (version: number, size: string, files: number, large: boolean) =>
      `Version ${version}, ${size}, ${files} ${files === 1 ? "file" : "files"}${large ? ", large" : ""}`,
  },
  /** Shown when the download route sends the person back. */
  returned: {
    forms: "A form cannot be exported yet. Check the export to see which.",
    not_allowed: "You cannot export this site.",
    not_found: "This site is not available to you.",
    failed: "The export could not be made. Try again.",
    fonts:
      "A font for the site could not be downloaded, so the export was not made. Try again in a few minutes. If it keeps happening, tell the person who looks after this system.",
    invalid: "That request was not valid.",
  } as Record<string, string>,
} as const;

/** `1.5 MB`, with one decimal above 1 MB and none below. */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} kB`;
  if (bytes < 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
}
