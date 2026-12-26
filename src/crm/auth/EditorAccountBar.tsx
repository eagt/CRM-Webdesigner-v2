import Link from "next/link";
import { redirect } from "next/navigation";
import { Button, buttonVariants } from "@/components/ui/button";
import { signOutAction } from "./actions";
import styles from "./auth.module.css";
import { HeaderHeight } from "./HeaderHeight";
import { findMembership } from "./membership";
import { createServiceClient } from "./service-client";
import { getSignedInUser } from "./session";
import { shellStrings } from "./strings";

/**
 * The account header of the editor: the links for the signed-in person's role,
 * who they are, and Sign Out. It stays at the top while the page scrolls;
 * `HeaderHeight` sets `--crm-header-height` so the editor's side columns and
 * preview-size buttons sit below it. The editor does not use the Sidebar (its
 * three columns and preview frame keep their own layout); the other signed-in
 * screens use `SignedInShell`.
 */
export async function EditorAccountBar() {
  const user = await getSignedInUser();
  if (!user) redirect("/sign-in");
  const db = createServiceClient();
  const membership = db
    ? await findMembership(db, user.id).catch(() => null)
    : null;
  const l = shellStrings.links;
  const links: { href: string; label: string }[] = [
    { href: "/account", label: l.account },
  ];
  if (membership?.role !== "client")
    links.push({ href: "/companies", label: l.companies });
  if (membership?.role === "admin")
    links.push(
      { href: "/admin", label: l.people },
      { href: "/admin/ai", label: l.ai },
      { href: "/invite", label: l.invite },
    );
  return (
    <>
      <HeaderHeight />
      <header className={styles.header}>
        <nav aria-label={shellStrings.navigationLabel} className={styles.nav}>
          {links.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className={buttonVariants({ variant: "link" })}
            >
              {link.label}
            </Link>
          ))}
        </nav>
        <div className={styles.who}>
          <span>{user.email ?? shellStrings.noEmail}</span>
          <form action={signOutAction} className={styles.signOut}>
            <Button type="submit" variant="outline">
              {shellStrings.signOut}
            </Button>
          </form>
        </div>
      </header>
    </>
  );
}
