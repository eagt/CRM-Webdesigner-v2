"use client";

import Link from "next/link";
import { startTransition } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { shellStrings } from "./strings";

/**
 * Who is signed in, a link to the account and Sign Out, in one menu on the
 * Sidebar footer. The menu is portalled, so Sign Out runs the server action
 * directly (a `<form>` could not wrap it). Focus goes back to the trigger when
 * the menu closes, and Escape closes it.
 */
export function AccountMenu({
  email,
  signOut,
}: {
  email: string;
  signOut: () => Promise<void>;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="outline" className="w-full" />}
      >
        {shellStrings.accountMenu}
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start">
        <DropdownMenuGroup>
          <DropdownMenuLabel className="break-all">{email}</DropdownMenuLabel>
          <DropdownMenuItem render={<Link href="/account" />}>
            {shellStrings.links.account}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => startTransition(() => signOut())}
        >
          {shellStrings.signOut}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
