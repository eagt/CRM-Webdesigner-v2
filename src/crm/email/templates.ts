/**
 * Email templates (P6.5): our own code, no provider-hosted templates. Each one
 * returns `{ subject, html, text }` before any adapter is called. Plain string
 * building with every value escaped (`escapeHtml`), a single-column table
 * layout with inline styles (the only styling email clients agree on), and a
 * text version with the same facts. No script, no remote font, no tracking.
 *
 * What is brand-specific (agency name, logo, support address) arrives in
 * `EmailBrand`, read from `organisation_settings`; nothing agency-specific is
 * written here.
 */

export type NotificationKind =
  | "review_requested"
  | "comment_added"
  | "review_approved"
  | "changes_requested"
  | "text_edit_rejected";

export interface EmailBrand {
  agencyName: string;
  /** An absolute, public address of the logo, or `null` for none. */
  logoUrl: string | null;
  supportEmail: string | null;
}

export interface NotificationContext {
  kind: NotificationKind;
  brand: EmailBrand;
  companyName: string;
  /** The site the review is about, as the portal shows it ("Site 1"). */
  siteLabel: string;
  /** The version the review is about. */
  version: number;
  /** Who acted by name: the agency's name, or the client's company name. */
  actorLabel: string;
  /** The page to open, or `null` when the app's address is not configured. */
  link: string | null;
  /** The comment, or the note on a review step. */
  excerpt: string | null;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
}

const EXCERPT_MAX = 400;

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** One line, no control characters: safe in a subject header. */
const LINE_BREAKS_AND_CONTROLS = new RegExp(
  "[\\u0000-\\u001f\\u007f-\\u009f\\u2028\\u2029]+",
  "g",
);

/** One line, no control characters: safe in a subject header. */
export function singleLine(value: string): string {
  return value.replace(LINE_BREAKS_AND_CONTROLS, " ").trim();
}

function shorten(value: string, max: number): string {
  const text = value.trim();
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/** Only an https or http address may become a link or an image source. */
function safeUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : null;
  } catch {
    return null;
  }
}

const WORDS: Record<
  NotificationKind,
  { subject: string; heading: string; line: string; button: string }
> = {
  review_requested: {
    subject: "Version {v} review requested",
    heading: "A review is waiting for you",
    line: "{actor} has sent you a review request for {site} (Version {v}){of}.",
    button: "Open the review",
  },
  comment_added: {
    subject: "Version {v} has a new comment",
    heading: "There is a new comment",
    line: "{actor} left a comment on {site} (Version {v}){of}.",
    button: "Read the comment",
  },
  review_approved: {
    subject: "Version {v} approved",
    heading: "The changes were approved",
    line: "{actor} approved {site} (Version {v}){of}.",
    button: "Open the company",
  },
  changes_requested: {
    subject: "Version {v} changes requested",
    heading: "Changes were requested",
    line: "{actor} has sent changes for {site} (Version {v}){of}, for your review and implementation.",
    button: "See what is asked",
  },
  text_edit_rejected: {
    subject: "Text change not approved",
    heading: "A text change was not approved",
    line: "{actor} could not approve your change to the words of {site}{of}. The note says why.",
    button: "Open the company",
  },
};

const BODY = "font-family:Arial,Helvetica,sans-serif;color:#1a1a1a;";

export function renderNotification(
  context: NotificationContext,
): RenderedEmail {
  const words = WORDS[context.kind];
  const agency = singleLine(context.brand.agencyName);
  const company = singleLine(context.companyName);
  const actor = singleLine(context.actorLabel);
  const site = singleLine(context.siteLabel);
  const version = String(context.version);
  // When the client is named by its company, do not say the company twice.
  const of = actor === company ? "" : ` of ${company}`;
  // One pass, so a name that looks like a placeholder is never filled in again.
  const fill = (template: string, escape: (text: string) => string) =>
    template.replace(/\{(actor|site|v|of)\}/g, (_, key: string) =>
      escape(
        key === "actor"
          ? actor
          : key === "site"
            ? site
            : key === "v"
              ? version
              : of,
      ),
    );
  const sentence = (escape: (text: string) => string) =>
    fill(words.line, escape);
  const link = safeUrl(context.link);
  const logo = safeUrl(context.brand.logoUrl);
  const support = context.brand.supportEmail;
  const excerpt = context.excerpt
    ? shorten(context.excerpt, EXCERPT_MAX)
    : null;

  const subject = shorten(
    singleLine(
      `${fill(words.subject, (text) => text)}: ${company}, ${site} (${agency})`,
    ),
    200,
  );

  const quote = excerpt
    ? `<blockquote style="margin:16px 0;padding:8px 16px;border-left:4px solid #c8c8c8;white-space:pre-wrap;">${escapeHtml(excerpt)}</blockquote>`
    : "";
  const button = link
    ? `<p style="margin:24px 0;"><a href="${escapeHtml(link)}" style="display:inline-block;padding:12px 20px;background:#1a1a1a;color:#ffffff;text-decoration:none;border-radius:4px;">${escapeHtml(words.button)}</a></p>`
    : `<p style="margin:24px 0;">Sign in to ${escapeHtml(agency)} to open the company.</p>`;
  const logoHtml = logo
    ? `<img src="${escapeHtml(logo)}" alt="${escapeHtml(agency)}" height="40" style="display:block;height:40px;max-width:200px;margin-bottom:16px;">`
    : `<p style="margin:0 0 16px;font-size:18px;font-weight:bold;">${escapeHtml(agency)}</p>`;
  const footerHtml = [
    `Sent by ${escapeHtml(agency)} about the company ${escapeHtml(company)}.`,
    support
      ? `Questions? Write to <a href="mailto:${escapeHtml(support)}">${escapeHtml(support)}</a>.`
      : null,
  ]
    .filter(Boolean)
    .join("<br>");

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px;background:#f4f4f4;${BODY}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:6px;">
<tr><td style="padding:24px;${BODY}">
${logoHtml}
<h1 style="margin:0 0 12px;font-size:20px;">${escapeHtml(words.heading)}</h1>
<p style="margin:0;font-size:16px;line-height:1.5;">${sentence(escapeHtml)}</p>
${quote}
${button}
<p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e0e0e0;font-size:13px;line-height:1.5;color:#555555;">${footerHtml}</p>
</td></tr></table>
</body></html>`;

  const text = [
    agency,
    "",
    words.heading,
    "",
    sentence((value) => value),
    excerpt ? `\n> ${excerpt.replace(/\n/g, "\n> ")}\n` : null,
    link
      ? `${words.button}: ${link}`
      : `Sign in to ${agency} to open the company.`,
    "",
    "--",
    `Sent by ${agency} about the company ${company}.`,
    support ? `Questions? Write to ${support}.` : null,
  ]
    .filter((line) => line !== null)
    .join("\n");

  return { subject, html, text };
}

/**
 * The message behind the admin's "send test email" button. Not a notification
 * kind: it is never queued in the outbox.
 */
export function renderTestEmail(brand: EmailBrand): RenderedEmail {
  const agency = singleLine(brand.agencyName);
  const subject = shorten(`Test email from ${agency}`, 200);
  const line = `This is a test email from ${agency}. If you can read it, email is set up correctly.`;
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:24px;background:#f4f4f4;${BODY}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:6px;">
<tr><td style="padding:24px;${BODY}">
<p style="margin:0 0 16px;font-size:18px;font-weight:bold;">${escapeHtml(agency)}</p>
<h1 style="margin:0 0 12px;font-size:20px;">Test email</h1>
<p style="margin:0;font-size:16px;line-height:1.5;">${escapeHtml(line)}</p>
</td></tr></table>
</body></html>`;
  const text = [agency, "", "Test email", "", line].join("\n");
  return { subject, html, text };
}
