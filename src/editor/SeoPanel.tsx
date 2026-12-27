"use client";

import { useId } from "react";
import { pageHead } from "@/renderer/head";
import type { MediaItem, SiteSpec } from "@/spec";
import { CommitField } from "./CommitField";
import { MediaField } from "./MediaField";
import type { MediaEnv } from "./media-types";
import {
  clearPageSeo,
  SEO_ADVICE,
  setPageSeo,
  setSiteSeo,
  type SeoResult,
} from "./seo-transforms";
import { UI } from "./strings";
import { FoldPanel } from "./FoldPanel";
import { Button } from "@/components/ui/button";
import { FieldLegend, FieldSet } from "@/components/ui/field";
import { cn } from "@/lib/utils";
import { CheckField } from "./EditorControls";
import { ACTION, GROUP, HELP, LEGEND, UNAVAILABLE } from "./editor-ui";

const T = UI.seo;

export interface SeoPanelProps {
  spec: SiteSpec;
  /** The page being edited: its override is shown. */
  pageId: string;
  onSpec: (spec: SiteSpec, key?: string) => void;
  announce: (message: string) => void;
  media: MediaEnv;
}

const advice = (kind: "title" | "description", text: string) =>
  text.length > SEO_ADVICE[kind]
    ? T.advice(
        kind === "title" ? "The title" : "The description",
        text.length,
        SEO_ADVICE[kind],
      )
    : null;

/**
 * Site SEO defaults and the selected page's overrides (P4.9). Text fields
 * edit the draft as you type; an empty override falls back to the site
 * default. The sharing image is picked from the media library only. Lengths
 * are advice, not limits: the schema has none.
 */
export function SeoPanel({
  spec,
  pageId,
  onSpec,
  announce,
  media,
}: SeoPanelProps) {
  const headingId = useId();
  const page = spec.pages.find((candidate) => candidate.id === pageId);
  const seo = spec.meta.seo;
  const pageSeo = page?.seo;

  const take = (result: SeoResult, said: string, key?: string) => {
    if (!result.ok) {
      announce(
        result.reason === "unchanged" ? UI.nav.notChanged : UI.nav.notAllowed,
      );
      return false;
    }
    onSpec(result.spec, key);
    announce(said);
    return true;
  };

  const pick = (scope: "site" | "page", id: string, add?: MediaItem) => {
    const result =
      scope === "site"
        ? setSiteSeo(spec, { ogImage: id }, add)
        : setPageSeo(spec, pageId, { ogImage: id }, add);
    take(result, T.changed(scope === "site" ? T.ogImage : T.pageOgImage));
  };

  const clearImage = (scope: "site" | "page") => {
    const result =
      scope === "site"
        ? setSiteSeo(spec, { ogImage: null })
        : setPageSeo(spec, pageId, { ogImage: null });
    take(
      result,
      scope === "site"
        ? T.removedOverride(T.ogImage)
        : T.removedOverride(T.pageOgImage),
    );
  };

  const shownTitle = page ? pageHead(spec, page).title : "";

  return (
    <FoldPanel headingId={headingId} heading={T.heading}>
      <p className={HELP}>{T.help}</p>

      <FieldSet className={GROUP}>
        <FieldLegend className={LEGEND}>{T.siteGroup}</FieldLegend>
        <CommitField
          label={T.titleTemplate}
          value={seo.titleTemplate}
          help={T.titleTemplateHelp}
          onCommit={(text) => {
            const result = setSiteSeo(spec, { titleTemplate: text });
            if (!result.ok)
              return result.reason === "invalid" ? T.templateEmpty : null;
            onSpec(result.spec, "seo:site:titleTemplate");
            return null;
          }}
          onDone={() => announce(T.changed(T.titleTemplate))}
        />
        <CommitField
          label={T.description}
          value={seo.description}
          multiline
          help={advice("description", seo.description)}
          onCommit={(text) => {
            const result = setSiteSeo(spec, { description: text });
            if (!result.ok) return null;
            onSpec(result.spec, "seo:site:description");
            return null;
          }}
          onDone={() => announce(T.changed(T.description))}
        />
        <MediaField
          label={T.ogImage}
          name={T.ogImage}
          accepts="image"
          required={false}
          currentId={seo.ogImage}
          env={media}
          onPick={(id, add) => pick("site", id, add)}
          onClear={() => clearImage("site")}
          announce={announce}
          problems={[]}
          errorId={`${headingId}-og-error`}
        />
      </FieldSet>

      {page ? (
        <FieldSet className={GROUP}>
          <FieldLegend className={LEGEND}>
            {T.pageGroup(page.title)}
          </FieldLegend>
          <p className={HELP}>{T.preview(shownTitle)}</p>
          <CommitField
            label={T.pageTitle}
            value={pageSeo?.title ?? ""}
            help={
              pageSeo?.title
                ? advice("title", shownTitle)
                : T.inherits(page.title)
            }
            onCommit={(text) => {
              const result = setPageSeo(spec, pageId, {
                title: text.trim() === "" ? null : text,
              });
              if (!result.ok) return null;
              onSpec(result.spec, `seo:${pageId}:title`);
              return null;
            }}
            onDone={() => announce(T.changed(T.pageTitle))}
          />
          <CommitField
            label={T.pageDescription}
            value={pageSeo?.description ?? ""}
            multiline
            help={
              pageSeo?.description
                ? advice("description", pageSeo.description)
                : T.inherits(seo.description || "—")
            }
            onCommit={(text) => {
              const result = setPageSeo(spec, pageId, {
                description: text.trim() === "" ? null : text,
              });
              if (!result.ok) return null;
              onSpec(result.spec, `seo:${pageId}:description`);
              return null;
            }}
            onDone={() => announce(T.changed(T.pageDescription))}
          />
          <MediaField
            label={T.pageOgImage}
            name={T.pageOgImage}
            accepts="image"
            required={false}
            currentId={pageSeo?.ogImage}
            env={media}
            onPick={(id, add) => pick("page", id, add)}
            onClear={() => clearImage("page")}
            announce={announce}
            problems={[]}
            errorId={`${headingId}-page-og-error`}
          />
          <CheckField
            label={T.noIndex}
            checked={pageSeo?.noIndex === true}
            onChange={(checked) =>
              take(
                setPageSeo(spec, pageId, { noIndex: checked ? true : null }),
                T.changed(T.noIndex),
              )
            }
          />
          <Button
            type="button"
            variant="outline"
            className={cn(ACTION, UNAVAILABLE)}
            aria-disabled={!pageSeo}
            onClick={() => {
              if (!pageSeo) {
                announce(T.nothingToClear);
                return;
              }
              take(clearPageSeo(spec, pageId), T.cleared(page.title));
            }}
          >
            {T.clear}
          </Button>
        </FieldSet>
      ) : null}
    </FoldPanel>
  );
}
