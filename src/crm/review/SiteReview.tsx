"use client";

import { useRouter } from "next/navigation";
import { useId, useMemo, useRef, useState } from "react";
import { sectionEntries } from "@/editor/outline";
import type { SiteSpec } from "@/spec";
import { renderPortalDocument } from "../portal/preview-document";
import type { ReviewMode } from "../portal/review-modes";
import type { Pin } from "../portal/preview-dom";
import { CHOOSE_WIDTH, placeBox } from "./box-place";
import { numberThreads } from "./numbering";
import type { Anchor, Reveal } from "../portal/PortalPreview";
import { SitePreview, type PreviewPage } from "../portal/SitePreview";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from "@/components/ui/field";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { cn } from "@/lib/utils";
import type { CommentThread } from "./comments";
import { MAX_QUOTE_LENGTH, SITE_HEADER_ID } from "./comments-limits";
import { REVIEW } from "./strings";
import { FormMessage, useFormMessage } from "./FormMessage";
import { FLOATING } from "./review-ui";
import { CommentBox } from "./CommentBox";
import {
  CommentsPanel,
  type ReviewActions,
  type SectionChoice,
} from "./CommentsPanel";

export interface SiteReviewProps {
  companyId: string;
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

/** Where a comment goes: a section (and a point on it, or words), or nothing (the whole site). */
interface Target {
  sectionId: string | null;
  point: { x: number; y: number } | null;
  quote: string | null;
  /** What was clicked, for the box's heading. */
  what: string | null;
  /**
   * `choose`: words were highlighted (or a picture clicked), and Comment and Delete This are offered;
   * `write`: the comment box is open; `none`: only the section is outlined.
   */
  stage: "choose" | "write" | "none";
  /** Where the box or the two buttons go, from the top left of the preview area. */
  place: { left: number; top: number } | null;
}

const NO_TARGET = { point: null, quote: null, what: null, place: null };

/** Every section of the site, named so a person can tell two of a kind apart. */
function sectionChoices(spec: SiteSpec): SectionChoice[] {
  const header: SectionChoice = {
    id: SITE_HEADER_ID,
    pageSlug: "",
    label: REVIEW.headerLabel,
  };
  return [
    header,
    ...spec.pages.flatMap((page) =>
      sectionEntries(spec, page.id)
        .filter((entry) => entry.visible && entry.drawn)
        .map((entry) => ({
          id: entry.id,
          pageSlug: page.slug,
          label: `${page.title || "Home"}: ${entry.label}${
            entry.hint ? `, “${entry.hint}”` : ""
          }`,
        })),
    ),
  ];
}

/**
 * The preview and the comments, sharing one choice of place (X.25 Part B).
 * Check UI (the default): a click is a comment, Mark Up underlines words;
 * Check Functionality: the preview works like the site, and no comment box
 * shows. A phone shows the comment box as a sheet at the bottom, after a tap.
 */
export function SiteReview(props: SiteReviewProps) {
  const router = useRouter();
  const ids = useId();
  const [mode, setMode] = useState<ReviewMode>("ui");
  const [target, setTarget] = useState<Target | null>(null);
  const {
    message: notice,
    show: showMessage,
    close: closeMessage,
  } = useFormMessage();
  const [deleting, setDeleting] = useState(false);
  /** The comment a click on a number (or on underlined words) opened. */
  const [openThreadId, setOpenThreadId] = useState<string | null>(null);
  /** "Show on the Page": where to go in the preview. */
  const [scrollCard, setScrollCard] = useState(true);
  const [reveal, setReveal] = useState<Reveal | null>(null);
  const area = useRef<HTMLDivElement>(null);
  const sections = useMemo(() => sectionChoices(props.spec), [props.spec]);
  const shownSlug = renderPortalDocument(
    props.spec,
    props.slug,
    props.sectionCss,
  ).slug;
  const selected = target?.sectionId ?? null;

  // Each comment keeps its stored number, also after it is resolved.
  const numbered = props.threads.filter(
    (t) => t.resolvedAt === null && t.sectionId !== null && t.point !== null,
  );
  const pinNumbers = numberThreads(props.threads);
  const pins: Pin[] = numbered
    .filter((t) => t.sectionId === SITE_HEADER_ID || t.pageSlug === shownSlug)
    .map((t) => ({
      number: pinNumbers.get(t.id)!,
      sectionId: t.sectionId!,
      x: t.point!.x,
      y: t.point!.y,
      quote: t.quote,
      active: t.id === openThreadId,
    }));

  /** Beside where something happened in the frame, kept inside the preview area. */
  function placeAt(anchor?: Anchor, width?: number): Target["place"] {
    const box = area.current;
    const frame = box?.querySelector("iframe");
    if (!box || !frame || !anchor) return null;
    const a = box.getBoundingClientRect();
    const f = frame.getBoundingClientRect();
    return placeBox(
      anchor,
      { left: f.left - a.left, top: f.top - a.top, bottom: f.bottom - a.top },
      { width: a.width },
      width,
    );
  }

  function chooseMode(next: ReviewMode) {
    setMode(next);
    closeMessage();
    setTarget(null);
  }

  function close() {
    setTarget(null);
  }

  /** Delete This: a comment goes at once, with the words quoted (or about the picture). */
  async function deleteThis() {
    if (!target?.sectionId || deleting) return;
    if (!target.quote && !target.what) return;
    setDeleting(true);
    const out = await props.actions.add({
      companyId: props.companyId,
      siteId: props.siteId,
      version: props.shownVersion,
      sectionId: target.sectionId,
      point: target.point,
      ...(target.quote ? { quote: target.quote } : {}),
      body: target.quote
        ? REVIEW.selection.deleteBody
        : REVIEW.selection.deletePictureBody,
    });
    setDeleting(false);
    setTarget(null);
    if (out.ok) {
      showMessage("status", REVIEW.selection.deleteSent);
      router.refresh();
    } else {
      showMessage("error", REVIEW.failure[out.code]);
    }
  }

  const title = target?.what
    ? REVIEW.commentOn(target.what)
    : target?.sectionId
      ? REVIEW.commentOn(
          sections.find((s) => s.id === target.sectionId)?.label ??
            REVIEW.sectionGone,
        )
      : REVIEW.box.sectionTitle;

  return (
    <div className="grid gap-3">
      <div className="grid min-w-0 gap-2">
        <FieldSet className="min-w-0 gap-1">
          <FieldLegend id={`${ids}-modes`} variant="label" className="mb-1">
            {REVIEW.modes.legend}
          </FieldLegend>
          <RadioGroup
            aria-labelledby={`${ids}-modes`}
            value={mode}
            onValueChange={(value) => chooseMode(value as ReviewMode)}
            className="flex flex-row flex-wrap gap-x-5 gap-y-1"
          >
            {(
              [
                ["ui", REVIEW.modes.ui, REVIEW.modes.uiHint],
                [
                  "function",
                  REVIEW.modes.functionality,
                  REVIEW.modes.functionalityHint,
                ],
              ] as const
            ).map(([value, label, hint]) => (
              <Field
                key={value}
                orientation="horizontal"
                className="min-h-9 w-auto items-start gap-2"
              >
                <RadioGroupItem
                  id={`${ids}-mode-${value}`}
                  value={value}
                  className="mt-1"
                />
                <FieldLabel
                  htmlFor={`${ids}-mode-${value}`}
                  className="min-w-0 cursor-pointer flex-col items-start gap-0"
                >
                  <strong>{label}</strong>
                  <span className="block text-sm font-normal text-muted-foreground">
                    {hint}
                  </span>
                </FieldLabel>
              </Field>
            ))}
          </RadioGroup>
        </FieldSet>
        <FormMessage message={notice} onClose={closeMessage} />
        <div className="relative" data-preview-area ref={area}>
          <SitePreview
            spec={props.spec}
            slug={props.slug}
            pages={props.pages}
            sectionCss={props.sectionCss}
            mode={mode}
            markup={mode === "ui"}
            selectedSectionId={selected}
            reveal={reveal}
            // A plain click opens nothing (owner, 2026-12-19): words are
            // highlighted, or a section is chosen with the button on the right.
            // The exception is a picture (owner, 2026-12-19): it has no words,
            // so a click on it offers the same two buttons.
            onSelectSection={(sectionId, where, what, anchor) => {
              if (!what?.startsWith("Picture")) return;
              closeMessage();
              setTarget({
                sectionId,
                point: where,
                quote: null,
                what,
                stage: "choose",
                place: placeAt(anchor, CHOOSE_WIDTH),
              });
            }}
            onQuote={(sectionId, where, quote, anchor) => {
              closeMessage();
              setTarget({
                sectionId,
                point: where,
                quote,
                what: null,
                stage: "choose",
                place: placeAt(anchor, CHOOSE_WIDTH),
              });
            }}
            onPress={() => setTarget((t) => (t?.stage === "choose" ? null : t))}
            onFormSent={() => showMessage("warning", REVIEW.modes.notSent)}
            onQuoteRefused={() =>
              showMessage(
                "warning",
                REVIEW.modes.quoteTooLong(MAX_QUOTE_LENGTH),
              )
            }
            onOpenPin={(number) => {
              const id = numbered.find(
                (t) => pinNumbers.get(t.id) === number,
              )?.id;
              if (id) {
                setScrollCard(true);
                setOpenThreadId(id);
              }
            }}
            quoting={target?.quote != null}
            pins={pins}
          />
          {mode === "ui" && target?.stage === "choose" ? (
            <div
              role="group"
              aria-label={REVIEW.selection.legend}
              className={cn(FLOATING, "w-max max-w-full md:w-max")}
              data-actions
              style={boxPosition(target.place)}
            >
              <div className="flex flex-nowrap gap-2">
                <Button
                  type="button"
                  onClick={() =>
                    setTarget((t) => (t ? { ...t, stage: "write" } : t))
                  }
                >
                  {REVIEW.selection.comment}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={deleting}
                  onClick={deleteThis}
                >
                  {REVIEW.selection.deleteThis}
                </Button>
              </div>
            </div>
          ) : null}
          {mode === "ui" && target?.stage === "write" ? (
            <CommentBox
              key={`${target.sectionId}-${target.quote}-${target.point?.x}-${target.point?.y}`}
              title={title}
              place={{
                sectionId: target.sectionId,
                point: target.point,
                quote: target.quote,
              }}
              companyId={props.companyId}
              siteId={props.siteId}
              shownVersion={props.shownVersion}
              actions={props.actions}
              position={target.place}
              choices={
                target.quote === null && target.sectionId === null
                  ? sections.map((c) => ({ id: c.id, label: c.label }))
                  : undefined
              }
              onSent={() => {
                close();
                showMessage("status", REVIEW.sent);
              }}
              onCancel={close}
            />
          ) : null}
        </div>
      </div>
      <CommentsPanel
        companyId={props.companyId}
        siteId={props.siteId}
        shownVersion={props.shownVersion}
        threads={props.threads}
        sections={sections}
        viewerId={props.viewerId}
        actions={props.actions}
        mode={mode}
        pinNumbers={pinNumbers}
        openThreadId={openThreadId}
        scrollOpenCard={scrollCard}
        onWholeSite={() => {
          closeMessage();
          setTarget({
            sectionId: null,
            ...NO_TARGET,
            stage: "write",
            // At the top left of the frame, so the page links stay uncovered.
            place: placeAt({ x: 12, y: 4 }),
          });
        }}
        onShow={(thread) => {
          const page = props.pages.find((p) => p.slug === thread.pageSlug);
          if (page && page.slug !== shownSlug) {
            router.replace(page.href, { scroll: false });
          }
          setScrollCard(false);
          setOpenThreadId(thread.id);
          setReveal((r) => ({
            key: (r?.key ?? 0) + 1,
            number: pinNumbers.get(thread.id) ?? null,
            sectionId: thread.sectionId,
          }));
          setTarget({
            sectionId: thread.sectionId,
            ...NO_TARGET,
            stage: "none",
          });
        }}
      />
    </div>
  );
}

function boxPosition(place: Target["place"]): React.CSSProperties | undefined {
  return place
    ? ({
        "--box-left": `${place.left}px`,
        "--box-top": `${place.top}px`,
      } as React.CSSProperties)
    : undefined;
}
