import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * The frame of an account or admin screen: the page's `main` (the skip link's
 * target) and its width. One component, so the screens cannot drift apart.
 * Drawn with the design tokens only (UI4.3). The people screens are wider than
 * the AI service form and the account page.
 */
export function PageFrame({
  width = "narrow",
  children,
}: {
  width?: "narrow" | "wide";
  children: ReactNode;
}) {
  return (
    <main
      id="main"
      className={cn(
        "mx-auto flex w-full flex-col gap-6 px-4 pt-8 pb-12",
        width === "wide" ? "max-w-2xl" : "max-w-md",
      )}
    >
      {children}
    </main>
  );
}

/** The screen's one `h1`. */
export function PageTitle({ children }: { children: ReactNode }) {
  return (
    <h1 className="m-0 font-heading text-2xl leading-tight font-semibold [overflow-wrap:anywhere]">
      {children}
    </h1>
  );
}

/** A heading for a part of the screen. */
export function SectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="m-0 font-heading text-lg leading-snug font-semibold">
      {children}
    </h2>
  );
}
