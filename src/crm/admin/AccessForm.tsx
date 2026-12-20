"use client";

import { useActionState, useId } from "react";
import { savePersonAccessAction } from "./actions";
import { CopyLink } from "./CopyLink";
import type { CompanyAccessView } from "./admin";
import { IDLE, type AdminFormState } from "./form-state";
import styles from "../auth/auth.module.css";
import admin from "./admin.module.css";

/** What each right allows, in the words the brief uses. */
export const CAPABILITY_LABEL: Record<string, { label: string; hint: string }> =
  {
    design_tokens: {
      label: "Change the design",
      hint: "Colours, fonts and spacing.",
    },
    add_reorder: {
      label: "Add and reorder sections",
      hint: "And pages.",
    },
    delete: {
      label: "Delete",
      hint: "Remove sections, pages, media and links.",
    },
    publish: {
      label: "Publish and unpublish",
      hint: "Change whether the site is live.",
    },
    restore: {
      label: "Restore an earlier version",
      hint: "Copies an old version on top of the current one.",
    },
  };

type Action = (
  previous: AdminFormState,
  data: FormData,
) => Promise<AdminFormState>;

/**
 * One person's access to one company (P5.6): on or off the company, the
 * rights of a team member, and which sections of each site a team member is
 * limited to. A client only chooses whether they are on the company. The
 * server applies the same rules whatever this form sends.
 */
export function AccessForm({
  userId,
  role,
  company,
  action = savePersonAccessAction,
}: {
  userId: string;
  role: "team" | "client";
  company: CompanyAccessView;
  action?: Action;
}) {
  const [state, run, pending] = useActionState(action, IDLE);
  const id = useId();
  return (
    <form action={run} className={styles.form}>
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="companyId" value={company.companyId} />
      <fieldset className={admin.group}>
        <legend>{company.companyName}</legend>
        <label className={admin.check}>
          <input
            type="checkbox"
            name="assigned"
            defaultChecked={company.assigned}
          />
          <span>
            {role === "client"
              ? "Can see this company"
              : "Works on this company"}
          </span>
        </label>

        {role === "team" ? (
          <>
            <fieldset className={admin.subgroup}>
              <legend>Rights on this company</legend>
              <p className={styles.hint}>
                Everyone on the company can edit text and media in the sections
                they may change. Tick what else this person may do.
              </p>
              {Object.entries(CAPABILITY_LABEL).map(([value, text]) => (
                <label key={value} className={admin.check}>
                  <input
                    type="checkbox"
                    name="capability"
                    value={value}
                    defaultChecked={company.capabilities.includes(
                      value as never,
                    )}
                  />
                  <span>
                    {text.label}
                    <span className={styles.hint}> {text.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>

            {company.sites.map((site) => (
              <fieldset key={site.siteId} className={admin.subgroup}>
                <legend>Sections of {site.name}</legend>
                <p className={styles.hint} id={`${id}-${site.siteId}`}>
                  Tick sections to limit this person to them. With none ticked
                  they may change every section.
                </p>
                {site.sections.map((section) => (
                  <label key={section.id} className={admin.check}>
                    <input
                      type="checkbox"
                      name={`limit:${site.siteId}`}
                      value={section.id}
                      defaultChecked={site.limit?.includes(section.id) ?? false}
                    />
                    <span>{section.label}</span>
                  </label>
                ))}
              </fieldset>
            ))}
          </>
        ) : (
          <>
            <p className={styles.hint}>
              A client can see their company and leave feedback. They cannot
              change the site.
            </p>
            {company.assigned ? (
              <CopyLink
                label="Link to this company's questionnaire"
                path={`/companies/${company.companyId}/questionnaire`}
              />
            ) : null}
          </>
        )}
      </fieldset>
      {state.status === "error" ? (
        <p role="alert" className={styles.error}>
          {state.message}
        </p>
      ) : null}
      {state.status === "saved" ? (
        <p role="status" className={styles.success}>
          {state.message}
        </p>
      ) : null}
      <button type="submit" disabled={pending} className={styles.primaryButton}>
        {pending ? "Saving…" : `Save Access to ${company.companyName}`}
      </button>
    </form>
  );
}
