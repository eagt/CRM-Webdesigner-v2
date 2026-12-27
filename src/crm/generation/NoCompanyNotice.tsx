import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageTitle } from "@/crm/PageFrame";
import type { NoCompany } from "../auth/resolve-actor";
import { FAILURE, NO_COMPANY } from "./strings";

/** In place of a form that could only fail at the end: there is no company (X.7). */
export function NoCompanyNotice({ code }: { code: NoCompany }) {
  return (
    <>
      <PageTitle>{FAILURE[code].title}</PageTitle>
      <p className="m-0">{NO_COMPANY.body[code]}</p>
      {code === "no_company" ? (
        <Button render={<Link href="/companies" />} className="self-start">
          {NO_COMPANY.create}
        </Button>
      ) : null}
    </>
  );
}
