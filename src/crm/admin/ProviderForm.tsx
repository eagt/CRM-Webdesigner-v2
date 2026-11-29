"use client";

import { useActionState, useId, useState } from "react";
import { clearProviderAction, saveProviderAction } from "./actions";
import type { ProviderScreen } from "./admin";
import { IDLE, type AdminFormState } from "./form-state";
import styles from "../auth/auth.module.css";
import admin from "./admin.module.css";

type Action = (
  previous: AdminFormState,
  data: FormData,
) => Promise<AdminFormState>;

/**
 * The organisation's AI service (P5.6): which service, its address and model,
 * and its key. The key is never shown: a saved key appears only as "ending in
 * …" (when it is long enough) and typing a new one replaces it. Changing the
 * service or its address needs the key typed again; the server refuses
 * otherwise.
 */
export function ProviderForm({
  screen,
  notice,
  saveAction = saveProviderAction,
  clearAction = clearProviderAction,
}: {
  screen: ProviderScreen;
  /** `PROVIDER_NOTICE`: what happens to the answers sent to the service. */
  notice: string;
  saveAction?: Action;
  clearAction?: () => Promise<AdminFormState>;
}) {
  const current = screen.current;
  const [state, save, saving] = useActionState(saveAction, IDLE);
  const [cleared, clear, clearing] = useActionState(clearAction, IDLE);
  const [kind, setKind] = useState<string>(current?.config.kind ?? "claude");
  // Controlled, so a refused save does not put the stored values back over
  // what was typed (React resets uncontrolled fields after every action).
  // The key is left uncontrolled on purpose: it is cleared after every try.
  const [baseUrl, setBaseUrl] = useState(
    current?.config.kind === "openai_compatible" ? current.config.baseUrl : "",
  );
  const [model, setModel] = useState(current?.config.model ?? "");
  const id = useId();
  return (
    <div className={styles.form}>
      <p className={admin.notice}>{notice}</p>
      <p>
        {current === null
          ? "Your organisation uses the server's own Claude key."
          : "Your organisation uses its own AI service."}
      </p>
      <form action={save} className={styles.form}>
        <div className={styles.field}>
          <label htmlFor={`${id}-kind`} className={styles.label}>
            Service
          </label>
          <select
            id={`${id}-kind`}
            name="kind"
            value={kind}
            onChange={(e) => setKind(e.target.value)}
            className={styles.control}
          >
            <option value="claude">Claude (Anthropic)</option>
            <option value="openai_compatible">
              Another service that speaks the OpenAI format
            </option>
          </select>
        </div>
        {kind === "openai_compatible" ? (
          <div className={styles.field}>
            <label htmlFor={`${id}-url`} className={styles.label}>
              Service address
            </label>
            <input
              id={`${id}-url`}
              name="baseUrl"
              type="url"
              autoComplete="off"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              aria-describedby={`${id}-url-hint`}
              className={styles.control}
            />
            <p id={`${id}-url-hint`} className={styles.hint}>
              A web address that starts with https://.
              {screen.localAllowed
                ? " A service on this machine is allowed on this server."
                : " A service on this machine is not allowed on this server."}
            </p>
          </div>
        ) : null}
        <div className={styles.field}>
          <label htmlFor={`${id}-model`} className={styles.label}>
            Model{kind === "claude" ? " (optional)" : ""}
          </label>
          <input
            id={`${id}-model`}
            name="model"
            type="text"
            autoComplete="off"
            value={model}
            onChange={(e) => setModel(e.target.value)}
            className={styles.control}
          />
        </div>
        <div className={styles.field}>
          <label htmlFor={`${id}-key`} className={styles.label}>
            Key
          </label>
          <input
            id={`${id}-key`}
            name="apiKey"
            type="password"
            autoComplete="off"
            aria-describedby={`${id}-key-hint`}
            className={styles.control}
          />
          <p id={`${id}-key-hint`} className={styles.hint}>
            {current?.hasKey
              ? `A key is saved${current.keyHint ? `, ending in ${current.keyHint}` : ""}. Leave this empty to keep it. Type a new key to replace it.`
              : "No key is saved."}{" "}
            A saved key is never shown again, and changing the service or its
            address means typing it again.
          </p>
        </div>
        {current?.hasKey ? (
          <label className={admin.check}>
            <input type="checkbox" name="removeKey" />
            <span>Remove the saved key</span>
          </label>
        ) : null}
        {state.status === "error" ? (
          <div role="alert" className={styles.error}>
            <p>{state.message}</p>
            {state.issues.length ? (
              <ul className={admin.issues}>
                {state.issues.map((issue) => (
                  <li key={issue}>{issue}</li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}
        <button
          type="submit"
          disabled={saving}
          className={styles.primaryButton}
        >
          {saving ? "Saving…" : "Save the AI service"}
        </button>
      </form>
      {current ? (
        <form action={clear} className={styles.form}>
          <button
            type="submit"
            disabled={clearing}
            className={styles.secondaryButton}
          >
            {clearing ? "Removing…" : "Use the server's own Claude key again"}
          </button>
        </form>
      ) : null}
      {state.status === "saved" ? (
        <p role="status" className={styles.success}>
          {state.message}
        </p>
      ) : null}
      {cleared.status === "saved" ? (
        <p role="status" className={styles.success}>
          {cleared.message}
        </p>
      ) : null}
      {cleared.status === "error" ? (
        <p role="alert" className={styles.error}>
          {cleared.message}
        </p>
      ) : null}
    </div>
  );
}
