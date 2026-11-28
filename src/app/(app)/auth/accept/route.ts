import { NextResponse, type NextRequest } from "next/server";
import { QUESTIONNAIRE_NEXT } from "@/crm/auth/invite";
import { createSessionClient } from "@/crm/auth/session";

/**
 * Accepting an invitation (P5.1): `/auth/accept?token_hash=…&type=invite`.
 * The link is made by `createInvite` (`src/crm/auth/invite.ts`). The token is
 * checked and spent here (`verifyOtp`, the server-side flow of
 * https://supabase.com/docs/guides/auth/passwords), which starts the session,
 * and the person then chooses a password. Only `invite` is accepted, and the
 * place to go next is fixed, so nothing in the address decides where a person
 * lands (the one exception, P5.9: a client's link may carry the path of their
 * project's questionnaire, and nothing else). A link that does not work goes to sign-in with a fixed notice.
 *
 * A link opened by a mail or chat scanner is spent by the scan. Invitations
 * are passed on by hand, not by email, so this is rare; the person asks for a
 * new link.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const failed = () =>
    NextResponse.redirect(new URL("/sign-in?error=invite", request.url));
  if (!tokenHash || searchParams.get("type") !== "invite") return failed();
  const client = await createSessionClient();
  if (!client) return failed();
  const { error } = await client.auth.verifyOtp({
    type: "invite",
    token_hash: tokenHash,
  });
  if (error) return failed();
  // A client invited to a project carries on to its questionnaire once they
  // have a password. Only that one path is accepted; anything else is ignored.
  const next = searchParams.get("next");
  const target = new URL("/auth/set-password", request.url);
  if (next && QUESTIONNAIRE_NEXT.test(next)) {
    target.searchParams.set("next", next);
  }
  return NextResponse.redirect(target);
}
