import { NextResponse, type NextRequest } from "next/server";
import { createSessionClient } from "@/crm/auth/session";

/**
 * Accepting an invitation (P5.1): `/auth/accept?token_hash=…&type=invite`.
 * The link is made by `createInvite` (`src/crm/auth/invite.ts`). The token is
 * checked and spent here (`verifyOtp`, the server-side flow of
 * https://supabase.com/docs/guides/auth/passwords), which starts the session,
 * and the person then chooses a password. Only `invite` is accepted, and the
 * place to go next is fixed, so nothing in the address decides where a person
 * lands. A link that does not work goes to sign-in with a fixed notice.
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
  return NextResponse.redirect(new URL("/auth/set-password", request.url));
}
