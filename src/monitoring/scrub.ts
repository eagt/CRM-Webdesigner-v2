import type { ErrorContext, MonitoringEvent } from "./types";

// X.2: the one place that decides what may leave. Best effort on free text,
// so the rule is: say as little as possible, and cut what looks like a
// person, a secret or a client's words.

const MAX_MESSAGE = 300;
const MAX_STACK = 4000;
const MAX_PATH = 200;

const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const URL_RE = /https?:\/\/[^\s"'<>)]+/g;
const UUID =
  /\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi;
const JWT = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g;
// A long run of key-like characters (api keys, hashes, hex ids).
const LONG_TOKEN = /\b[A-Za-z0-9_-]{24,}\b/g;
const QUOTED = /(["'`])([^"'`\n]{25,})\1/g;

function cleanUrl(raw: string): string {
  try {
    const u = new URL(raw);
    return `${u.protocol}//${u.host}${u.pathname}`;
  } catch {
    return "<url>";
  }
}

export function scrubText(text: string, max = MAX_MESSAGE): string {
  const out = text
    .replace(URL_RE, (m) => cleanUrl(m))
    .replace(EMAIL, "<email>")
    .replace(JWT, "<token>")
    .replace(UUID, "<id>")
    .replace(QUOTED, (_m, q: string) => `${q}<text>${q}`)
    .replace(LONG_TOKEN, "<token>");
  return out.length > max ? `${out.slice(0, max)}…` : out;
}

/** A route as a label: no query, no fragment, ids as `:id`. */
export function scrubPath(path: string): string {
  const bare = path.split(/[?#]/)[0] ?? "";
  return bare.replace(UUID, ":id").slice(0, MAX_PATH);
}

// `/Users/jane/dev/app/src/crm/x.ts` and `/var/task/node_modules/next/a.js`
// both become `src/crm/x.ts` and `node_modules/next/a.js`.
const FILE_PREFIX =
  /(?:[A-Za-z]:)?[/\\][^\s():]*?[/\\](?=(?:src|node_modules|\.next)[/\\])/g;

function scrubStack(stack: string): string {
  const lines = stack
    .split("\n")
    .map((l) => scrubText(l.replace(FILE_PREFIX, ""), 300));
  return lines.join("\n").slice(0, MAX_STACK);
}

/** Turn anything thrown into the only shape that may be sent. */
export function eventFromError(
  error: unknown,
  context: ErrorContext,
): MonitoringEvent {
  let name = "NonError";
  let message: string;
  let stack: string | undefined;
  if (error instanceof Error) {
    name = error.name || "Error";
    message = error.message;
    stack = error.stack;
  } else if (typeof error === "string") {
    message = error;
  } else {
    // An object or number: its content could be anything, so say only the type.
    message = `Non-error thrown (${typeof error})`;
  }
  return {
    name: scrubText(name, 60),
    message: scrubText(message),
    ...(stack ? { stack: scrubStack(stack) } : {}),
    ...(context.where ? { where: scrubText(context.where, 120) } : {}),
    ...(context.path ? { path: scrubPath(context.path) } : {}),
    ...(context.digest ? { digest: scrubText(context.digest, 40) } : {}),
    level: context.level ?? "error",
  };
}
