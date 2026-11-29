"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { SiteSpec } from "@/spec";
import { PortalPreview } from "./PortalPreview";
import { renderPortalDocument } from "./preview-document";
import { PORTAL } from "./strings";
import styles from "./portal.module.css";

export interface PreviewPage {
  slug: string;
  title: string;
  /** The address of this project screen showing that page. */
  href: string;
}

/** The page links and the read-only preview, for the project screen. */
export function SitePreview({
  spec,
  slug,
  pages,
  sectionCss,
}: {
  spec: SiteSpec;
  slug: string;
  pages: PreviewPage[];
  sectionCss: readonly string[];
}) {
  const router = useRouter();
  const shown = renderPortalDocument(spec, slug, sectionCss).slug;
  const current = pages.find((page) => page.slug === shown) ?? pages[0];
  return (
    <div className={styles.previewBlock}>
      {pages.length > 1 ? (
        <nav aria-label={PORTAL.pagesNav}>
          <ul className={styles.pageLinks}>
            {pages.map((page) => (
              <li key={page.slug}>
                <Link
                  href={page.href}
                  className={styles.link}
                  aria-current={page.slug === shown ? "page" : undefined}
                >
                  {page.title || PORTAL.homePage}
                </Link>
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
        onOpenPage={(target) => {
          const page = pages.find((p) => p.slug === target);
          if (page) router.replace(page.href, { scroll: false });
        }}
      />
    </div>
  );
}
