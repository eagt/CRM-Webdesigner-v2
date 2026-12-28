/** What leaves our servers about a failure. Nothing else is ever sent. */
export type MonitoringEvent = {
  /** Error class name, e.g. `TypeError`. */
  name: string;
  /** Scrubbed and cut: no email, token, id or long quoted text. */
  message: string;
  /** Scrubbed stack: relative file paths only. */
  stack?: string;
  /** A short fixed label of where it happened, e.g. `live:load-published-site`. */
  where?: string;
  /** The route, with ids as `:id` and no query. */
  path?: string;
  /** Next.js's id for the error, to match it to a server log line. */
  digest?: string;
  level: "error" | "warning";
};

/** Where an event goes. An adapter must never throw. */
export interface ErrorReporter {
  report(event: MonitoringEvent): Promise<void>;
}

/** What the caller may say about a failure (all of it is scrubbed). */
export type ErrorContext = {
  where?: string;
  path?: string;
  digest?: string;
  level?: MonitoringEvent["level"];
};
