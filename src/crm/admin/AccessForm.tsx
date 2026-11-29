"use client";

import { useActionState, useId } from "react";
import { savePersonAccessAction } from "./actions";
import { CopyLink } from "./CopyLink";
import type { ProjectAccessView } from "./admin";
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
 * One person's access to one project (P5.6): on or off the project, the
 * rights of a team member, and which sections of each site a team member is
 * limited to. A client only chooses whether they are on the project. The
 * server applies the same rules whatever this form sends.
 */
export function AccessForm({
  userId,
  role,
  project,
  action = savePersonAccessAction,
}: {
  userId: string;
  role: "team" | "client";
  project: ProjectAccessView;
  action?: Action;
}) {
  const [state, run, pending] = useActionState(action, IDLE);
  const id = useId();
  return (
    <form action={run} className={styles.form}>
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="projectId" value={project.projectId} />
      <fieldset className={admin.group}>
        <legend>{project.projectName}</legend>
        <label className={admin.check}>
          <input
            type="checkbox"
            name="assigned"
            defaultChecked={project.assigned}
          />
          <span>
            {role === "client"
              ? "Can see this project"
              : "Works on this project"}
          </span>
        </label>

        {role === "team" ? (
          <>
            <fieldset className={admin.subgroup}>
              <legend>Rights on this project</legend>
              <p className={styles.hint}>
                Everyone on the project can edit text and media in the sections
                they may change. Tick what else this person may do.
              </p>
              {Object.entries(CAPABILITY_LABEL).map(([value, text]) => (
                <label key={value} className={admin.check}>
                  <input
                    type="checkbox"
                    name="capability"
                    value={value}
                    defaultChecked={project.capabilities.includes(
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

            {project.sites.map((site) => (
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
              A client can see their project and leave feedback. They cannot
              change the site.
            </p>
            {project.assigned ? (
              <CopyLink
                label="Link to this project's questionnaire"
                path={`/projects/${project.projectId}/questionnaire`}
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
        {pending ? "Saving…" : `Save access to ${project.projectName}`}
      </button>
    </form>
  );
}
