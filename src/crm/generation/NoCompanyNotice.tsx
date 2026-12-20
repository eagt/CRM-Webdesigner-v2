import Link from "next/link";
import type { NoCompany } from "../auth/resolve-actor";
import authStyles from "../auth/auth.module.css";
import styles from "../questionnaire/questionnaire.module.css";
import { FAILURE, NO_COMPANY } from "./strings";

/** In place of a form that could only fail at the end: there is no company (X.7). */
export function NoCompanyNotice({ code }: { code: NoCompany }) {
  return (
    <>
      <h1 className={styles.title}>{FAILURE[code].title}</h1>
      <p>{NO_COMPANY.body[code]}</p>
      {code === "no_company" ? (
        <p>
          <Link className={authStyles.link} href="/companies">
            {NO_COMPANY.create}
          </Link>
        </p>
      ) : null}
    </>
  );
}
