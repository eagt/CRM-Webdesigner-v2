"use client";

import { useCallback, useEffect, useState } from "react";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { TONE as TONE_CLASS } from "./review-ui";

/** How long a message stays before it closes by itself. */
export const STATUS_SECONDS = 5;

export interface FormMessageState {
  /** `status` is a success (green), `warning` is yellow, `error` is red. */
  kind: "error" | "status" | "warning";
  text: string;
  /** Changes on every new message, so the same text shown twice restarts the timer. */
  id: number;
}

const TONE = { status: "success", warning: "warning", error: "error" } as const;

/**
 * One message at a time for a screen: `show` opens a message (the same text
 * shown twice restarts the 5 seconds), `close` clears it.
 */
export function useFormMessage() {
  const [message, setMessage] = useState<FormMessageState | null>(null);
  const show = useCallback(
    (kind: FormMessageState["kind"], text: string) =>
      setMessage({ kind, text, id: Date.now() + Math.random() }),
    [],
  );
  const close = useCallback(() => setMessage(null), []);
  return { message, show, close };
}

/**
 * The result line of an action: an Alert. Every kind closes after 5 seconds
 * and has a close button. A refusal is `role="alert"` (destructive), a success
 * and a warning are `role="status"`; success is green, a warning yellow.
 */
export function FormMessage({
  message,
  onClose,
}: {
  message: FormMessageState | null;
  onClose: () => void;
}) {
  const id = message?.id;
  useEffect(() => {
    if (id === undefined) return;
    const timer = setTimeout(onClose, STATUS_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [id, onClose]);

  if (!message) return null;
  const isError = message.kind === "error";
  const tone = TONE[message.kind];
  return (
    <Alert
      variant={isError ? "destructive" : "default"}
      role={isError ? "alert" : "status"}
      data-tone={tone}
      className={cn(
        "flex items-start justify-between gap-3",
        isError ? "" : TONE_CLASS[tone as "success" | "warning"],
      )}
    >
      <span className="min-w-0 py-1 [overflow-wrap:anywhere]">
        {message.text}
      </span>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="-my-1 -me-2 text-lg"
        aria-label="Close Message"
        onClick={onClose}
      >
        <span aria-hidden="true">×</span>
      </Button>
    </Alert>
  );
}
