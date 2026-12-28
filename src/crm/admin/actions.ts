"use server";

import { revalidatePath } from "next/cache";
import {
  AdminError,
  ProviderFormError,
  changeRole,
  clearProvider,
  savePersonAccess,
  saveProvider,
} from "./admin";
import { monitoringMode, reportError } from "@/monitoring";
import { sendTestEmail, type TestEmailOutcome } from "../email/test-email";
import { resolveAdminContext } from "./context";
import { NOT_ADMIN, type AdminFormState } from "./form-state";

/**
 * The server actions behind the admin screens (P5.6). Each one asks who is
 * calling first (`resolveAdminContext`): a server action is found by its id,
 * not its address, so hiding the page protects nothing, this does. They return
 * a state for the form to show, never a database row and never the AI key.
 */

const saved = (message: string): AdminFormState => ({
  status: "saved",
  message,
  issues: [],
});
const failed = (message: string, issues: string[] = []): AdminFormState => ({
  status: "error",
  message,
  issues,
});

const ADMIN_PROBLEM: Record<AdminError["code"], string> = {
  invalid: "That is not valid. Check the form and try again.",
  not_found: "That person is not in your organisation.",
  last_admin:
    "The organisation needs at least one administrator. Make someone else an administrator first.",
  admin_has_everything:
    "Administrators have every company, so there is nothing to set.",
  has_delete_right:
    "This person may delete on a company. Take that right away first, then make them a client.",
  failed: "That could not be saved. Try again.",
};

const text = (data: FormData, name: string) => {
  const value = data.get(name);
  return typeof value === "string" ? value : "";
};

function adminProblem(error: unknown): AdminFormState {
  if (error instanceof AdminError) return failed(ADMIN_PROBLEM[error.code]);
  return failed(ADMIN_PROBLEM.failed);
}

export async function changeRoleAction(
  _previous: AdminFormState,
  data: FormData,
): Promise<AdminFormState> {
  const ctx = await resolveAdminContext();
  if (!ctx) return failed(NOT_ADMIN);
  try {
    await changeRole(ctx, {
      userId: text(data, "userId"),
      role: text(data, "role"),
    });
  } catch (error) {
    return adminProblem(error);
  }
  revalidatePath("/admin", "layout");
  return saved("The role is saved.");
}

/**
 * One company's access for one person. The form sends `assigned`, one
 * `capability` per ticked right, and for each site a `limit:<site id>` per
 * ticked section (none ticked: no limit).
 */
export async function savePersonAccessAction(
  _previous: AdminFormState,
  data: FormData,
): Promise<AdminFormState> {
  const ctx = await resolveAdminContext();
  if (!ctx) return failed(NOT_ADMIN);
  const limits: Record<string, string[]> = {};
  for (const [name, value] of data.entries()) {
    if (name.startsWith("limit:") && typeof value === "string") {
      (limits[name.slice("limit:".length)] ??= []).push(value);
    }
  }
  try {
    await savePersonAccess(ctx, {
      userId: text(data, "userId"),
      companyId: text(data, "companyId"),
      assigned: data.get("assigned") === "on",
      capabilities: data
        .getAll("capability")
        .filter((v) => typeof v === "string"),
      limits,
    });
  } catch (error) {
    return adminProblem(error);
  }
  revalidatePath("/admin", "layout");
  return saved("The access is saved.");
}

export async function saveProviderAction(
  _previous: AdminFormState,
  data: FormData,
): Promise<AdminFormState> {
  const ctx = await resolveAdminContext();
  if (!ctx) return failed(NOT_ADMIN);
  try {
    await saveProvider(ctx, {
      kind: text(data, "kind"),
      baseUrl: text(data, "baseUrl"),
      model: text(data, "model"),
      apiKey: text(data, "apiKey"),
      removeKey: data.get("removeKey") === "on",
    });
  } catch (error) {
    if (error instanceof ProviderFormError) {
      return failed(
        error.code === "key_required"
          ? "Enter the key again."
          : error.code === "encryption_not_configured"
            ? "Keys cannot be stored on this server yet."
            : error.code === "invalid"
              ? "Check the settings below."
              : "The settings could not be saved. Try again.",
        error.issues,
      );
    }
    return failed(ADMIN_PROBLEM.failed);
  }
  revalidatePath("/admin", "layout");
  return saved("The AI service is saved.");
}

export async function clearProviderAction(): Promise<AdminFormState> {
  const ctx = await resolveAdminContext();
  if (!ctx) return failed(NOT_ADMIN);
  try {
    await clearProvider(ctx);
  } catch (error) {
    return adminProblem(error);
  }
  revalidatePath("/admin", "layout");
  return saved("The server's own Claude key is used again.");
}

const countWord = (n: number, word: string) => `${n} ${word}`;

function describeTestEmail(outcome: TestEmailOutcome): AdminFormState {
  if (outcome.status === "off") {
    return failed("Email is switched off. Set EMAIL_PROVIDER to turn it on.");
  }
  if (outcome.status === "invalid") {
    return failed(
      "The email settings are not valid. Check EMAIL_PROVIDER, SMTP_HOST and SMTP_PORT.",
    );
  }
  if (outcome.status === "no_sender") {
    return failed(
      "The organisation has no sender address. Set one in the organisation settings.",
    );
  }
  if (outcome.status === "no_address") {
    return failed("Your account has no email address to send the test to.");
  }
  const queue = `Queued emails: ${countWord(outcome.drained.sent, "sent")}, ${countWord(outcome.drained.retry, "to retry")}, ${countWord(outcome.drained.failed, "failed")}.`;
  if (outcome.status === "failed") {
    return failed(
      `The test email could not be sent${outcome.detail ? ` (${outcome.detail})` : ""}. ${queue}`,
    );
  }
  return saved(`The test email was sent to your address. ${queue}`);
}

/** Send a test email to the signed-in administrator's own address (P6.5b). */
export async function sendTestEmailAction(
  _previous: AdminFormState,
  _data: FormData,
): Promise<AdminFormState> {
  const ctx = await resolveAdminContext();
  if (!ctx) return failed(NOT_ADMIN);
  let address: string | null = null;
  try {
    const { data } = await ctx.db.auth.admin.getUserById(ctx.adminId);
    address = data.user?.email ?? null;
  } catch {
    address = null;
  }
  const outcome = await sendTestEmail(ctx.db, ctx.organisationId, address);
  return describeTestEmail(outcome);
}

/**
 * Report one fixed test error (X.2), so the owner can see monitoring work
 * after setting `SENTRY_DSN`. The message and label are fixed: nothing the
 * caller sends goes into the report. The reporter sends the same problem once
 * a minute, which the answer says.
 */
export async function sendTestErrorAction(
  _previous: AdminFormState,
  _data: FormData,
): Promise<AdminFormState> {
  const ctx = await resolveAdminContext();
  if (!ctx) return failed(NOT_ADMIN);
  await reportError(new Error("Test error from the admin page"), {
    where: "admin:test-error",
  });
  const again = "The same test is sent only once a minute.";
  return monitoringMode(process.env) === "sentry"
    ? saved(`The test error was sent to Sentry. ${again}`)
    : saved(
        `The test error reached the server log only, because SENTRY_DSN is not set (or is not a valid https address). ${again}`,
      );
}
