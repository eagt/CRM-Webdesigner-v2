import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PROVIDER_NOTICE } from "@/ai";
import type { AdminFormState } from "@/crm/admin/form-state";
import { AccessForm } from "@/crm/admin/AccessForm";
import type {
  CompanyAccessView,
  Person,
  ProviderScreen,
} from "@/crm/admin/admin";
import { CopyLink } from "@/crm/admin/CopyLink";
import { PeopleTable } from "@/crm/admin/PeopleTable";
import { PersonDetails } from "@/crm/admin/PersonDetails";
import { ProviderForm } from "@/crm/admin/ProviderForm";
import { RoleForm } from "@/crm/admin/RoleForm";
import { adminStrings as t } from "@/crm/admin/strings";
import { PageFrame } from "@/crm/PageFrame";
import { expectNoA11yViolations } from "../helpers/axe";

// P5.6: the admin forms: what they show, what they hand the server, how a
// refusal reads, and that the AI key is never on the screen. The rules they
// lean on are in `tests/integration/admin.test.ts`.
// UI4.3: they are drawn with the shadcn components (Field, Select, Checkbox,
// Input, Button, Alert, Table), their words come from `strings.ts`, and
// everything above is unchanged.

const SITE = "11111111-1111-4111-8111-111111111111";
const COMPANY = "22222222-2222-4222-8222-222222222222";
const USER = "33333333-3333-4333-8333-333333333333";

type AdminAction = (
  previous: AdminFormState,
  data: FormData,
) => Promise<AdminFormState>;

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

const slot = (element: Element | null | undefined) =>
  element instanceof HTMLElement ? element.dataset.slot : undefined;

/** The form's data as the server action would receive it. */
const formData = (container: HTMLElement) =>
  new FormData(container.querySelector("form")!);

/** The second argument of an action mock's first call: the submitted form. */
const sent = (mock: { mock: { calls: unknown[][] } }) =>
  mock.mock.calls[0][1] as FormData;

async function submit(name: string | RegExp) {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
}

/** Open a shadcn Select by its label and choose an option by its text. */
async function choose(label: string, option: string) {
  await act(async () => {
    fireEvent.click(screen.getByRole("combobox", { name: label }));
  });
  // The listbox is in a popup jsdom treats as hidden; find it anyway.
  const item = screen
    .getAllByRole("option", { hidden: true })
    .find((node) => node.textContent === option);
  expect(item, `option "${option}"`).toBeTruthy();
  await act(async () => {
    fireEvent.click(item!);
  });
}

/** A shadcn Checkbox is a button with `role="checkbox"` and `aria-checked`. */
const isChecked = (name: string | RegExp) =>
  screen.getByRole("checkbox", { name }).getAttribute("aria-checked") ===
  "true";

/** No class from the old CSS modules (`auth.module.css`, `admin.module.css`). */
const OLD_CLASSES =
  /(^|\s)(_?(form|field|label|hint|control|error|success|primaryButton|secondaryButton|check|group|subgroup|notice|issues|table|actions|inviteLink)_[\w-]+)/;
const noOldClasses = (container: HTMLElement) => {
  const old = [...container.querySelectorAll("[class]")]
    .map((node) => node.getAttribute("class") ?? "")
    .filter((value) => OLD_CLASSES.test(value));
  expect(old).toEqual([]);
};

describe("the admin words", () => {
  it("keep the labels the screens always had, in Title Case", () => {
    expect(t.role.submit).toBe("Save Role");
    expect(t.provider.save).toBe("Save the AI Service");
    expect(t.provider.useServerKey).toBe(
      "Use the Server's Own Claude Key Again",
    );
    expect(t.testEmail.submit).toBe("Send Test Email");
    expect(t.access.save("Studio launch")).toBe("Save Access to Studio launch");
    expect(t.copyLink.copy).toBe("Copy the Link");
    expect(t.people.manage).toBe("Manage");
    expect(t.roles).toEqual({
      team: "Team member",
      client: "Client",
      admin: "Administrator",
    });
  });
});

describe("PageFrame", () => {
  it("draws the page's main with the skip target id and the page's content", () => {
    render(
      <PageFrame>
        <h1>People</h1>
      </PageFrame>,
    );
    const main = screen.getByRole("main");
    expect(main.id).toBe("main");
    expect(main.className).toContain("mx-auto");
    expect(main.className).not.toMatch(/page_|wide_/);
  });

  it("is wider for the people screens", () => {
    const { rerender } = render(<PageFrame>x</PageFrame>);
    const narrow = screen.getByRole("main").className;
    rerender(<PageFrame width="wide">x</PageFrame>);
    expect(screen.getByRole("main").className).not.toBe(narrow);
  });
});

describe("RoleForm", () => {
  it("is accessible, shows the role on a Select, and sends the person and the role", async () => {
    const action = vi.fn<AdminAction>(async () => saved("The role is saved."));
    const { container } = render(
      <RoleForm userId={USER} role="team" action={action} />,
    );
    const role = screen.getByRole("combobox", { name: t.role.label });
    expect(slot(role)).toBe("select-trigger");
    expect(role.textContent).toBe(t.roles.team);
    expect(formData(container).get("role")).toBe("team");
    await expectNoA11yViolations(container);

    await choose(t.role.label, t.roles.client);
    await submit(t.role.submit);
    const data = sent(action);
    expect(data.get("userId")).toBe(USER);
    expect(data.get("role")).toBe("client");
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("The role is saved.");
    expect(slot(status)).toBe("alert");
    await expectNoA11yViolations(container);
  });

  it("offers the three roles", async () => {
    render(<RoleForm userId={USER} role="team" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("combobox", { name: t.role.label }));
    });
    expect(
      screen
        .getAllByRole("option", { hidden: true })
        .map((option) => option.textContent),
    ).toEqual([t.roles.team, t.roles.client, t.roles.admin]);
  });

  it("starts on the stored role, whichever it is", () => {
    const { container } = render(
      <RoleForm userId={USER} role="admin" action={async () => saved("x")} />,
    );
    expect(screen.getByRole("combobox").textContent).toBe(t.roles.admin);
    expect(formData(container).get("role")).toBe("admin");
  });

  it("says a refusal in a destructive alert, with the Button and no old classes", async () => {
    const { container } = render(
      <RoleForm
        userId={USER}
        role="admin"
        action={async () => failed("The organisation needs an administrator.")}
      />,
    );
    const button = screen.getByRole("button", { name: t.role.submit });
    expect(slot(button)).toBe("button");
    await submit(t.role.submit);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("The organisation needs an administrator.");
    expect(slot(alert)).toBe("alert");
    expect(alert.className).toContain("text-destructive");
    noOldClasses(container);
    await expectNoA11yViolations(container);
  });
});

const company = (over: Partial<CompanyAccessView> = {}): CompanyAccessView => ({
  companyId: COMPANY,
  companyName: "Studio launch",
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
      <AccessForm userId={USER} role="team" company={company()} />,
    );
    expect(isChecked("Works on this company")).toBe(true);
    expect(isChecked("Publish and unpublish")).toBe(true);
    expect(isChecked("Delete")).toBe(false);
    expect(isChecked("Services: faq")).toBe(true);
    expect(isChecked("Home: hero")).toBe(false);
    expect(screen.getByText(/With none ticked they may change every section/));
    noOldClasses(container);
    await expectNoA11yViolations(container);
  });

  it("draws the checkboxes and groups with the shadcn components", () => {
    const { container } = render(
      <AccessForm userId={USER} role="team" company={company()} />,
    );
    const box = screen.getByRole("checkbox", { name: "Delete" });
    expect(slot(box)).toBe("checkbox");
    // One group per fieldset, named by its legend.
    expect(screen.getByRole("group", { name: "Studio launch" }).tagName).toBe(
      "FIELDSET",
    );
    expect(
      screen.getByRole("group", { name: "Rights on this company" }).tagName,
    ).toBe("FIELDSET");
    expect(
      screen.getByRole("group", { name: "Sections of Studio North" }).tagName,
    ).toBe("FIELDSET");
    expect(container.querySelectorAll("[data-slot=field-legend]")).toHaveLength(
      3,
    );
  });

  it("ties each right's hint to its checkbox", () => {
    render(<AccessForm userId={USER} role="team" company={company()} />);
    const box = screen.getByRole("checkbox", { name: "Delete" });
    const hint = document.getElementById(
      box.getAttribute("aria-describedby") ?? "",
    );
    expect(hint?.textContent).toBe("Remove sections, pages, media and links.");
    expect(slot(hint)).toBe("field-description");
  });

  it("sends exactly what is ticked: assignment, rights, and sections under the site's name", async () => {
    const action = vi.fn<AdminAction>(async () =>
      saved("The access is saved."),
    );
    render(
      <AccessForm
        userId={USER}
        role="team"
        company={company({ assigned: false, capabilities: [] })}
        action={action}
      />,
    );
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Works on this company" }),
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Delete" }));
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Change the design" }),
    );
    fireEvent.click(screen.getByRole("checkbox", { name: "Home: hero" }));
    await submit("Save Access to Studio launch");
    const data = sent(action);
    expect(data.get("userId")).toBe(USER);
    expect(data.get("companyId")).toBe(COMPANY);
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
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("The access is saved.");
    expect(slot(status)).toBe("alert");
  });

  it("sends nothing for what is not ticked", async () => {
    const action = vi.fn<AdminAction>(async () => saved("x"));
    render(
      <AccessForm
        userId={USER}
        role="team"
        company={company({
          assigned: false,
          capabilities: [],
          sites: [{ ...company().sites[0], limit: null }],
        })}
        action={action}
      />,
    );
    await submit(/^Save Access/);
    const data = sent(action);
    expect(data.has("assigned")).toBe(false);
    expect(data.getAll("capability")).toEqual([]);
    expect(data.getAll(`limit:${SITE}`)).toEqual([]);
  });

  it("offers a client only the choice to be on the company, and the link to their questionnaire", async () => {
    const { container } = render(
      <AccessForm userId={USER} role="client" company={company()} />,
    );
    expect(
      screen.getByRole("checkbox", { name: "Can see this company" }),
    ).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: "Delete" })).toBeNull();
    expect(screen.queryByRole("checkbox", { name: "Home: hero" })).toBeNull();
    expect(screen.getByText(/cannot change the site/)).toBeTruthy();
    const link = screen.getByLabelText(
      "Link to this company's questionnaire",
    ) as HTMLInputElement;
    expect(link.readOnly).toBe(true);
    expect(link.value).toContain(`/companies/${COMPANY}/questionnaire`);
    expect(slot(link)).toBe("input");
    noOldClasses(container);
    await expectNoA11yViolations(container);
  });

  it("gives no questionnaire link to a client who is not on the company", () => {
    render(
      <AccessForm
        userId={USER}
        role="client"
        company={company({ assigned: false })}
      />,
    );
    expect(
      screen.queryByLabelText("Link to this company's questionnaire"),
    ).toBeNull();
  });

  it("says a refusal in an alert and keeps the form", async () => {
    render(
      <AccessForm
        userId={USER}
        role="team"
        company={company()}
        action={async () => failed("That could not be saved. Try again.")}
      />,
    );
    await submit(/^Save Access/);
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toBe("That could not be saved. Try again.");
    expect(slot(alert)).toBe("alert");
    expect(
      screen.getByRole("checkbox", { name: "Works on this company" }),
    ).toBeTruthy();
  });

  it("names the button for the company and says it is saving", async () => {
    let finish: (state: AdminFormState) => void = () => {};
    const action = vi.fn(
      () => new Promise<AdminFormState>((resolve) => (finish = resolve)),
    );
    render(
      <AccessForm
        userId={USER}
        role="team"
        company={company()}
        action={action}
      />,
    );
    await submit("Save Access to Studio launch");
    const busy = screen.getByRole("button", { name: t.saving });
    expect(busy.hasAttribute("disabled")).toBe(true);
    await act(async () => finish(saved("The access is saved.")));
  });
});

describe("CopyLink", () => {
  const original = Object.getOwnPropertyDescriptor(navigator, "clipboard");
  afterEach(() => {
    if (original) Object.defineProperty(navigator, "clipboard", original);
  });

  it("shows the link in a read-only Input and copies it", async () => {
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const { container } = render(
      <CopyLink label="Link to it" path="/companies/x/questionnaire" />,
    );
    const input = screen.getByLabelText("Link to it") as HTMLInputElement;
    expect(slot(input)).toBe("input");
    expect(input.readOnly).toBe(true);
    expect(input.value).toBe(
      `${window.location.origin}/companies/x/questionnaire`,
    );
    const button = screen.getByRole("button", { name: t.copyLink.copy });
    expect(slot(button)).toBe("button");
    await act(async () => {
      fireEvent.click(button);
    });
    expect(writeText).toHaveBeenCalledWith(input.value);
    expect(
      screen.getByRole("button", { name: t.copyLink.copied }),
    ).toBeTruthy();
    noOldClasses(container);
    await expectNoA11yViolations(container);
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
    const notice = screen.getByText(PROVIDER_NOTICE);
    expect(slot(notice)).toBe("alert");
    // A notice, not an alert: it must not be announced as a problem.
    expect(notice.getAttribute("role")).toBe("note");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(/uses the server's own Claude key/)).toBeTruthy();
    expect(screen.queryByLabelText("Service address")).toBeNull();
    expect(screen.getByText(/No key is saved/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /server's own Claude key again/ }),
    ).toBeNull();
    noOldClasses(container);
    await expectNoA11yViolations(container);
  });

  it("offers the two kinds of service on a Select", async () => {
    render(<ProviderForm screen={screenOf(null)} notice={PROVIDER_NOTICE} />);
    const kind = screen.getByRole("combobox", { name: "Service" });
    expect(slot(kind)).toBe("select-trigger");
    expect(kind.textContent).toBe("Claude (Anthropic)");
    await act(async () => {
      fireEvent.click(kind);
    });
    expect(
      screen
        .getAllByRole("option", { hidden: true })
        .map((option) => option.textContent),
    ).toEqual([
      "Claude (Anthropic)",
      "Another service that speaks the OpenAI format",
    ]);
  });

  it("shows another service's address and model, and a key only as 'ending in'", async () => {
    const { container } = render(
      <ProviderForm screen={screenOf(openai)} notice={PROVIDER_NOTICE} />,
    );
    const address = screen.getByLabelText(
      "Service address",
    ) as HTMLInputElement;
    expect(address.value).toBe("https://api.example.com/v1");
    expect(slot(address)).toBe("input");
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
    // The hint is tied to the key field.
    const hint = document.getElementById(
      key.getAttribute("aria-describedby") ?? "",
    );
    expect(hint?.textContent).toContain("ending in WXYZ");
    expect(slot(hint)).toBe("field-description");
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

  it("shows the address field when another service is chosen, and says whether a local one is allowed", async () => {
    const { rerender } = render(
      <ProviderForm screen={screenOf(null)} notice={PROVIDER_NOTICE} />,
    );
    await choose("Service", "Another service that speaks the OpenAI format");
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

  it("marks the model optional for Claude only", async () => {
    render(<ProviderForm screen={screenOf(null)} notice={PROVIDER_NOTICE} />);
    expect(screen.getByLabelText("Model (optional)")).toBeTruthy();
    await choose("Service", "Another service that speaks the OpenAI format");
    expect(screen.getByLabelText("Model")).toBeTruthy();
    expect(screen.queryByLabelText("Model (optional)")).toBeNull();
  });

  it("sends what was typed, including a new key, and never shows it back", async () => {
    const action = vi.fn<AdminAction>(async () =>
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
    const data = sent(action);
    expect(data.get("kind")).toBe("openai_compatible");
    expect(data.get("baseUrl")).toBe("https://api.example.com/v1");
    expect(data.get("model")).toBe("small-model");
    expect(data.get("apiKey")).toBe("sk-new-secret-123456");
    expect(data.get("removeKey")).toBe("on");
    const status = screen.getByRole("status");
    expect(status.textContent).toBe("The AI service is saved.");
    expect(slot(status)).toBe("alert");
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
    expect(slot(alert)).toBe("alert");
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
    await choose("Service", "Another service that speaks the OpenAI format");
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
    const button = screen.getByRole("button", {
      name: "Use the Server's Own Claude Key Again",
    });
    expect(slot(button)).toBe("button");
    await submit("Use the Server's Own Claude Key Again");
    expect(clear).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("status").textContent).toBe(
      "The server's own Claude key is used again.",
    );
  });

  it("says when going back to the server's key failed", async () => {
    render(
      <ProviderForm
        screen={screenOf(openai)}
        notice={PROVIDER_NOTICE}
        clearAction={async () => failed("That could not be saved. Try again.")}
      />,
    );
    await submit("Use the Server's Own Claude Key Again");
    expect(screen.getByRole("alert").textContent).toBe(
      "That could not be saved. Try again.",
    );
  });
});

const PEOPLE: Person[] = [
  { userId: USER, email: "boss@example.com", role: "admin" },
  { userId: SITE, email: "team@example.com", role: "team" },
  { userId: COMPANY, email: null, role: "client" },
];

describe("PeopleTable", () => {
  it("lists everyone with their role and a link to manage them, and is accessible", async () => {
    const { container } = render(<PeopleTable people={PEOPLE} />);
    const table = screen.getByRole("table");
    expect(slot(table)).toBe("table");
    expect(
      screen.getAllByRole("columnheader").map((cell) => cell.textContent),
    ).toEqual([t.people.email, t.people.role, t.people.access]);
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows).toHaveLength(3);
    expect(rows[0].textContent).toContain("boss@example.com");
    expect(rows[0].textContent).toContain(t.roles.admin);
    expect(rows[1].textContent).toContain(t.roles.team);
    expect(rows[2].textContent).toContain(t.roles.client);
    expect(rows[2].textContent).toContain(t.people.noEmail);
    // The first cell of a row is its header.
    expect(
      screen.getByRole("rowheader", { name: "boss@example.com" }),
    ).toBeTruthy();
    noOldClasses(container);
    await expectNoA11yViolations(container);
  });

  it("links each person with a Button that is a real link named for them", () => {
    render(<PeopleTable people={PEOPLE} />);
    const link = screen.getByRole("link", { name: "Manage team@example.com" });
    expect(link.getAttribute("href")).toBe(`/admin/people/${SITE}`);
    expect(slot(link)).toBe("button");
    expect(link.textContent).toBe(t.people.manage);
    expect(
      screen
        .getByRole("link", { name: `Manage ${t.people.noEmail}` })
        .getAttribute("href"),
    ).toBe(`/admin/people/${COMPANY}`);
  });

  it("names the table by its caption", () => {
    render(<PeopleTable people={PEOPLE} />);
    expect(screen.getByRole("table", { name: t.people.caption })).toBeTruthy();
  });
});

describe("PersonDetails", () => {
  const team: Person = {
    userId: USER,
    email: "team@example.com",
    role: "team",
  };

  it("shows the person, a way back, the role and each company's access, and is accessible", async () => {
    const { container } = render(
      <PersonDetails
        person={team}
        companies={[
          company(),
          company({ companyId: SITE, companyName: "Other" }),
        ]}
      />,
    );
    expect(
      screen.getByRole("heading", { level: 1, name: "team@example.com" }),
    ).toBeTruthy();
    const back = screen.getByRole("link", { name: t.person.back });
    expect(back.getAttribute("href")).toBe("/admin");
    expect(slot(back)).toBe("button");
    expect(
      screen
        .getAllByRole("heading", { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual([t.person.roleHeading, t.person.companiesHeading]);
    expect(screen.getByRole("combobox", { name: t.role.label })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Studio launch" })).toBeTruthy();
    expect(screen.getByRole("group", { name: "Other" })).toBeTruthy();
    expect(container.querySelectorAll("form")).toHaveLength(3);
    noOldClasses(container);
    await expectNoA11yViolations(container);
  });

  it("gives an administrator nothing to set", () => {
    render(
      <PersonDetails
        person={{ ...team, role: "admin" }}
        companies={[company()]}
      />,
    );
    expect(screen.getByText(t.person.adminHasEverything)).toBeTruthy();
    expect(screen.queryByRole("group", { name: "Studio launch" })).toBeNull();
  });

  it("says when the organisation has no companies", () => {
    render(<PersonDetails person={team} companies={[]} />);
    expect(screen.getByText(t.person.noCompanies)).toBeTruthy();
  });

  it("calls a person with no email by a plain name", () => {
    render(<PersonDetails person={{ ...team, email: null }} companies={[]} />);
    expect(
      screen.getByRole("heading", { level: 1, name: t.person.noEmail }),
    ).toBeTruthy();
  });
});
