"use client";

import { useEffect, useRef, useState } from "react";
import { CHECK_NOT_LOADED } from "./turnstile-messages";
import styles from "./auth.module.css";

/** The part of Cloudflare's `window.turnstile` this field uses. */
interface TurnstileApi {
  render(
    container: HTMLElement,
    options: {
      sitekey: string;
      callback: (token: string) => void;
      "expired-callback": () => void;
      "error-callback": () => void;
    },
  ): string;
  reset(widgetId: string): void;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const SCRIPT_SRC =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let loading: Promise<TurnstileApi> | null = null;

/** Add Cloudflare's script once and resolve with its API (rejects if it cannot load). */
function loadTurnstile(): Promise<TurnstileApi> {
  if (window.turnstile) return Promise.resolve(window.turnstile);
  loading ??= new Promise<TurnstileApi>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.onload = () =>
      window.turnstile
        ? resolve(window.turnstile)
        : reject(new Error("turnstile missing"));
    script.onerror = () => {
      loading = null;
      reject(new Error("turnstile script failed"));
    };
    document.head.appendChild(script);
  });
  return loading;
}

/**
 * A Cloudflare Turnstile check (P5.11) that puts its one-use token in a hidden
 * field called `captchaToken`, so the form's server action receives it with the
 * rest of the form. Supabase Auth verifies the token. The token is used up by
 * each sign-in attempt, so `resetSignal` (the form's last result) starts a new
 * check whenever it changes.
 */
export function TurnstileField({
  siteKey,
  resetSignal,
}: {
  siteKey: string;
  resetSignal: unknown;
}) {
  const container = useRef<HTMLDivElement>(null);
  const widget = useRef<{ api: TurnstileApi; id: string } | null>(null);
  const [token, setToken] = useState("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    loadTurnstile().then(
      (api) => {
        if (cancelled || !container.current) return;
        const id = api.render(container.current, {
          sitekey: siteKey,
          callback: (value) => {
            setToken(value);
            setFailed(false);
          },
          "expired-callback": () => setToken(""),
          "error-callback": () => {
            setToken("");
            setFailed(true);
          },
        });
        widget.current = { api, id };
      },
      () => {
        if (!cancelled) setFailed(true);
      },
    );
    return () => {
      cancelled = true;
      if (widget.current) {
        widget.current.api.remove(widget.current.id);
        widget.current = null;
      }
    };
  }, [siteKey]);

  // A new result from the server means the token was used: ask for a new one.
  // The first render has nothing to reset, so it is skipped by the guard.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    setToken("");
    if (widget.current) widget.current.api.reset(widget.current.id);
  }, [resetSignal]);

  return (
    <div className={styles.field}>
      <div ref={container} />
      <input type="hidden" name="captchaToken" value={token} />
      {failed ? (
        <p role="alert" className={styles.error}>
          {CHECK_NOT_LOADED}
        </p>
      ) : null}
    </div>
  );
}
