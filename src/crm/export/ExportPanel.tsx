"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import authStyles from "../auth/auth.module.css";
import type { Role } from "../auth/membership";
import type { CheckExportOutcome } from "./check";
import { checkExportRequest } from "./check-request";
import type { ExportOutcome, ExportStatus } from "./export-access";
import { EXPORT, formatBytes } from "./strings";
import styles from "./export.module.css";

export interface ExportActions {
  /** Default: the browser's call to the check route (`checkExportRequest`). Tests pass a fake. */
  check?: (request: unknown) => Promise<CheckExportOutcome>;
  open: (request: unknown) => Promise<ExportOutcome>;
  close: (request: unknown) => Promise<ExportOutcome>;
  request: (request: unknown) => Promise<ExportOutcome>;
  decline: (request: unknown) => Promise<ExportOutcome>;
  fulfil: (request: unknown) => Promise<ExportOutcome>;
}

/** Where the download form posts (a Pages Router route, `src/pages/api/export/download.ts`). */
export const DOWNLOAD_PATH = "/api/export/download";

const dateFormat = new Intl.DateTimeFormat("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
});

/**
 * Exporting a company's sites (P9.8b): who may, the check that warns before a
 * download, and the history. What a person may do is the server's answer
 * (`ExportStatus`), never worked out here; every action is checked again by
 * the server and the database.
 */
export function ExportPanel({
  companyId,
  role,
  sites,
  status,
  failed,
  actions,
  initialSiteId,
}: {
  companyId: string;
  role: Role;
  sites: { id: string; name: string }[];
  status: ExportStatus;
  /** Why the download route sent the person back (`?failed=`). */
  failed: string | null;
  actions: ExportActions;
  initialSiteId?: string | null;
}) {
  const router = useRouter();
  const id = useId();
  const [pending, start] = useTransition();
  const [siteId, setSiteId] = useState(
    sites.find((site) => site.id === initialSiteId)?.id ?? sites[0]?.id ?? "",
  );
  const [checked, setChecked] = useState<CheckExportOutcome | null>(null);
  const [requestNote, setRequestNote] = useState("");
  const [declineNote, setDeclineNote] = useState("");
  const [error, setError] = useState<string | null>(null);

  const returned =
    failed !== null && Object.hasOwn(EXPORT.returned, failed)
      ? EXPORT.returned[failed]
      : null;
  const shownError = error ?? (checked === null ? returned : null);
  const admin = role === "admin";
  const site = sites.find((s) => s.id === siteId) ?? sites[0];

  function step(job: () => Promise<ExportOutcome>) {
    start(async () => {
      const out = await job();
      if (out.ok) {
        setError(null);
        setRequestNote("");
        setDeclineNote("");
        router.refresh();
      } else {
        setError(EXPORT.failure[out.code]);
      }
    });
  }

  function check() {
    if (!site) return;
    setError(null);
    setChecked(null);
    start(async () => {
      const out = await (actions.check ?? checkExportRequest)({
        companyId,
        siteId: site.id,
      });
      setChecked(out);
      if (!out.ok && out.code !== "forms") setError(EXPORT.failure[out.code]);
    });
  }

  const stateLine = admin
    ? EXPORT.state.admin
    : role === "team"
      ? EXPORT.state.team
      : status.mayExport
        ? EXPORT.state.clientOpen
        : status.request === "open"
          ? EXPORT.state.clientWaiting
          : EXPORT.state.clientClosed;

  return (
    <section aria-labelledby={`${id}-h`} className={styles.panel}>
      <h2 id={`${id}-h`} className={styles.heading}>
        {EXPORT.title}
      </h2>
      <p
        className={styles.stateLine}
        data-open={!admin && status.mayExport ? "true" : undefined}
        data-waiting={!admin && status.request === "open" ? "true" : undefined}
      >
        {stateLine}
      </p>
      {shownError ? (
        <p role="alert" className={authStyles.error}>
          {shownError}
        </p>
      ) : null}

      {admin ? (
        <>
          <p className={authStyles.hint}>
            {status.access === "open"
              ? EXPORT.state.adminAccessOpen
              : EXPORT.state.adminAccessClosed}
          </p>
          {status.request === "open" ? (
            <p className={authStyles.hint}>
              <strong>{EXPORT.state.adminRequest}</strong>
            </p>
          ) : null}
          <div className={styles.actions}>
            <button
              type="button"
              className={authStyles.secondaryButton}
              disabled={pending}
              onClick={() =>
                step(() =>
                  status.access === "open"
                    ? actions.close({ companyId })
                    : actions.open({ companyId }),
                )
              }
            >
              {status.access === "open"
                ? EXPORT.buttons.stop
                : EXPORT.buttons.allow}
            </button>
          </div>
          {status.request === "open" ? (
            <div className={authStyles.form}>
              <div className={authStyles.field}>
                <label htmlFor={`${id}-decline`} className={authStyles.label}>
                  {EXPORT.fields.declineNote}
                </label>
                <textarea
                  id={`${id}-decline`}
                  className={authStyles.control}
                  rows={2}
                  maxLength={2000}
                  value={declineNote}
                  onChange={(e) => setDeclineNote(e.target.value)}
                />
              </div>
              <div className={styles.actions}>
                <button
                  type="button"
                  className={authStyles.secondaryButton}
                  disabled={pending}
                  onClick={() => {
                    const note = declineNote.trim();
                    if (!note) {
                      setError(EXPORT.fieldRequired(EXPORT.fields.declineNote));
                      return;
                    }
                    step(() => actions.decline({ companyId, note }));
                  }}
                >
                  {EXPORT.buttons.decline}
                </button>
                <button
                  type="button"
                  className={authStyles.secondaryButton}
                  disabled={pending}
                  onClick={() => step(() => actions.fulfil({ companyId }))}
                >
                  {EXPORT.buttons.fulfil}
                </button>
              </div>
            </div>
          ) : null}
        </>
      ) : null}

      {status.mayRequest ? (
        <form
          className={authStyles.form}
          onSubmit={(event) => {
            event.preventDefault();
            step(() =>
              actions.request({
                companyId,
                note: requestNote.trim() || null,
              }),
            );
          }}
        >
          <div className={authStyles.field}>
            <label htmlFor={`${id}-request`} className={authStyles.label}>
              {EXPORT.fields.requestNote}
            </label>
            <textarea
              id={`${id}-request`}
              className={authStyles.control}
              rows={2}
              maxLength={2000}
              value={requestNote}
              onChange={(e) => setRequestNote(e.target.value)}
            />
          </div>
          <button
            type="submit"
            className={authStyles.primaryButton}
            disabled={pending}
          >
            {pending ? EXPORT.buttons.working : EXPORT.buttons.request}
          </button>
        </form>
      ) : null}

      {status.mayExport ? (
        sites.length === 0 ? (
          <p className={authStyles.hint}>{EXPORT.noSite}</p>
        ) : (
          <div className={authStyles.form}>
            {sites.length > 1 ? (
              <div className={authStyles.field}>
                <label htmlFor={`${id}-site`} className={authStyles.label}>
                  {EXPORT.fields.site}
                </label>
                <select
                  id={`${id}-site`}
                  className={authStyles.control}
                  value={siteId}
                  onChange={(e) => {
                    setSiteId(e.target.value);
                    setChecked(null);
                    setError(null);
                  }}
                >
                  {sites.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <p className={authStyles.hint}>{site?.name}</p>
            )}
            <button
              type="button"
              className={authStyles.primaryButton}
              disabled={pending}
              onClick={check}
            >
              {pending && checked === null
                ? EXPORT.buttons.checking
                : EXPORT.buttons.check}
            </button>
          </div>
        )
      ) : null}

      {checked?.ok && site ? (
        <section aria-labelledby={`${id}-sum`} className={styles.summary}>
          <h2 id={`${id}-sum`}>{EXPORT.summary.heading}</h2>
          <p>{EXPORT.summary.line(checked.siteName, checked.version)}</p>
          <ul className={styles.facts}>
            <li>{EXPORT.summary.files(checked.fileCount)}</li>
            <li>{EXPORT.summary.media(checked.mediaCount)}</li>
            <li>{EXPORT.summary.size(formatBytes(checked.totalBytes))}</li>
          </ul>
          {checked.large ? (
            <p role="status" className={styles.large}>
              {EXPORT.summary.large(formatBytes(checked.totalBytes))}
            </p>
          ) : null}
          <p className={authStyles.hint}>{EXPORT.summary.layout}</p>
          <form method="post" action={DOWNLOAD_PATH}>
            <input type="hidden" name="companyId" value={companyId} />
            <input type="hidden" name="siteId" value={site.id} />
            <button type="submit" className={authStyles.primaryButton}>
              {EXPORT.buttons.download}
            </button>
          </form>
        </section>
      ) : null}

      {checked && !checked.ok && checked.code === "forms" && site ? (
        <section aria-labelledby={`${id}-forms`} className={styles.problems}>
          <h2 id={`${id}-forms`}>{EXPORT.forms.heading}</h2>
          <p>{EXPORT.forms.intro}</p>
          <div
            className={styles.tableWrap}
            tabIndex={0}
            role="region"
            aria-label={EXPORT.forms.tableLabel}
          >
            <table className={styles.table}>
              <thead>
                <tr>
                  <th scope="col">{EXPORT.forms.page}</th>
                  <th scope="col">{EXPORT.forms.address}</th>
                  <th scope="col">{EXPORT.forms.reason}</th>
                </tr>
              </thead>
              <tbody>
                {checked.problems.map((p, i) => (
                  <tr key={`${p.page}-${i}`}>
                    <td>
                      <code>{p.page}</code>
                    </td>
                    <td>
                      {p.action ? <code>{p.action}</code> : EXPORT.forms.none}
                    </td>
                    <td>{p.problem}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Link
            className={authStyles.link}
            href={`/sites/${encodeURIComponent(site.id)}/editor`}
          >
            {EXPORT.buttons.openEditor}
          </Link>
        </section>
      ) : null}

      {role !== "team" ? (
        <section aria-labelledby={`${id}-log`} className={styles.panel}>
          <h2 id={`${id}-log`} className={styles.heading}>
            {EXPORT.log.heading}
          </h2>
          {status.log.length === 0 ? (
            <p className={authStyles.hint}>{EXPORT.log.empty}</p>
          ) : (
            <div
              className={styles.tableWrap}
              tabIndex={0}
              role="region"
              aria-label={EXPORT.log.tableLabel}
            >
              <table className={styles.table} aria-labelledby={`${id}-log`}>
                <thead>
                  <tr>
                    <th scope="col">{EXPORT.log.when}</th>
                    <th scope="col">{EXPORT.log.who}</th>
                    <th scope="col">{EXPORT.log.what}</th>
                    <th scope="col">{EXPORT.log.details}</th>
                  </tr>
                </thead>
                <tbody>
                  {status.log.map((row) => (
                    <tr key={row.id}>
                      <td>{dateFormat.format(new Date(row.createdAt))}</td>
                      <td>
                        {row.actorRole
                          ? EXPORT.log.roles[row.actorRole]
                          : EXPORT.log.unknown}
                      </td>
                      <td>{EXPORT.log.kinds[row.kind]}</td>
                      <td>
                        {[
                          row.kind === "exported" &&
                          row.version !== null &&
                          row.totalBytes !== null &&
                          row.fileCount !== null &&
                          row.large !== null
                            ? EXPORT.log.export(
                                row.version,
                                formatBytes(row.totalBytes),
                                row.fileCount,
                                row.large,
                              )
                            : null,
                          row.note,
                        ]
                          .filter(Boolean)
                          .join(". ")}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </section>
  );
}
