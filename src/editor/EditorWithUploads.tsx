"use client";

import { useMemo } from "react";
import { prepareMediaUploadAction } from "@/crm/media/actions";
import { EditorShell, type EditorShellProps } from "./EditorShell";
import { browserMediaHost } from "./media-browser";

export interface EditorWithUploadsProps extends Omit<
  EditorShellProps,
  "mediaHost"
> {
  /** The organisation's per-file limit and what it has stored (read on the server). */
  maxUploadBytes: number;
  usedBytes: number | null;
}

/**
 * The editor with uploads wired to the server action (P4.4): for a host that
 * has a server-side actor. A client component only because the host holds
 * functions (the action, the browser's image code). P5.1 may replace the
 * action with a direct, signed-in upload; the editor does not change.
 */
export function EditorWithUploads({
  maxUploadBytes,
  usedBytes,
  ...shell
}: EditorWithUploadsProps) {
  const mediaHost = useMemo(
    () =>
      browserMediaHost({
        maxUploadBytes,
        usedBytes,
        prepare: prepareMediaUploadAction,
      }),
    [maxUploadBytes, usedBytes],
  );
  return <EditorShell {...shell} mediaHost={mediaHost} />;
}
