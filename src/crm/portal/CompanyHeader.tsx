import Link from "next/link";
import type { Role } from "@/crm/auth/membership";
import { EXPORT } from "@/crm/export/strings";
import { Button } from "@/components/ui/button";
import { TEXT_EDITS } from "@/crm/text-edits/strings";
import { PORTAL } from "./strings";

/**
 * The company's name, with the actions that belong to the whole company on the
 * right (X.25). Import Site is the team's and the administrator's; Export Site
 * is the administrator's alone and exports the selected site. A client gets
 * the name only.
 */
export function CompanyHeader({
  company,
  siteId,
  role,
  textEdits = false,
}: {
  company: { id: string; name: string };
  siteId?: string;
  role: Role;
  /** Show the link to the text-edit screen (P11.5): the page decides who has use for it. */
  textEdits?: boolean;
}) {
  const base = `/companies/${encodeURIComponent(company.id)}`;
  return (
    <div
      className="mb-3 grid gap-x-3 gap-y-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center"
      data-testid="company-header"
    >
      <h1 className="m-0 text-2xl leading-tight font-semibold break-words">
        {company.name}
      </h1>
      {role !== "client" || textEdits ? (
        <div className="flex flex-wrap gap-2">
          {textEdits ? (
            <Button variant="outline" render={<Link href={`${base}/text`} />}>
              {TEXT_EDITS.link}
            </Button>
          ) : null}
          {role !== "client" ? (
            <>
              <Button
                variant="outline"
                className="border-dashed"
                render={<Link href={`${base}/import`} />}
              >
                {PORTAL.importSite}
              </Button>
              {role === "admin" && siteId ? (
                <Button
                  variant="outline"
                  render={
                    <Link
                      href={`${base}/export?site=${encodeURIComponent(siteId)}`}
                    />
                  }
                >
                  {EXPORT.openLink}
                </Button>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
