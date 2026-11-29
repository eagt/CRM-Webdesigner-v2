"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { sectionEntries } from "@/editor/outline";
import type { SiteSpec } from "@/spec";
import { renderPortalDocument } from "../portal/preview-document";
import type { Pin } from "../portal/preview-dom";
import { SitePreview, type PreviewPage } from "../portal/SitePreview";
import type { CommentThread } from "./comments";
import {
  CommentsPanel,
  type ReviewActions,
  type SectionChoice,
} from "./CommentsPanel";

export interface SiteReviewProps {
  projectId: string;
  siteId: string;
  spec: SiteSpec;
  slug: string;
  pages: PreviewPage[];
  sectionCss: readonly string[];
  shownVersion: number;
  threads: CommentThread[];
  viewerId: string;
  actions: ReviewActions;
}

/** Every section of the site, named so a person can tell two of a kind apart. */
function sectionChoices(spec: SiteSpec): SectionChoice[] {
  return spec.pages.flatMap((page) =>
    sectionEntries(spec, page.id)
      .filter((entry) => entry.visible && entry.drawn)
      .map((entry) => ({
        id: entry.id,
        pageSlug: page.slug,
        label: `${page.title || "Home"}: ${entry.label}${
          entry.hint ? `, “${entry.hint}”` : ""
        }`,
      })),
  );
}

/**
 * The preview and the comments, sharing one choice of section: clicking the
 * page chooses a section (and a point on it), choosing a section in the form
 * outlines it on the page.
 */
export function SiteReview(props: SiteReviewProps) {
  const router = useRouter();
  const [selected, setSelected] = useState<string | null>(null);
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);
  const sections = useMemo(() => sectionChoices(props.spec), [props.spec]);
  const shownSlug = renderPortalDocument(
    props.spec,
    props.slug,
    props.sectionCss,
  ).slug;

  // Numbers run through the open threads that have a point, in order.
  const numbered = props.threads.filter(
    (t) => t.resolvedAt === null && t.sectionId !== null && t.point !== null,
  );
  const pinNumbers = new Map(numbered.map((t, i) => [t.id, i + 1]));
  const pins: Pin[] = numbered
    .filter((t) => t.pageSlug === shownSlug)
    .map((t) => ({
      number: pinNumbers.get(t.id)!,
      sectionId: t.sectionId!,
      x: t.point!.x,
      y: t.point!.y,
    }));

  return (
    <>
      <SitePreview
        spec={props.spec}
        slug={props.slug}
        pages={props.pages}
        sectionCss={props.sectionCss}
        selectedSectionId={selected}
        onSelectSection={(sectionId, where) => {
          setSelected(sectionId);
          setPoint(where);
        }}
        pins={pins}
      />
      <CommentsPanel
        projectId={props.projectId}
        siteId={props.siteId}
        shownVersion={props.shownVersion}
        threads={props.threads}
        sections={sections}
        viewerId={props.viewerId}
        actions={props.actions}
        selectedSectionId={selected}
        point={point}
        pinNumbers={pinNumbers}
        onSelectSection={(id) => {
          setSelected(id);
          setPoint(null);
        }}
        onClearPoint={() => setPoint(null)}
        onShow={(thread) => {
          const page = props.pages.find((p) => p.slug === thread.pageSlug);
          if (page && page.slug !== shownSlug) {
            router.replace(page.href, { scroll: false });
          }
          setSelected(thread.sectionId);
          setPoint(null);
        }}
      />
    </>
  );
}
