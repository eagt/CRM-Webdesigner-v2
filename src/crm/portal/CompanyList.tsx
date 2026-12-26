import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { companyHref } from "./links";
import type { CompanyListOutcome } from "./companies";
import { PORTAL } from "./strings";

/** One company as a Card with its link: shared by the list and the manager. */
export function CompanyCard({
  name,
  href,
  children,
}: {
  name: string;
  href?: string;
  children?: React.ReactNode;
}) {
  return (
    <Card
      size="sm"
      className="flex-row flex-wrap items-center gap-2 px-4 py-2 min-h-11"
    >
      {href ? (
        <Link
          href={href}
          className={buttonVariants({
            variant: "link",
            className:
              "h-auto min-h-9 min-w-0 justify-start px-0 text-left whitespace-normal underline [overflow-wrap:anywhere]",
          })}
          aria-label={PORTAL.open(name)}
        >
          {name}
        </Link>
      ) : (
        <span className="min-w-0 [overflow-wrap:anywhere]">{name}</span>
      )}
      {children}
    </Card>
  );
}

/**
 * The companies a person may look at (P6.1), with links to start a new site
 * from the questionnaire or import one from its address (P7.10) for anyone
 * who may (`canCreate`: the team, never a client).
 */
export function CompanyList({
  outcome,
}: {
  outcome: CompanyListOutcome;
  canCreate?: boolean;
}) {
  if (!outcome.ok) {
    return <Alert variant="destructive">{PORTAL.listFailed}</Alert>;
  }
  if (outcome.companies.length === 0) {
    return <p className="text-muted-foreground">{PORTAL.listEmpty}</p>;
  }
  return (
    <ul className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-2 p-0">
      {outcome.companies.map((company) => (
        <li key={company.id}>
          <CompanyCard name={company.name} href={companyHref(company.id)} />
        </li>
      ))}
    </ul>
  );
}
