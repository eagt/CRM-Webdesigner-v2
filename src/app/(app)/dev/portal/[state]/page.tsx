import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { loadFixture } from "@/app/(site)/dev/site/fixtures";
import authStyles from "@/crm/auth/auth.module.css";
import portalStyles from "@/crm/portal/portal.module.css";
import { CompanyList } from "@/crm/portal/CompanyList";
import { CompanyScreen } from "@/crm/portal/CompanyScreen";
import type { CompanyViewOutcome } from "@/crm/portal/companies";
import {
  PORTAL_PREVIEW_STATES,
  type PortalPreviewState,
} from "@/crm/portal/preview-states";
import { PORTAL } from "@/crm/portal/strings";
import { NotesPreview } from "@/crm/review/NotesPreview";
import { ReviewStatePreview } from "@/crm/review/ReviewStatePreview";
import { ReviewPreview } from "@/crm/review/ReviewPreview";
import { readSectionCss } from "@/renderer/section-css";

/**
 * The client portal screens with fixed data: `/dev/portal/<state>` (P6.1). A
 * development aid for the screenshot tests: nothing is read from a database
 * and no session is needed. It exists only when `ENABLE_DEV_PREVIEWS=true`;
 * otherwise every address here is a 404 and nothing is prerendered.
 */
/**
 * A blocking route on purpose: the state in the address decides whether the
 * page exists at all (404 when previews are off), so the status must be known
 * before anything streams. Next's "instant navigation" check would otherwise
 * ask for a Suspense boundary around `params`.
 */
export const instant = false;

export const metadata: Metadata = {
  title: "Portal preview | Webdesigner CRM",
  robots: { index: false, follow: false },
};

const COMPANY = "11111111-1111-4111-8111-111111111111";
const SITE = "22222222-2222-4222-8222-222222222222";

const isState = (value: string): value is PortalPreviewState =>
  (PORTAL_PREVIEW_STATES as readonly string[]).includes(value);

export function generateStaticParams() {
  if (!devPreviewsEnabled()) return [{ state: "off" }];
  return PORTAL_PREVIEW_STATES.map((state) => ({ state }));
}

function outcomeFor(state: PortalPreviewState): CompanyViewOutcome {
  const spec = loadFixture("valid-studio");
  if (!spec) throw new Error("The valid-studio fixture is missing");
  const base = {
    ok: true as const,
    company: { id: COMPANY, name: "Fennel & Flour Bakery" },
    sites: [{ id: SITE }],
    versionMissing: false,
  };
  if (state === "company-no-site") return { ...base, sites: [], site: null };
  if (state === "company-refused") return { ok: false, code: "not_found" };
  return {
    ...base,
    site: {
      id: SITE,
      latestVersion: 3,
      shownVersion: state === "company-old-version" ? 1 : 3,
      spec,
      history: [
        {
          version: 3,
          summary: "Changed the opening hours",
          createdAt: "2026-11-29T10:30:00Z",
        },
        { version: 2, summary: "", createdAt: "2026-11-28T15:00:00Z" },
        {
          version: 1,
          summary: "Created from the questionnaire",
          createdAt: "2026-11-27T09:00:00Z",
        },
      ],
      historyTruncated: false,
    },
  };
}

export default async function PortalPreviewPage({
  params,
}: PageProps<"/dev/portal/[state]">) {
  const { state } = await params;
  if (!devPreviewsEnabled() || !isState(state)) notFound();
  if (state === "list" || state === "list-empty") {
    return (
      <main
        id="main"
        className={`${authStyles.page} ${portalStyles.companyPage}`}
      >
        <h1 className={authStyles.title}>{PORTAL.listTitle}</h1>
        <p className={authStyles.intro}>{PORTAL.listIntro}</p>
        <CompanyList
          outcome={{
            ok: true,
            companies:
              state === "list"
                ? [
                    { id: COMPANY, name: "Fennel & Flour Bakery" },
                    { id: SITE, name: "Hollis Florist" },
                  ]
                : [],
          }}
        />
      </main>
    );
  }
  if (state.startsWith("state-")) {
    const kind = {
      "state-none": "none",
      "state-none-client": "none",
      "state-requested": "requested",
      "state-requested-failed": "requested",
      "state-approved": "approved",
      "state-changes": "changes_requested",
    } as const;
    return (
      <main
        id="main"
        className={`${authStyles.page} ${portalStyles.companyPage}`}
      >
        <h1 className={authStyles.title}>Fennel &amp; Flour Bakery</h1>
        <ReviewStatePreview
          state={kind[state as keyof typeof kind]}
          // The buttons to decide a review are the client's, so those previews are the client's view.
          canRequest={
            state !== "state-none-client" &&
            !state.startsWith("state-requested")
          }
          failing={state === "state-requested-failed"}
        />
      </main>
    );
  }
  if (state === "notes" || state === "notes-failed") {
    return (
      <main
        id="main"
        className={`${authStyles.page} ${portalStyles.companyPage}`}
      >
        <h1 className={authStyles.title}>Fennel &amp; Flour Bakery</h1>
        <NotesPreview failing={state === "notes-failed"} />
      </main>
    );
  }
  if (state === "review" || state === "review-failed") {
    const spec = loadFixture("valid-studio");
    if (!spec) throw new Error("The valid-studio fixture is missing");
    return (
      <main
        id="main"
        className={`${authStyles.page} ${portalStyles.companyPage}`}
      >
        <h1 className={authStyles.title}>Fennel &amp; Flour Bakery</h1>
        <ReviewPreview
          spec={spec}
          sectionCss={readSectionCss()}
          failing={state === "review-failed"}
        />
      </main>
    );
  }
  const outcome = outcomeFor(state);
  return (
    <main
      id="main"
      className={`${authStyles.page} ${portalStyles.companyPage}`}
    >
      {outcome.ok ? null : (
        <h1 className={authStyles.title}>{PORTAL.listTitle}</h1>
      )}
      <CompanyScreen
        role={
          state === "company-client"
            ? "client"
            : state === "company-team"
              ? "team"
              : "admin"
        }
        outcome={outcome}
        page=""
        sectionCss={readSectionCss()}
        questionnaireHref={`/companies/${COMPANY}/questionnaire`}
      />
    </main>
  );
}
