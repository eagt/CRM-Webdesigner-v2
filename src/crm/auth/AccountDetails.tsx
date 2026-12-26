import Link from "next/link";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { PageTitle, SectionTitle } from "@/crm/PageFrame";
import { accountStrings as t } from "./strings";

/** What the account page shows, worked out by the page from the signed-in person. */
export interface AccountView {
  /** "Your account", or a client's company name when they have one company. */
  title: string;
  /** The person has just chosen a password (`?password=saved`). */
  passwordSaved: boolean;
  email: string;
  /** The role in words, or why there is none yet. */
  roleText: string;
  /** A client's companies, each with its sites ("Site 1", "Site 2", oldest first). */
  companies: {
    id: string;
    name: string;
    sites: { id: string; label: string }[];
  }[];
}

/**
 * The account page (P5.1; a client's companies since P5.9): who is signed in,
 * their role, a client's way into their company and its questionnaire, and the
 * way to change the password. The page loads the data; this only draws it
 * (UI4.3). Every link is a real link drawn as a Button.
 */
export function AccountDetails({ view }: { view: AccountView }) {
  const several = view.companies.length > 1;
  return (
    <>
      <PageTitle>{view.title}</PageTitle>
      {view.passwordSaved ? (
        <Alert role="status">{t.passwordSaved}</Alert>
      ) : null}
      <Card size="sm">
        <CardContent>
          <dl className="m-0 grid grid-cols-[minmax(0,1fr)] gap-x-6 gap-y-1 sm:grid-cols-[auto_minmax(0,1fr)]">
            <dt className="font-medium">{t.email}</dt>
            <dd className="m-0 [overflow-wrap:anywhere]">{view.email}</dd>
            <dt className="mt-2 font-medium sm:mt-0">{t.role}</dt>
            <dd className="m-0 [overflow-wrap:anywhere]">{view.roleText}</dd>
          </dl>
        </CardContent>
      </Card>
      {view.companies.length > 0 ? (
        <div className="flex flex-col gap-3">
          <SectionTitle>{t.companiesHeading}</SectionTitle>
          <ul className="m-0 grid list-none grid-cols-[minmax(0,1fr)] gap-2 p-0">
            {view.companies.map((company) => (
              <li key={company.id}>
                <Card size="sm">
                  <CardContent className="flex flex-col gap-2">
                    {several ? (
                      <span className="font-medium [overflow-wrap:anywhere]">
                        {company.name}
                      </span>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      {company.sites.map((site) => (
                        <Button
                          key={site.id}
                          variant="outline"
                          size="sm"
                          render={
                            <Link
                              href={`/companies/${company.id}?site=${site.id}`}
                            />
                          }
                        >
                          {site.label}
                        </Button>
                      ))}
                      <Button
                        variant="outline"
                        size="sm"
                        render={
                          <Link
                            href={`/companies/${company.id}/questionnaire`}
                          />
                        }
                      >
                        {t.openQuestionnaire}
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div>
        <Button
          variant="outline"
          size="lg"
          render={<Link href="/auth/set-password" />}
        >
          {t.changePassword}
        </Button>
      </div>
    </>
  );
}
