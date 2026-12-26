"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar";
import { shellStrings } from "./strings";

export type ShellLink = { href: string; label: string };

/** A link is current on its own page and on every page below it. */
function isCurrent(pathname: string, href: string) {
  return pathname === href || pathname.startsWith(`${href}/`);
}

function Links({ links }: { links: ShellLink[] }) {
  const pathname = usePathname() ?? "";
  const { setOpenMobile } = useSidebar();
  // The Companies link also covers `/companies/<id>/...`; `/admin` must not
  // stay marked on `/admin/ai`, so the longest matching link wins.
  const best = links
    .filter((l) => isCurrent(pathname, l.href))
    .sort((a, b) => b.href.length - a.href.length)[0];
  return (
    <nav aria-label={shellStrings.navigationLabel}>
      <SidebarMenu>
        {links.map((link) => (
          <SidebarMenuItem key={link.href}>
            <SidebarMenuButton
              isActive={best?.href === link.href}
              render={
                <Link
                  href={link.href}
                  aria-current={best?.href === link.href ? "page" : undefined}
                  onClick={() => setOpenMobile(false)}
                />
              }
            >
              {link.label}
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </nav>
  );
}

/**
 * The frame of the account screens: the navigation on the Sidebar, who is
 * signed in and Sign Out in its footer, a skip link first. The screens inside
 * draw their own `<main id="main">`. Under 768px the Sidebar is a dialog
 * opened from the trigger in the top bar.
 */
export function ShellFrame({
  links,
  email,
  signOut,
  children,
}: {
  links: ShellLink[];
  email: string;
  signOut: () => Promise<void>;
  children: ReactNode;
}) {
  return (
    <SidebarProvider>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:start-2 focus:top-2 focus:z-50 focus:bg-background focus:px-3 focus:py-2"
      >
        {shellStrings.skipToMain}
      </a>
      <Sidebar>
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <Links links={links} />
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
        <SidebarFooter>
          <p className="px-2 text-sm break-all">{email}</p>
          <form action={signOut}>
            <Button type="submit" variant="outline" className="w-full">
              {shellStrings.signOut}
            </Button>
          </form>
        </SidebarFooter>
      </Sidebar>
      <SidebarInset as="div">
        <header className="flex h-12 items-center gap-2 border-b px-3">
          <SidebarTrigger />
        </header>
        {children}
      </SidebarInset>
    </SidebarProvider>
  );
}
