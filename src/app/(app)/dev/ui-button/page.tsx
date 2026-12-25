import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { RiAddLine } from "@remixicon/react";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { Button } from "@/components/ui/button";
import { ClickCounter } from "./ClickCounter";
import { UI } from "./strings";

/**
 * The shadcn Button on its own page: `/dev/ui-button` (UI1.4). A development
 * aid like the other `/dev/*` previews (only with `ENABLE_DEV_PREVIEWS=true`, a
 * 404 otherwise), so the unit, end-to-end and screenshot tests can open the
 * component and the build can show that `cacheComponents` prerenders a page
 * that uses it. It reads no data and is not linked from anywhere.
 */
export const metadata: Metadata = {
  title: "Button preview | Webdesigner CRM",
  robots: { index: false, follow: false },
};

const VARIANTS = [
  "default",
  "outline",
  "secondary",
  "ghost",
  "destructive",
  "link",
] as const;

const SIZES = ["xs", "sm", "default", "lg"] as const;

export default function ButtonPreviewPage() {
  if (!devPreviewsEnabled()) notFound();
  return (
    <main id="main" className="flex flex-col gap-6 p-4">
      <h1>{UI.title}</h1>
      <p>{UI.intro}</p>

      <section aria-labelledby="variants" className="flex flex-col gap-3">
        <h2 id="variants">{UI.variantsHeading}</h2>
        <div className="flex flex-wrap items-center gap-3">
          {VARIANTS.map((variant) => (
            <Button key={variant} variant={variant}>
              {UI.variantLabel}
            </Button>
          ))}
        </div>
      </section>

      <section aria-labelledby="sizes" className="flex flex-col gap-3">
        <h2 id="sizes">{UI.sizesHeading}</h2>
        <div className="flex flex-wrap items-center gap-3">
          {SIZES.map((size) => (
            <Button key={size} size={size}>
              {UI.sizeLabel}
            </Button>
          ))}
          <Button size="icon" aria-label={UI.addIcon}>
            <RiAddLine />
          </Button>
        </div>
      </section>

      <section aria-labelledby="states" className="flex flex-col gap-3">
        <h2 id="states">{UI.statesHeading}</h2>
        <div className="flex flex-wrap items-center gap-3">
          <Button disabled>{UI.disabled}</Button>
        </div>
        <ClickCounter />
      </section>
    </main>
  );
}
