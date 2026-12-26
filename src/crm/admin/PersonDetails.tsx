import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageTitle, SectionTitle } from "@/crm/PageFrame";
import { AccessForm } from "./AccessForm";
import type { CompanyAccessView, Person } from "./admin";
import { RoleForm } from "./RoleForm";
import { adminStrings } from "./strings";

const t = adminStrings.person;

/**
 * One person (P5.6): their role, then their access to each company. An
 * administrator has every company and every right, so there is nothing to set
 * for them. The page loads the data; this only draws it (UI4.3).
 */
export function PersonDetails({
  person,
  companies,
}: {
  person: Person;
  companies: CompanyAccessView[];
}) {
  return (
    <>
      <PageTitle>{person.email ?? t.noEmail}</PageTitle>
      <div>
        <Button
          variant="link"
          className="h-auto min-h-6 px-0 underline"
          render={<Link href="/admin" />}
        >
          {t.back}
        </Button>
      </div>
      <div className="flex flex-col gap-3">
        <SectionTitle>{t.roleHeading}</SectionTitle>
        <RoleForm userId={person.userId} role={person.role} />
      </div>
      <div className="flex flex-col gap-3">
        <SectionTitle>{t.companiesHeading}</SectionTitle>
        {person.role === "admin" ? (
          <p className="m-0">{t.adminHasEverything}</p>
        ) : companies.length === 0 ? (
          <p className="m-0">{t.noCompanies}</p>
        ) : (
          <div className="flex flex-col gap-4">
            {companies.map((company) => (
              <AccessForm
                key={company.companyId}
                userId={person.userId}
                role={person.role as "team" | "client"}
                company={company}
              />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
