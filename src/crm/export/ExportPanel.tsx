"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState, useTransition } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { SectionTitle } from "../PageFrame";
import type { Role } from "../auth/membership";
import type { CheckExportOutcome } from "./check";
import { checkExportRequest } from "./check-request";
import type { ExportOutcome, ExportStatus } from "./export-access";
import { EXPORT, formatBytes } from "./strings";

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

/** Long names and addresses break inside the cell instead of widening the table (320px). */
const WRAP = "whitespace-normal [overflow-wrap:anywhere]";
/**
 * Narrow screens may break a word so the whole row fits (320px); from 640px up
 * words stay whole (`break-words` does not shrink a column's minimum width).
 */
const WORDS = "whitespace-normal [overflow-wrap:anywhere] sm:break-words";

/** Open and waiting read as success and warning, as on the import screens (tokens only). */
const TONE = {
  success:
    "border-[var(--crm-color-success)] bg-[var(--crm-color-success-bg)] text-[var(--crm-color-success)]",
  warning:
    "border-[var(--crm-color-warning)] bg-[var(--crm-color-warning-bg)] text-[var(--crm-color-warning)]",
  successBorder: "ring-2 ring-[var(--crm-color-success)]",
} as const;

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
  const siteItems = sites.map((s) => ({ value: s.id, label: s.name }));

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
  const stateTone =
    !admin && status.mayExport
      ? TONE.success
      : !admin && status.request === "open"
        ? TONE.warning
        : "";

  return (
    <section aria-labelledby={`${id}-h`} className="flex flex-col gap-4">
      <SectionTitle id={`${id}-h`} className="mt-4">
        {EXPORT.title}
      </SectionTitle>
      <Alert role="note" className={stateTone}>
        {stateLine}
      </Alert>
      {shownError ? <Alert variant="destructive">{shownError}</Alert> : null}

      {admin ? (
        <>
          <p className="m-0 text-muted-foreground">
            {status.access === "open"
              ? EXPORT.state.adminAccessOpen
              : EXPORT.state.adminAccessClosed}
          </p>
          {status.request === "open" ? (
            <p className="m-0 font-semibold">{EXPORT.state.adminRequest}</p>
          ) : null}
          <div className="flex flex-wrap items-start gap-3">
            <Button
              type="button"
              variant="outline"
              size="lg"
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
            </Button>
          </div>
          {status.request === "open" ? (
            <FieldGroup className="gap-4">
              <Field>
                <FieldLabel htmlFor={`${id}-decline`}>
                  {EXPORT.fields.declineNote}
                </FieldLabel>
                <Textarea
                  id={`${id}-decline`}
                  rows={2}
                  maxLength={2000}
                  value={declineNote}
                  onChange={(e) => setDeclineNote(e.target.value)}
                />
              </Field>
              <div className="flex flex-wrap items-start gap-3">
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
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
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="lg"
                  disabled={pending}
                  onClick={() => step(() => actions.fulfil({ companyId }))}
                >
                  {EXPORT.buttons.fulfil}
                </Button>
              </div>
            </FieldGroup>
          ) : null}
        </>
      ) : null}

      {status.mayRequest ? (
        <form
          noValidate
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
          <FieldGroup className="gap-4">
            <Field>
              <FieldLabel htmlFor={`${id}-request`}>
                {EXPORT.fields.requestNote}
              </FieldLabel>
              <Textarea
                id={`${id}-request`}
                rows={2}
                maxLength={2000}
                value={requestNote}
                onChange={(e) => setRequestNote(e.target.value)}
              />
            </Field>
            <Button
              type="submit"
              size="lg"
              disabled={pending}
              className="self-start"
            >
              {pending ? EXPORT.buttons.working : EXPORT.buttons.request}
            </Button>
          </FieldGroup>
        </form>
      ) : null}

      {status.mayExport ? (
        sites.length === 0 ? (
          <p className="m-0 text-muted-foreground">{EXPORT.noSite}</p>
        ) : (
          <FieldGroup className="gap-4">
            {sites.length > 1 ? (
              <Field>
                <FieldLabel htmlFor={`${id}-site`}>
                  {EXPORT.fields.site}
                </FieldLabel>
                <Select
                  items={siteItems}
                  value={siteId}
                  onValueChange={(value) => {
                    setSiteId(String(value ?? ""));
                    setChecked(null);
                    setError(null);
                  }}
                >
                  <SelectTrigger id={`${id}-site`} className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {sites.map((s) => (
                      <SelectItem key={s.id} value={s.id}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : (
              <p className="m-0 text-muted-foreground [overflow-wrap:anywhere]">
                {site?.name}
              </p>
            )}
            <Button
              type="button"
              size="lg"
              disabled={pending}
              onClick={check}
              className="self-start"
            >
              {pending && checked === null
                ? EXPORT.buttons.checking
                : EXPORT.buttons.check}
            </Button>
          </FieldGroup>
        )
      ) : null}

      {checked?.ok && site ? (
        <Card
          role="region"
          aria-labelledby={`${id}-sum`}
          className={`gap-3 px-4 ${TONE.successBorder}`}
        >
          <SectionTitle id={`${id}-sum`}>{EXPORT.summary.heading}</SectionTitle>
          <p className="m-0 [overflow-wrap:anywhere]">
            {EXPORT.summary.line(checked.siteName, checked.version)}
          </p>
          <ul className="m-0 list-disc ps-5">
            <li>{EXPORT.summary.files(checked.fileCount)}</li>
            <li>{EXPORT.summary.media(checked.mediaCount)}</li>
            <li>{EXPORT.summary.size(formatBytes(checked.totalBytes))}</li>
          </ul>
          {checked.large ? (
            <Alert role="status" className={TONE.warning}>
              {EXPORT.summary.large(formatBytes(checked.totalBytes))}
            </Alert>
          ) : null}
          <p className="m-0 text-muted-foreground">{EXPORT.summary.layout}</p>
          <form method="post" action={DOWNLOAD_PATH}>
            <input type="hidden" name="companyId" value={companyId} />
            <input type="hidden" name="siteId" value={site.id} />
            <Button type="submit" size="lg">
              {EXPORT.buttons.download}
            </Button>
          </form>
        </Card>
      ) : null}

      {checked && !checked.ok && checked.code === "forms" && site ? (
        <Card
          role="region"
          aria-labelledby={`${id}-forms`}
          className="gap-3 px-4 ring-destructive/40"
        >
          <SectionTitle id={`${id}-forms`}>{EXPORT.forms.heading}</SectionTitle>
          <p className="m-0">{EXPORT.forms.intro}</p>
          <Table>
            <TableCaption className="sr-only">
              {EXPORT.forms.tableLabel}
            </TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">{EXPORT.forms.page}</TableHead>
                <TableHead scope="col">{EXPORT.forms.address}</TableHead>
                <TableHead scope="col">{EXPORT.forms.reason}</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {checked.problems.map((p, i) => (
                <TableRow key={`${p.page}-${i}`}>
                  <TableCell className={WRAP}>
                    <code>{p.page}</code>
                  </TableCell>
                  <TableCell className={WRAP}>
                    {p.action ? <code>{p.action}</code> : EXPORT.forms.none}
                  </TableCell>
                  <TableCell className={WRAP}>{p.problem}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <Button
            variant="outline"
            size="lg"
            className="self-start"
            render={
              <Link href={`/sites/${encodeURIComponent(site.id)}/editor`} />
            }
          >
            {EXPORT.buttons.openEditor}
          </Button>
        </Card>
      ) : null}

      {role !== "team" ? (
        <section aria-labelledby={`${id}-log`} className="flex flex-col gap-3">
          <SectionTitle id={`${id}-log`} className="mt-4">
            {EXPORT.log.heading}
          </SectionTitle>
          {status.log.length === 0 ? (
            <p className="m-0 text-muted-foreground">{EXPORT.log.empty}</p>
          ) : (
            <Table aria-labelledby={`${id}-log`}>
              <TableCaption className="sr-only">
                {EXPORT.log.tableLabel}
              </TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">{EXPORT.log.when}</TableHead>
                  <TableHead scope="col">{EXPORT.log.who}</TableHead>
                  <TableHead scope="col">{EXPORT.log.what}</TableHead>
                  <TableHead scope="col">{EXPORT.log.details}</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {status.log.map((row) => (
                  <TableRow key={row.id}>
                    <TableCell className={WORDS}>
                      {dateFormat.format(new Date(row.createdAt))}
                    </TableCell>
                    <TableCell className={WORDS}>
                      {row.actorRole
                        ? EXPORT.log.roles[row.actorRole]
                        : EXPORT.log.unknown}
                    </TableCell>
                    <TableCell className={WORDS}>
                      {EXPORT.log.kinds[row.kind]}
                    </TableCell>
                    <TableCell className={WORDS}>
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
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </section>
      ) : null}
    </section>
  );
}
