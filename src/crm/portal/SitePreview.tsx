"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SiteSpec } from "@/spec";
import { PortalPreview, type Anchor, type Reveal } from "./PortalPreview";
import type { ReviewMode } from "./review-modes";
import { renderPortalDocument } from "./preview-document";
import type { Pin } from "./preview-dom";
import { PORTAL } from "./strings";

export interface PreviewPage {
  slug: string;
  title: string;
  /** The address of this company screen showing that page. */
  href: string;
}

/** The page links and the read-only preview, for the company screen. */
export function SitePreview({
  spec,
  slug,
  pages,
  sectionCss,
  mode = "function",
  markup = false,
  selectedSectionId,
  onSelectSection,
  onQuote,
  onPress,
  onFormSent,
  onQuoteRefused,
  onOpenPin,
  quoting,
  pins,
  reveal,
}: {
  spec: SiteSpec;
  slug: string;
  pages: PreviewPage[];
  sectionCss: readonly string[];
  /** Review only (X.25 Part B): Check UI or Check Functionality. Without review, links work. */
  mode?: ReviewMode;
  markup?: boolean;
  /** Review only (P6.2): choosing a section by clicking it, and the markers. */
  selectedSectionId?: string | null;
  onSelectSection?: (
    sectionId: string,
    point: { x: number; y: number },
    what?: string,
    anchor?: Anchor,
  ) => void;
  onQuote?: (
    sectionId: string,
    point: { x: number; y: number },
    quote: string,
    anchor?: Anchor,
  ) => void;
  onPress?: () => void;
  onFormSent?: () => void;
  onQuoteRefused?: (reason: "long") => void;
  onOpenPin?: (number: number) => void;
  quoting?: boolean;
  /** Review only: bring a comment's place into view. */
  reveal?: Reveal | null;
  pins?: readonly Pin[];
}) {
  const router = useRouter();
  const shown = renderPortalDocument(spec, slug, sectionCss).slug;
  const current = pages.find((page) => page.slug === shown) ?? pages[0];
  return (
    <div className="grid gap-2">
      {pages.length > 1 ? (
        <nav aria-label={PORTAL.pagesNav}>
          <ul className="m-0 mb-2 flex list-none flex-wrap gap-x-4 gap-y-1 p-0">
            {pages.map((page) => (
              <li key={page.slug}>
                <Button
                  variant="link"
                  className={cn(
                    "h-auto min-h-9 px-0 whitespace-normal underline [overflow-wrap:anywhere]",
                    page.slug === shown && "font-bold no-underline",
                  )}
                  render={
                    <Link
                      href={page.href}
                      aria-current={page.slug === shown ? "page" : undefined}
                    />
                  }
                >
                  {page.title || PORTAL.homePage}
                </Button>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      <PortalPreview
        spec={spec}
        slug={shown}
        pageTitle={current?.title || PORTAL.homePage}
        sectionCss={sectionCss}
        mode={mode}
        markup={markup}
        selectedSectionId={selectedSectionId}
        onSelectSection={onSelectSection}
        onQuote={onQuote}
        onPress={onPress}
        onFormSent={onFormSent}
        onQuoteRefused={onQuoteRefused}
        onOpenPin={onOpenPin}
        quoting={quoting}
        pins={pins}
        reveal={reveal}
        onOpenPage={(target) => {
          const page = pages.find((p) => p.slug === target);
          if (page) router.replace(page.href, { scroll: false });
        }}
      />
    </div>
  );
}
