"use client";

import { useId, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { CompanyCard } from "./CompanyList";
import { companyAction } from "./company-actions";
import { companyHref } from "./links";
import type { PortalCompany } from "./companies";
import { PORTAL } from "./strings";

const T = PORTAL.company;

type Dialog =
  | { operation: "create" }
  | { operation: "rename" | "delete"; company: PortalCompany };

export function CompanyManager({
  companies,
  deleted,
}: {
  companies: PortalCompany[];
  deleted: PortalCompany[];
}) {
  const router = useRouter();
  const nameId = useId();
  const errorId = `${nameId}-error`;
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  function open(value: Dialog) {
    setError("");
    setName(value.operation === "rename" ? value.company.name : "");
    setDialog(value);
  }
  // The Dialog returns focus to the button that opened it when it closes.
  function close() {
    setDialog(null);
  }
  async function submit() {
    if (!dialog || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await companyAction({
        operation: dialog.operation,
        companyId:
          dialog.operation === "create" ? undefined : dialog.company.id,
        name,
        previousName:
          dialog.operation === "rename" ? dialog.company.name : undefined,
      });
      if (!result.ok) {
        setError(result.error);
        return;
      }
      const operation = dialog.operation;
      close();
      setStatus(
        operation === "delete"
          ? T.deleted
          : operation === "rename"
            ? T.renamed
            : T.created,
      );
      router.refresh();
      if (operation === "delete") headingRef.current?.focus();
    } catch {
      setError(T.saveFailed);
    } finally {
      setBusy(false);
    }
  }
  async function restore(company: PortalCompany) {
    if (busy) return;
    setBusy(true);
    setStatus("");
    try {
      const result = await companyAction({
        operation: "restore",
        companyId: company.id,
      });
      setStatus(result.ok ? T.restored(company.name) : result.error);
      if (result.ok) {
        router.refresh();
        headingRef.current?.focus();
      }
    } catch {
      setStatus(T.restoreFailed);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <p role="status" aria-live="polite" className="min-h-6 text-sm">
        {status}
      </p>
      <Button onClick={() => open({ operation: "create" })}>{T.create}</Button>
      <h2
        ref={headingRef}
        tabIndex={-1}
        className="mt-5 mb-2 text-lg font-semibold"
      >
        {PORTAL.listTitle}
      </h2>
      {companies.length === 0 ? (
        <p>{T.none}</p>
      ) : (
        <ul className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-2 p-0">
          {companies.map((company) => (
            <li key={company.id}>
              <CompanyCard name={company.name} href={companyHref(company.id)}>
                <Button
                  variant="outline"
                  size="sm"
                  aria-label={T.editLabel(company.name)}
                  onClick={() => open({ operation: "rename", company })}
                >
                  {T.edit}
                </Button>
                <Button
                  variant="destructive"
                  size="sm"
                  aria-label={T.deleteLabel(company.name)}
                  onClick={() => open({ operation: "delete", company })}
                >
                  {T.delete}
                </Button>
              </CompanyCard>
            </li>
          ))}
        </ul>
      )}
      <h2 className="mt-5 mb-2 text-lg font-semibold">{T.deletedHeading}</h2>
      {deleted.length === 0 ? (
        <p>{T.noneDeleted}</p>
      ) : (
        <ul className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-2 p-0">
          {deleted.map((company) => (
            <li key={company.id}>
              <CompanyCard name={company.name}>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  aria-label={T.restoreLabel(company.name)}
                  onClick={() => restore(company)}
                >
                  {T.restore}
                </Button>
              </CompanyCard>
            </li>
          ))}
        </ul>
      )}
      <Dialog
        open={dialog !== null}
        onOpenChange={(next) => {
          // A save in progress cannot be cancelled.
          if (!next && !busy) close();
        }}
      >
        {dialog ? (
          <DialogContent showCloseButton={false}>
            <form
              className="grid gap-6"
              onSubmit={(event) => {
                event.preventDefault();
                void submit();
              }}
            >
              <DialogHeader>
                <DialogTitle>
                  {dialog.operation === "create"
                    ? T.createTitle
                    : dialog.operation === "rename"
                      ? T.editTitle
                      : T.deleteTitle(dialog.company.name)}
                </DialogTitle>
                {dialog.operation === "delete" ? (
                  <DialogDescription>{T.deleteWarning}</DialogDescription>
                ) : null}
              </DialogHeader>
              <Field data-invalid={error ? "true" : undefined}>
                <FieldLabel htmlFor={nameId}>{T.nameLabel}</FieldLabel>
                <Input
                  id={nameId}
                  value={name}
                  maxLength={120}
                  onChange={(event) => setName(event.target.value)}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? errorId : undefined}
                />
                {error ? <FieldError id={errorId}>{error}</FieldError> : null}
              </Field>
              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={busy}
                  onClick={close}
                >
                  {T.cancel}
                </Button>
                <Button
                  type="submit"
                  variant={
                    dialog.operation === "delete" ? "destructive" : "default"
                  }
                  disabled={
                    busy ||
                    (dialog.operation === "delete" &&
                      name !== dialog.company.name)
                  }
                >
                  {busy
                    ? T.saving
                    : dialog.operation === "delete"
                      ? T.confirmDelete
                      : T.save}
                </Button>
              </DialogFooter>
            </form>
          </DialogContent>
        ) : null}
      </Dialog>
    </>
  );
}
