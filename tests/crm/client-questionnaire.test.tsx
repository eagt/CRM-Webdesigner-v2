import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fireEvent, render, screen, act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { QUESTIONNAIRE_NEXT, questionnairePath } from "@/crm/auth/invite";
import {
  CLIENT_PROBLEM,
  ClientQuestionnaire,
} from "@/crm/questionnaire/ClientQuestionnaire";
import type { QuestionnaireAnswers } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";

// P5.9: the client's side. The server side is in
// `tests/integration/client-questionnaire.test.ts`.

const answers: QuestionnaireAnswers = JSON.parse(
  readFileSync(
    join(process.cwd(), "tests/fixtures/questionnaire/bakery.json"),
    "utf8",
  ),
);
const COMPANY = "11111111-1111-4111-8111-111111111111";

// The form itself has its own tests: here it completes at once with the answers.
vi.mock("@/crm/questionnaire/Questionnaire", () => ({
  Questionnaire: ({
    onComplete,
    initialDraft,
  }: {
    onComplete: (a: unknown) => void;
    initialDraft?: unknown;
  }) => (
    <div>
      <p>{initialDraft ? "form with the earlier answers" : "empty form"}</p>
      <button type="button" onClick={() => onComplete(answers)}>
        Finish the questions
      </button>
    </div>
  ),
}));

const click = async (name: string | RegExp) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
};

describe("the client's questionnaire", () => {
  it("sends the answers and the company, and thanks them", async () => {
    const send = vi.fn(async () => ({ ok: true as const, siteId: "s" }));
    const { container } = render(
      <ClientQuestionnaire companyId={COMPANY} send={send} />,
    );
    await click("Finish the questions");
    expect(
      screen.getByRole("heading", { name: "Send your answers" }),
    ).toBeTruthy();
    expect(send).not.toHaveBeenCalled();
    await expectNoA11yViolations(container, { page: true });
    await click("Send My Answers");
    expect(send).toHaveBeenCalledWith({ companyId: COMPANY, answers });
    expect(screen.getByRole("heading", { name: "Thank you" })).toBeTruthy();
    expect(container.textContent).toMatch(/sent to the team/);
    await expectNoA11yViolations(container, { page: true });
  });

  it.each(["invalid", "not_allowed", "not_found", "failed"] as const)(
    "says `%s` in words, keeps the answers and offers to send again",
    async (code) => {
      let calls = 0;
      const send = vi.fn(async () => {
        calls += 1;
        return calls === 1
          ? { ok: false as const, code }
          : { ok: true as const, siteId: "s" };
      });
      render(<ClientQuestionnaire companyId={COMPANY} send={send} />);
      await click("Finish the questions");
      await click("Send My Answers");
      expect(screen.getByRole("alert").textContent).toBe(CLIENT_PROBLEM[code]);
      await click("Send Again");
      expect(send).toHaveBeenCalledTimes(2);
      expect(send).toHaveBeenLastCalledWith({ companyId: COMPANY, answers });
      expect(screen.getByRole("heading", { name: "Thank you" })).toBeTruthy();
    },
  );

  it("treats `already_done` as done, not as an error", async () => {
    render(
      <ClientQuestionnaire
        companyId={COMPANY}
        send={async () => ({ ok: false, code: "already_done" })}
      />,
    );
    await click("Finish the questions");
    await click("Send My Answers");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByRole("heading", { name: "Thank you" })).toBeTruthy();
  });

  it("a send that throws reads as 'could not be sent', not a crash", async () => {
    render(
      <ClientQuestionnaire
        companyId={COMPANY}
        send={async () => {
          throw new Error("network");
        }}
      />,
    );
    await click("Finish the questions");
    await click("Send My Answers");
    expect(screen.getByRole("alert").textContent).toBe(CLIENT_PROBLEM.failed);
  });

  it("can go back and change an answer, starting from the earlier ones", async () => {
    render(
      <ClientQuestionnaire
        companyId={COMPANY}
        send={async () => ({ ok: true, siteId: "s" })}
      />,
    );
    expect(screen.getByText("empty form")).toBeTruthy();
    await click("Finish the questions");
    await click("Go Back and Change an Answer");
    expect(screen.getByText("form with the earlier answers")).toBeTruthy();
  });
});

describe("the one path an invitation may carry", () => {
  it("is the questionnaire of a company, and nothing else", () => {
    expect(QUESTIONNAIRE_NEXT.test(questionnairePath(COMPANY))).toBe(true);
    for (const bad of [
      "/account",
      "https://evil.example/companies/x/questionnaire",
      "//evil.example",
      `/companies/${COMPANY}/questionnaire/../../admin`,
      `/companies/${COMPANY}/questionnaire?x=1`,
      `/companies/not-a-uuid/questionnaire`,
      `/companies/${COMPANY}/editor`,
      "",
    ]) {
      expect(QUESTIONNAIRE_NEXT.test(bad), bad).toBe(false);
    }
  });

  it("this module never reaches an AI (the client's path calls none)", () => {
    for (const file of [
      "src/crm/client-questionnaire.ts",
      "src/crm/client-questionnaire-action.ts",
    ]) {
      const source = readFileSync(join(process.cwd(), file), "utf8");
      expect(source, file).not.toMatch(
        /from "(@\/ai|\.\.\/ai|\.\/generation|\.\/ai-provider)/,
      );
      expect(source, file).not.toMatch(
        /resolveAiClient|runGeneration|generateSite/,
      );
    }
  });
});
