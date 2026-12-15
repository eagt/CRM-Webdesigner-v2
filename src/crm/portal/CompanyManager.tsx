"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import authStyles from "../auth/auth.module.css";
import styles from "./portal.module.css";
import { companyAction } from "./company-actions";
import { projectHref } from "./links";
import type { PortalProject } from "./projects";
import { PORTAL } from "./strings";

const T = PORTAL.company;

type Dialog =
  | { operation: "create" }
  | { operation: "rename" | "delete"; project: PortalProject };

export function CompanyManager({
  projects,
  deleted,
}: {
  projects: PortalProject[];
  deleted: PortalProject[];
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (dialog && dialogRef.current) {
      dialogRef.current.showModal();
      inputRef.current?.focus();
    }
  }, [dialog]);
  function open(value: Dialog) {
    setError("");
    setName(value.operation === "rename" ? value.project.name : "");
    setDialog(value);
  }
  // Closing through the dialog lets the browser return focus to the button
  // that opened it; unmounting an open modal would drop focus to the page.
  function close() {
    dialogRef.current?.close();
    setDialog(null);
  }
  async function submit() {
    if (!dialog || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await companyAction({
        operation: dialog.operation,
        projectId:
          dialog.operation === "create" ? undefined : dialog.project.id,
        name,
        previousName:
          dialog.operation === "rename" ? dialog.project.name : undefined,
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
  async function restore(project: PortalProject) {
    if (busy) return;
    setBusy(true);
    setStatus("");
    try {
      const result = await companyAction({
        operation: "restore",
        projectId: project.id,
      });
      setStatus(result.ok ? T.restored(project.name) : result.error);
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
      <p role="status" aria-live="polite">
        {status}
      </p>
      <button
        className={authStyles.primaryButton}
        onClick={() => open({ operation: "create" })}
      >
        {T.create}
      </button>
      <h2 ref={headingRef} tabIndex={-1} className={styles.heading}>
        {PORTAL.listTitle}
      </h2>
      {projects.length === 0 ? (
        <p>{T.none}</p>
      ) : (
        <ul className={styles.projectList}>
          {projects.map((project) => (
            <li className={styles.projectItem} key={project.id}>
              <Link
                className={authStyles.link}
                href={projectHref(project.id)}
                aria-label={PORTAL.open(project.name)}
              >
                {project.name}
              </Link>
              <button
                className={authStyles.secondaryButton}
                aria-label={T.editLabel(project.name)}
                onClick={() => open({ operation: "rename", project })}
              >
                {T.edit}
              </button>
              <button
                className={authStyles.secondaryButton}
                aria-label={T.deleteLabel(project.name)}
                onClick={() => open({ operation: "delete", project })}
              >
                {T.delete}
              </button>
            </li>
          ))}
        </ul>
      )}
      <h2 className={styles.heading}>{T.deletedHeading}</h2>
      {deleted.length === 0 ? (
        <p>{T.noneDeleted}</p>
      ) : (
        <ul className={styles.projectList}>
          {deleted.map((project) => (
            <li className={styles.projectItem} key={project.id}>
              <span>{project.name}</span>
              <button
                className={authStyles.secondaryButton}
                disabled={busy}
                aria-label={T.restoreLabel(project.name)}
                onClick={() => restore(project)}
              >
                {T.restore}
              </button>
            </li>
          ))}
        </ul>
      )}
      {dialog && (
        <dialog
          ref={dialogRef}
          aria-labelledby="company-dialog-title"
          onCancel={(event) => {
            if (busy) event.preventDefault();
          }}
          onClose={() => setDialog(null)}
        >
          <h2 id="company-dialog-title">
            {dialog.operation === "create"
              ? T.createTitle
              : dialog.operation === "rename"
                ? T.editTitle
                : T.deleteTitle(dialog.project.name)}
          </h2>
          {dialog.operation === "delete" && <p>{T.deleteWarning}</p>}
          <form
            className={authStyles.form}
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
          >
            <div className={authStyles.field}>
              <label className={authStyles.label} htmlFor="company-name">
                {T.nameLabel}
              </label>
              <input
                ref={inputRef}
                className={authStyles.control}
                id="company-name"
                value={name}
                maxLength={120}
                onChange={(event) => setName(event.target.value)}
                aria-invalid={!!error}
                aria-describedby={error ? "company-error" : undefined}
              />
            </div>
            {error && (
              <p id="company-error" role="alert" className={authStyles.error}>
                {error}
              </p>
            )}
            <div className={styles.companyButtons}>
              <button
                className={authStyles.primaryButton}
                disabled={
                  busy ||
                  (dialog.operation === "delete" &&
                    name !== dialog.project.name)
                }
              >
                {busy
                  ? T.saving
                  : dialog.operation === "delete"
                    ? T.confirmDelete
                    : T.save}
              </button>
              <button
                type="button"
                className={authStyles.secondaryButton}
                disabled={busy}
                onClick={close}
              >
                {T.cancel}
              </button>
            </div>
          </form>
        </dialog>
      )}
    </>
  );
}
