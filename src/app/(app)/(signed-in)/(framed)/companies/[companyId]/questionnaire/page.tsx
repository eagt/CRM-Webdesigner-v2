import type { Metadata } from "next";
import { Suspense } from "react";
import { getCompanyAccess } from "@/crm/access";
import { resolveSessionActor } from "@/crm/auth/resolve-actor";
import { questionnaireDone } from "@/crm/client-questionnaire";
import { submitClientAnswersAction } from "@/crm/client-questionnaire-action";
import {
  prepareClientLogoAction,
  prepareClientPhotoAction,
  prepareMediaUploadAction,
  verifyClientLogoAction,
  verifyClientPhotoAction,
  verifyMediaUploadsAction,
} from "@/crm/media/actions";
import { ClientQuestionnaire } from "@/crm/questionnaire/ClientQuestionnaire";
import { clientStrings } from "@/crm/questionnaire/strings";
import { Alert } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { PageFrame, PageTitle, SectionTitle } from "@/crm/PageFrame";

/**
 * A client's questionnaire for one company (P5.9): `/companies/<company id>/questionnaire`.
 * Only a person on that company (or an administrator of its organisation)
 * sees the form; anyone else gets a plain refusal that does not say whether
 * the company exists. When the company already has its first site, the page
 * says the answers were sent instead of showing the form again. The form sends
 * the answers to the team; it calls no AI.
 */
export const metadata: Metadata = {
  title: "Questionnaire | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return [{ companyId: "off" }];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Body({
  params,
}: {
  params: PageProps<"/companies/[companyId]/questionnaire">["params"];
}) {
  const { companyId } = await params;
  const actor = await resolveSessionActor();
  const access =
    actor && UUID.test(companyId)
      ? await getCompanyAccess(actor.db, {
          organisationId: actor.organisationId,
          companyId,
          userId: actor.authorId,
        }).catch(() => null)
      : null;
  if (!actor || !access || !(access.role === "admin" || access.assigned)) {
    return (
      <Alert variant="destructive">
        This questionnaire is not available to you. Ask the person who sent you
        the link.
      </Alert>
    );
  }
  const done = await questionnaireDone(actor.db, {
    organisationId: actor.organisationId,
    companyId,
  }).catch(() => false);
  if (done) {
    return (
      <Card>
        <CardContent>
          <section aria-labelledby="done" className="flex flex-col gap-3">
            <SectionTitle id="done">{clientStrings.thanks.title}</SectionTitle>
            <p className="m-0">{clientStrings.problem.already_done}</p>
          </section>
        </CardContent>
      </Card>
    );
  }
  return (
    <ClientQuestionnaire
      companyId={companyId}
      send={submitClientAnswersAction}
      // A client's logo goes through its own two steps (X.32): a signed
      // address only under the company's client-logo folder, PNG, JPEG or
      // WebP up to 2 MB, then a read-back of the stored file. The team's
      // upload is the media library's, with the same read-back.
      prepareUpload={
        access.role === "client"
          ? prepareClientLogoAction.bind(null, companyId)
          : prepareMediaUploadAction.bind(null, { companyId })
      }
      verifyUpload={
        access.role === "client"
          ? verifyClientLogoAction.bind(null, companyId)
          : verifyMediaUploadsAction.bind(null, { companyId })
      }
      // A client's photos go through the same two steps with their own folder,
      // up to 5 MB each (P3.25b).
      preparePhoto={
        access.role === "client"
          ? prepareClientPhotoAction.bind(null, companyId)
          : prepareMediaUploadAction.bind(null, { companyId })
      }
      verifyPhoto={
        access.role === "client"
          ? verifyClientPhotoAction.bind(null, companyId)
          : verifyMediaUploadsAction.bind(null, { companyId })
      }
    />
  );
}

export default function CompanyQuestionnairePage({
  params,
}: PageProps<"/companies/[companyId]/questionnaire">) {
  return (
    <PageFrame width="wide">
      <PageTitle>{clientStrings.title}</PageTitle>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Body params={params} />
      </Suspense>
    </PageFrame>
  );
}
