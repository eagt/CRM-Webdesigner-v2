"use client";

import { useMemo } from "react";
import { EditorShell } from "@/editor/EditorShell";
import type { DraftStorage } from "@/editor/drafts";
import type { SaveHost } from "@/editor/save-types";
import type { SiteLinksHost } from "@/editor/SiteLinks";
import type { SiteSpec } from "@/spec";

/**
 * The editor with its links (P5.1a) on fixed data, for the screenshots: the
 * hosts are fakes (no server, no sign-in, no real storage). `working` keeps a
 * draft in memory; `blocked` has a storage that refuses every write, which is
 * the one case where leaving is stopped and the person is told.
 */
export type LinksState = "working" | "blocked";

export function LinksPreview({
  spec,
  sectionCss,
  state,
}: {
  spec: SiteSpec;
  sectionCss: readonly string[];
  state: LinksState;
}) {
  const siteId = spec.meta.id;
  const saveHost = useMemo<SaveHost>(() => {
    const data = new Map<string, string>();
    const drafts: DraftStorage = {
      getItem: (key) => data.get(key) ?? null,
      setItem: (key, value) => {
        if (state === "blocked") throw new Error("storage is full");
        data.set(key, value);
      },
      removeItem: (key) => void data.delete(key),
    };
    return {
      siteId,
      version: 1,
      drafts,
      save: async ({ baseVersion }) => ({ ok: true, version: baseVersion + 1 }),
    };
  }, [siteId, state]);
  const siteLinks: SiteLinksHost = {
    answersHref: "#answers",
    accountHref: "#account",
    signOut: () => {},
  };
  return (
    <EditorShell
      spec={spec}
      sectionCss={sectionCss}
      saveHost={saveHost}
      siteLinks={siteLinks}
    />
  );
}
