"use client";

import { useMemo } from "react";
import {
  prepareMediaUploadAction,
  verifyMediaUploadsAction,
} from "@/crm/media/actions";
import {
  addDomainAction,
  checkDomainAction,
  listDomainsAction,
  removeDomainAction,
} from "@/crm/domains/action";
import { publishSiteAction, unpublishSiteAction } from "@/crm/publish-action";
import { publishReviewAction } from "@/crm/publish-review-action";
import { latestVersionAction } from "@/crm/latest-version-action";
import {
  replyToCommentAction,
  setCommentResolvedAction,
} from "@/crm/review/actions";
import type { CommentThread } from "@/crm/review/comments";
import { saveVersionAction } from "@/crm/save-version-action";
import {
  compareVersionAction,
  listHistoryAction,
  restoreVersionAction,
} from "@/crm/version-history-actions";
import { EditorShell, type EditorShellProps } from "./EditorShell";
import type { DraftStorage } from "./drafts";
import { browserMediaHost } from "./media-browser";
import type { SaveHost } from "./save-types";

export interface EditorWithUploadsProps extends Omit<
  EditorShellProps,
  "mediaHost" | "comments"
> {
  /**
   * The open comments of the review for this site (agency only; the host never
   * reads them for a client). The actions that resolve and reply are wired here.
   */
  comments?: {
    threads: CommentThread[];
    companyId: string;
    shownVersion: number;
  } | null;
  /**
   * The stored site being edited (P4.7): with it the editor can save versions
   * (a server action) and keep drafts on this device. Without it (a fixed
   * example) saving is unavailable.
   */
  site?: {
    siteId: string;
    version: number;
    /** The live version (P11.1), or `null`. */
    publishedVersion?: number | null;
  };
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
  site,
  comments,
  ...shell
}: EditorWithUploadsProps) {
  const siteId = site?.siteId;
  const mediaHost = useMemo(
    () =>
      browserMediaHost({
        maxUploadBytes,
        usedBytes,
        prepare: (request) =>
          prepareMediaUploadAction(siteId ? { siteId } : null, request),
        verify: (paths) =>
          verifyMediaUploadsAction(siteId ? { siteId } : null, { paths }),
      }),
    [maxUploadBytes, usedBytes, siteId],
  );
  const version = site?.version;
  const publishedVersion = site?.publishedVersion ?? null;
  const fontUpload = useMemo(
    () =>
      siteId
        ? async ({
            file,
            licenceNote,
            licenceConfirmed,
          }: {
            file: File;
            licenceNote: string;
            licenceConfirmed: boolean;
          }) => {
            const form = new FormData();
            form.set("siteId", siteId);
            form.set("file", file);
            form.set("licenceNote", licenceNote);
            form.set("licenceConfirmed", String(licenceConfirmed));
            const response = await fetch("/api/font-upload", {
              method: "POST",
              body: form,
            });
            return response.ok ? await response.json() : null;
          }
        : null,
    [siteId],
  );
  const saveHost = useMemo<SaveHost | null>(
    () =>
      siteId === undefined || version === undefined
        ? null
        : {
            siteId,
            version,
            save: ({ spec, baseVersion, summary }) =>
              saveVersionAction({ siteId, baseVersion, summary, spec }),
            drafts: browserDraftStorage(),
            latest: () => latestVersionAction({ siteId }),
            review: ({ version }) => publishReviewAction({ siteId, version }),
            publishedVersion,
            publish: ({ version }) => publishSiteAction({ siteId, version }),
            unpublish: () => unpublishSiteAction({ siteId }),
            domains: {
              list: () => listDomainsAction({ siteId }),
              add: (host) => addDomainAction({ siteId, host }),
              check: (domainId) => checkDomainAction({ siteId, domainId }),
              remove: (domainId) => removeDomainAction({ siteId, domainId }),
            },
            history: {
              list: ({ before }) => listHistoryAction({ siteId, before }),
              compare: ({ version }) =>
                compareVersionAction({ siteId, version }),
              restore: ({ version, baseVersion }) =>
                restoreVersionAction({ siteId, version, baseVersion }),
            },
          },
    [siteId, version, publishedVersion],
  );
  return (
    <EditorShell
      {...shell}
      mediaHost={mediaHost}
      saveHost={saveHost}
      fontUpload={fontUpload}
      comments={
        comments
          ? {
              ...comments,
              actions: {
                resolve: setCommentResolvedAction,
                reply: replyToCommentAction,
              },
            }
          : null
      }
    />
  );
}

/** This browser's `localStorage`, or `null` where it is missing or blocked (and on the server). */
function browserDraftStorage(): DraftStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}
