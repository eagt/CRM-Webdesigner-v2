import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { PROVIDER_NOTICE } from "@/ai";
import type { AdminFormState } from "@/crm/admin/form-state";
import { AccessForm } from "@/crm/admin/AccessForm";
import type { ProjectAccessView, ProviderScreen } from "@/crm/admin/admin";
import { ProviderForm } from "@/crm/admin/ProviderForm";
import { RoleForm } from "@/crm/admin/RoleForm";
import { expectNoA11yViolations } from "../helpers/axe";

// P5.6: the admin forms: what they show, what they hand the server, how a
// refusal reads, and that the AI key is never on the screen. The rules they
// lean on are in `tests/integration/admin.test.ts`.

const SITE = "11111111-1111-4111-8111-111111111111";
const PROJECT = "22222222-2222-4222-8222-222222222222";
const USER = "33333333-3333-4333-8333-333333333333";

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

async function submit(name: string | RegExp) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

describe("RoleForm", () => {
  it("is accessible, preselects the role, and sends the person and the role", async () => {
    const action = vi.fn(async (_p: AdminFormState, _d: FormData) =>
      saved("The role is saved."),
    );
    const { container } = render(
      <RoleForm userId={USER} role="team" action={action} />,
    );
    expect((screen.getByLabelText("Role") as HTMLSelectElement).value).toBe(
      "team",
    );
    fireEvent.change(screen.getByLabelText("Role"), {
      target: { value: "client" },
    });
    await submit("Save Role");
    const data = action.mock.calls[0][1];
    expect(data.get("userId")).toBe(USER);
    expect(data.get("role")).toBe("client");
    expect(screen.getByRole("status").textContent).toBe("The role is saved.");
    await expectNoA11yViolations(container);
  });

  it("says a refusal in an alert", async () => {
    const { container } = render(
      <RoleForm
        userId={USER}
        role="admin"
        action={async () => failed("The organisation needs an administrator.")}
      />,
    );
    await submit("Save Role");
    expect(screen.getByRole("alert").textContent).toBe(
      "The organisation needs an administrator.",
    );
    await expectNoA11yViolations(container);
  });
});

const project = (over: Partial<ProjectAccessView> = {}): ProjectAccessView => ({
  projectId: PROJECT,
  projectName: "Studio launch",
  assigned: true,
  capabilities: ["publish"],
  sites: [
    {
      siteId: SITE,
      name: "Studio North",
      sections: [
        { id: "sec_hero", label: "Home: hero" },
        { id: "sec_faq", label: "Services: faq" },
      ],
      limit: ["sec_faq"],
    },
  ],
  ...over,
});

describe("AccessForm", () => {
  it("shows a team member's rights and section limit as they are, and is accessible", async () => {
    const { container } = render(
      <AccessForm userId={USER} role="team" project={project()} />,
    );
    const checked = (name: string | RegExp) =>
      (screen.getByRole("checkbox", { name }) as HTMLInputElement).checked;
    expect(checked("Works on this project")).toBe(true);
    expect(checked(/^Publish and unpublish/)).toBe(true);
    expect(checked(/^Delete/)).toBe(false);
    expect(checked("Services: faq")).toBe(true);
    expect(checked("Home: hero")).toBe(false);
    expect(screen.getByText(/With none ticked they may change every section/));
    await expectNoA11yViolations(container);
  });

  it("sends exactly what is ticked: assignment, rights, and sections under the site's name", async () => {
    const action = vi.fn(async (_p: AdminFormState, _d: FormData) =>
      saved("The access is saved."),
    );
    render(
      <AccessForm
        userId={USER}
        role="team"
        project={project({ assigned: false, capabilities: [] })}
        action={action}
      />,
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Works on this project" }),
    );
    fireEvent.click(screen.getByRole("checkbox", { name: /^Delete/ }));
    fireEvent.click(
      screen.getByRole("checkbox", { name: /^Change the design/ }),
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Home: hero" }));
    await submit("Save Access to Studio launch");
    const data = action.mock.calls[0][1];
    expect(data.get("userId")).toBe(USER);
    expect(data.get("projectId")).toBe(PROJECT);
    expect(data.get("assigned")).toBe("on");
    expect(data.getAll("capability").sort()).toEqual([
      "delete",
      "design_tokens",
    ]);
    // The section that was already limited stays ticked (it was not in `limit`), plus the new one.
    expect(data.getAll(`limit:${SITE}`).sort()).toEqual([
      "sec_faq",
      "sec_hero",
    ]);
    expect(screen.getByRole("status").textContent).toBe("The access is saved.");
  });

  it("offers a client only the choice to be on the project", async () => {
    const { container } = render(
      <AccessForm userId={USER} role="client" project={project()} />,
    );
    expect(
      screen.getByRole("checkbox", { name: "Can see this project" }),
    ).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /^Delete/ })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Home: hero" })).toBeNull();
    expect(screen.getByText(/cannot change the site/)).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("says a refusal in an alert and keeps the form", async () => {
    render(
      <AccessForm
        userId={USER}
        role="team"
        project={project()}
        action={async () => failed("That could not be saved. Try again.")}
      />,
    );
    await submit(/^Save Access/);
    expect(screen.getByRole("alert").textContent).toBe(
      "That could not be saved. Try again.",
    );
    expect(
      screen.getByRole("checkbox", { name: "Works on this project" }),
    ).toBeTruthy();
  });
});

const screenOf = (
  current: ProviderScreen["current"],
  localAllowed = false,
): ProviderScreen => ({
  current,
  localAllowed,
});

const openai = {
  config: {
    kind: "openai_compatible" as const,
    baseUrl: "https://api.example.com/v1",
    model: "small-model",
  },
  hasKey: true,
  keyHint: "WXYZ",
  updatedAt: "2031-01-01T00:00:00Z",
};

describe("ProviderForm", () => {
  it("starts on the server's key: the notice, no address field, no key saved, and accessible", async () => {
    const { container } = render(
      <ProviderForm screen={screenOf(null)} notice={PROVIDER_NOTICE} />,
    );
    expect(screen.getByText(PROVIDER_NOTICE)).toBeTruthy();
    expect(screen.getByText(/uses the server's own Claude key/)).toBeTruthy();
    expect(screen.queryByLabelText("Service address")).toBeNull();
    expect(screen.getByText(/No key is saved/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /server's own Claude key again/ }),
    ).toBeNull();
    await expectNoA11yViolations(container);
  });

  it("shows another service's address and model, and a key only as 'ending in'", async () => {
    const { container } = render(
      <ProviderForm screen={screenOf(openai)} notice={PROVIDER_NOTICE} />,
    );
    expect(
      (screen.getByLabelText("Service address") as HTMLInputElement).value,
    ).toBe("https://api.example.com/v1");
    expect((screen.getByLabelText("Model") as HTMLInputElement).value).toBe(
      "small-model",
    );
    const key = screen.getByLabelText("Key") as HTMLInputElement;
    expect(key.type).toBe("password");
    expect(key.value).toBe("");
    expect(container.textContent).toContain("ending in WXYZ");
    expect(
      screen.getByRole("checkbox", { name: "Remove the saved key" }),
    ).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("says nothing about the end of a short key", () => {
    const { container } = render(
      <ProviderForm
        screen={screenOf({ ...openai, keyHint: null })}
        notice={PROVIDER_NOTICE}
      />,
    );
    expect(container.textContent).toContain("A key is saved.");
    expect(container.textContent).not.toContain("ending in");
  });

  it("shows the address field when another service is chosen, and says whether a local one is allowed", () => {
    const { rerender } = render(
      <ProviderForm screen={screenOf(null)} notice={PROVIDER_NOTICE} />,
    );
    fireEvent.change(screen.getByLabelText("Service"), {
      target: { value: "openai_compatible" },
    });
    expect(
      screen.getByText(/A service on this machine is not allowed/),
    ).toBeTruthy();
    rerender(
      <ProviderForm screen={screenOf(null, true)} notice={PROVIDER_NOTICE} />,
    );
    expect(
      screen.getByText(/A service on this machine is allowed on this server/),
    ).toBeTruthy();
  });

  it("sends what was typed, including a new key, and never shows it back", async () => {
    const action = vi.fn(async (_p: AdminFormState, _d: FormData) =>
      saved("The AI service is saved."),
    );
    const { container } = render(
      <ProviderForm
        screen={screenOf(openai)}
        notice={PROVIDER_NOTICE}
        saveAction={action}
      />,
    );
    fireEvent.change(screen.getByLabelText("Key"), {
      target: { value: "sk-new-secret-123456" },
    });
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Remove the saved key" }),
    );
    await submit("Save the AI Service");
    const data = action.mock.calls[0][1];
    expect(data.get("kind")).toBe("openai_compatible");
    expect(data.get("baseUrl")).toBe("https://api.example.com/v1");
    expect(data.get("model")).toBe("small-model");
    expect(data.get("apiKey")).toBe("sk-new-secret-123456");
    expect(data.get("removeKey")).toBe("on");
    expect(screen.getByRole("status").textContent).toBe(
      "The AI service is saved.",
    );
    expect(container.innerHTML).not.toContain("sk-new-secret");
  });

  it("lists each problem in words, and key_required reads as 'enter the key again'", async () => {
    const { container } = render(
      <ProviderForm
        screen={screenOf(openai)}
        notice={PROVIDER_NOTICE}
        saveAction={async () =>
          failed("Enter the key again.", [
            "The service or its address changed. Enter the key again: a saved key is never sent to a new address.",
          ])
        }
      />,
    );
    await submit("Save the AI Service");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain("Enter the key again.");
    expect(alert.querySelectorAll("li")).toHaveLength(1);
    await expectNoA11yViolations(container);
  });

  it("keeps the address and the model after a refused save, and clears the key", async () => {
    render(
      <ProviderForm
        screen={screenOf(null)}
        notice={PROVIDER_NOTICE}
        saveAction={async () =>
          failed("Check the settings below.", ["Enter a model name."])
        }
      />,
    );
    fireEvent.change(screen.getByLabelText("Service"), {
      target: { value: "openai_compatible" },
    });
    fireEvent.change(screen.getByLabelText("Service address"), {
      target: { value: "https://typed.example.com/v1" },
    });
    fireEvent.change(screen.getByLabelText("Model"), {
      target: { value: "typed-model" },
    });
    fireEvent.change(screen.getByLabelText("Key"), {
      target: { value: "sk-typed-secret-123456" },
    });
    await submit("Save the AI Service");
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(
      (screen.getByLabelText("Service address") as HTMLInputElement).value,
    ).toBe("https://typed.example.com/v1");
    expect((screen.getByLabelText("Model") as HTMLInputElement).value).toBe(
      "typed-model",
    );
    expect((screen.getByLabelText("Key") as HTMLInputElement).value).toBe("");
  });

  it("can go back to the server's key, and says so", async () => {
    const clear = vi.fn(async () =>
      saved("The server's own Claude key is used again."),
    );
    render(
      <ProviderForm
        screen={screenOf(openai)}
        notice={PROVIDER_NOTICE}
        clearAction={clear}
      />,
    );
    await submit("Use the Server's Own Claude Key Again");
    expect(clear).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toBe(
      "The server's own Claude key is used again.",
    );
  });
});
