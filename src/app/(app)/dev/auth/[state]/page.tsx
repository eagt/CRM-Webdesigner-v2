import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { devPreviewsEnabled } from "@/app/dev-previews";
import {
  AuthPage,
  INVITE_INTRO,
  SET_PASSWORD_INTRO,
  SIGN_IN_INTRO,
} from "@/crm/auth/AuthPage";
import { AuthPreview } from "@/crm/auth/AuthPreview";
import {
  AUTH_PREVIEW_STATES,
  type AuthPreviewState,
} from "@/crm/auth/auth-preview-states";

/**
 * The sign-in, set-password and invitation screens with fixed data:
 * `/dev/auth/<state>` (P5.1). A development aid for the screenshot tests: the
 * forms use fake actions, so no server, session or database is touched. It
 * exists only when `ENABLE_DEV_PREVIEWS=true`; otherwise every address here
 * is a 404 and nothing is prerendered.
 */
/**
 * A blocking route on purpose (X.31): the page itself decides whether the
 * preview exists (404 when previews are off or the state is unknown), so the
 * status must be known before anything streams. Next's instant-navigation
 * check would otherwise ask for a Suspense boundary around `params`.
 */
export const instant = false;

export const metadata: Metadata = {
  title: "Sign-in screens preview | Webdesigner CRM",
  robots: { index: false, follow: false },
};

const SCREEN: Record<AuthPreviewState, { title: string; intro: string }> = {
  "sign-in": { title: "Sign in", intro: SIGN_IN_INTRO },
  "sign-in-refused": { title: "Sign in", intro: SIGN_IN_INTRO },
  "set-password": { title: "Choose a password", intro: SET_PASSWORD_INTRO },
  "set-password-refused": {
    title: "Choose a password",
    intro: SET_PASSWORD_INTRO,
  },
  invite: { title: "Invite a person", intro: INVITE_INTRO },
  "invite-link": { title: "Invite a person", intro: INVITE_INTRO },
};

const isState = (value: string): value is AuthPreviewState =>
  Object.hasOwn(SCREEN, value);

export function generateStaticParams() {
  if (!devPreviewsEnabled()) return [{ state: "off" }];
  return AUTH_PREVIEW_STATES.map((state) => ({ state }));
}

export default async function AuthPreviewPage({
  params,
}: PageProps<"/dev/auth/[state]">) {
  const { state } = await params;
  if (!devPreviewsEnabled() || !isState(state)) notFound();
  const { title, intro } = SCREEN[state];
  return (
    <AuthPage title={title} intro={intro}>
      <AuthPreview state={state} />
    </AuthPage>
  );
}
