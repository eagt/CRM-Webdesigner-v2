import type { Metadata } from "next";
import { Suspense } from "react";
import { getProjectAccess } from "@/crm/access";
import { resolveSessionActor } from "@/crm/auth/resolve-actor";
import { questionnaireDone } from "@/crm/client-questionnaire";
import { submitClientAnswersAction } from "@/crm/client-questionnaire-action";
import { prepareMediaUploadAction } from "@/crm/media/actions";
import { ClientQuestionnaire } from "@/crm/questionnaire/ClientQuestionnaire";
import styles from "@/crm/questionnaire/questionnaire.module.css";
import authStyles from "@/crm/auth/auth.module.css";

/**
 * A client's questionnaire for one project (P5.9): `/projects/<project id>/questionnaire`.
 * Only a person on that project (or an administrator of its organisation)
 * sees the form; anyone else gets a plain refusal that does not say whether
 * the project exists. When the project already has its first site, the page
 * says the answers were sent instead of showing the form again. The form sends
 * the answers to the team; it calls no AI.
 */
export const metadata: Metadata = {
  title: "Questionnaire | Webdesigner CRM",
  robots: { index: false, follow: false },
};

export function generateStaticParams() {
  return [{ projectId: "off" }];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function Body({
  params,
}: {
  params: PageProps<"/projects/[projectId]/questionnaire">["params"];
}) {
  const { projectId } = await params;
  const actor = await resolveSessionActor();
  const access =
    actor && UUID.test(projectId)
      ? await getProjectAccess(actor.db, {
          organisationId: actor.organisationId,
          projectId,
          userId: actor.authorId,
        }).catch(() => null)
      : null;
  if (!actor || !access || !(access.role === "admin" || access.assigned)) {
    return (
      <p role="alert" className={authStyles.error}>
        This questionnaire is not available to you. Ask the person who sent you
        the link.
      </p>
    );
  }
  const done = await questionnaireDone(actor.db, {
    organisationId: actor.organisationId,
    projectId,
  }).catch(() => false);
  if (done) {
    return (
      <section aria-labelledby="done">
        <h2 id="done">Thank you</h2>
        <p>Your answers for this project were already sent.</p>
      </section>
    );
  }
  return (
    <ClientQuestionnaire
      projectId={projectId}
      send={submitClientAnswersAction}
      // Clients do not add files: they paste a link to their logo instead.
      prepareUpload={
        access.role === "client"
          ? undefined
          : prepareMediaUploadAction.bind(null, { projectId })
      }
    />
  );
}

export default function ProjectQuestionnairePage({
  params,
}: PageProps<"/projects/[projectId]/questionnaire">) {
  return (
    <main id="main" className={styles.page}>
      <h1 className={styles.title}>Tell us about your business</h1>
      <Suspense fallback={<p role="status">Loading…</p>}>
        <Body params={params} />
      </Suspense>
    </main>
  );
}
