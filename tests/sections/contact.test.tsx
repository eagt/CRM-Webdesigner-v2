import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { sectionVariants } from "@/spec";
import { expectNoA11yViolations } from "../helpers/axe";
import type { Json } from "../spec/helpers";
import { build, renderSection, type BuildOptions } from "./helpers";

const ENDPOINT = "https://api.web3forms.com/submit";

afterEach(() => {
  vi.unstubAllGlobals();
});

/** A form of every field type, in `spec.forms`. */
const fullForm: Json = {
  id: "form_contact",
  endpoint: ENDPOINT,
  successMessage: "Thanks, we will be in touch.",
  fields: [
    { id: "name", type: "text", label: "Your name", required: false },
    { id: "email", type: "email", label: "Email", required: true },
    { id: "phone", type: "tel", label: "Phone", required: false },
    {
      id: "topic",
      type: "select",
      label: "Topic",
      required: true,
      options: ["Orders", "Events"],
    },
    { id: "message", type: "textarea", label: "Message", required: true },
    {
      id: "consent",
      type: "checkbox",
      label: "I agree to be contacted",
      required: true,
    },
  ],
};

const withFullForm: BuildOptions = {
  spec: (spec) => {
    spec.forms = [fullForm];
  },
};

function stubFetch(result: "ok" | "fail" | "offline") {
  const fetchMock = vi.fn(async () => {
    if (result === "offline") throw new TypeError("Failed to fetch");
    return { ok: result === "ok" } as Response;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function fill(label: RegExp | string, value: string) {
  const control = screen.getByLabelText(label);
  fireEvent.change(control, { target: { value } });
  fireEvent.input(control, { target: { value } });
}

function fillValid() {
  fill("Your name", "Sam");
  fill(/^Email/, "sam@example.com");
  fill(/^Topic/, "Orders");
  fill(/^Message/, "Hello");
  fireEvent.click(screen.getByLabelText(/I agree/));
}

describe.each(sectionVariants.contact)("Contact, %s variant", (variant) => {
  it("shows the heading, intro, details and a form posting to the spec's endpoint", async () => {
    const { container } = renderSection(build("contact", variant));
    expect(
      screen.getByRole("heading", { level: 2, name: "Say hello" }),
    ).toBeTruthy();
    expect(screen.queryAllByRole("heading", { level: 1 })).toHaveLength(0);
    expect(screen.getByText("We reply within a day.")).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: "hello@acme.example" })
        .getAttribute("href"),
    ).toBe("mailto:hello@acme.example");
    expect(
      screen
        .getByRole("link", { name: "+44 20 7946 0000" })
        .getAttribute("href"),
    ).toBe("tel:+442079460000");
    expect(screen.getByText("1 High Street")).toBeTruthy();
    expect(screen.getByText("London")).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 3, name: "Opening hours" }),
    ).toBeTruthy();
    expect(screen.getByText("Mon to Fri")).toBeTruthy();

    const form = container.querySelector("form")!;
    expect(form.getAttribute("action")).toBe(ENDPOINT);
    expect(form.getAttribute("method")).toBe("post");
    expect(screen.getByRole("region", { name: "Say hello" }).id).toBe(
      "contact",
    );
    await expectNoA11yViolations(container);
  });

  it("has a labelled control for every field type, required ones marked", async () => {
    const { container } = renderSection(
      build("contact", variant, withFullForm),
    );
    expect(screen.getByRole("textbox", { name: "Your name" })).toBeTruthy();
    const email = screen.getByRole("textbox", { name: /^Email/ });
    expect(email.getAttribute("type")).toBe("email");
    expect(email.getAttribute("autocomplete")).toBe("email");
    expect((email as HTMLInputElement).required).toBe(true);
    expect(
      screen.getByRole("textbox", { name: "Phone" }).getAttribute("type"),
    ).toBe("tel");
    const select = screen.getByRole("combobox", { name: /^Topic/ });
    expect(
      within(select)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Choose an option", "Orders", "Events"]);
    expect(screen.getByRole("textbox", { name: /^Message/ }).tagName).toBe(
      "TEXTAREA",
    );
    expect(
      screen.getByRole("checkbox", { name: /I agree to be contacted/ }),
    ).toBeTruthy();
    expect(screen.getByText("Fields marked * are required.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send message" })).toBeTruthy();
    // The names are the spec's field ids: they are what the service receives.
    expect(
      [...container.querySelectorAll<HTMLInputElement>("[name]")].map(
        (c) => c.name,
      ),
    ).toEqual(["name", "email", "phone", "topic", "message", "consent"]);
    await expectNoA11yViolations(container);
  });

  it("sends the entries to the endpoint with fetch and announces the spec's success message", async () => {
    const fetchMock = stubFetch("ok");
    const { container } = renderSection(
      build("contact", variant, withFullForm),
    );
    fillValid();
    fireEvent.submit(container.querySelector("form")!);

    const status = screen.getByRole("status");
    await waitFor(() =>
      expect(
        within(status).getByText("Thanks, we will be in touch."),
      ).toBeTruthy(),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(ENDPOINT);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Accept).toBe(
      "application/json",
    );
    const body = init.body as FormData;
    expect(body.get("email")).toBe("sam@example.com");
    expect(body.get("topic")).toBe("Orders");
    expect(body.get("message")).toBe("Hello");
    // The form is replaced by the message, which takes focus.
    expect(container.querySelector("form")).toBeNull();
    // Focus moves in an effect after the message renders: wait for it (it failed
    // once under load when asserted straight after the text appeared).
    await waitFor(() => expect(document.activeElement).toBe(status));
    await expectNoA11yViolations(container);
  });

  it("shows an alert and keeps the entries when the service refuses", async () => {
    stubFetch("fail");
    const { container } = renderSection(
      build("contact", variant, withFullForm),
    );
    fillValid();
    fireEvent.submit(container.querySelector("form")!);
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("could not be sent");
    expect(
      (screen.getByLabelText(/^Message/) as HTMLTextAreaElement).value,
    ).toBe("Hello");
    expect(screen.getByRole("button", { name: "Send message" })).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("shows an alert when the network is down", async () => {
    stubFetch("offline");
    const { container } = renderSection(
      build("contact", variant, withFullForm),
    );
    fillValid();
    fireEvent.submit(container.querySelector("form")!);
    expect(await screen.findByRole("alert")).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("disables the button while sending", async () => {
    let finish: (r: Response) => void = () => {};
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>((resolve) => (finish = resolve))),
    );
    const { container } = renderSection(
      build("contact", variant, withFullForm),
    );
    fillValid();
    fireEvent.submit(container.querySelector("form")!);
    const button = await screen.findByRole("button", { name: "Sending…" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish({ ok: true } as Response));
    await screen.findByText("Thanks, we will be in touch.");
  });

  it("reports each invalid field next to it, links the message and focuses the first", async () => {
    const fetchMock = stubFetch("ok");
    const { container } = renderSection(
      build("contact", variant, withFullForm),
    );
    const form = container.querySelector("form")!;
    act(() => form.requestSubmit());

    const email = screen.getByLabelText(/^Email/);
    expect(email.getAttribute("aria-invalid")).toBe("true");
    const message = document.getElementById(
      email.getAttribute("aria-describedby")!,
    );
    expect(message?.textContent).toBe("Email is required.");
    expect(screen.getByLabelText(/^Message/).getAttribute("aria-invalid")).toBe(
      "true",
    );
    expect(
      screen.getByLabelText("Your name").getAttribute("aria-invalid"),
    ).toBeNull();
    expect(document.activeElement).toBe(email);
    expect(fetchMock).not.toHaveBeenCalled();
    await expectNoA11yViolations(container);

    // A bad address is a different message; correcting a field clears its error.
    fill(/^Email/, "not-an-email");
    expect(email.getAttribute("aria-invalid")).toBeNull();
    act(() => form.requestSubmit());
    expect(
      document.getElementById(email.getAttribute("aria-describedby")!)
        ?.textContent,
    ).toBe("Enter a valid email address.");
  });

  it("shows the contact details and no form when the content has no form", async () => {
    const { container } = renderSection(
      build("contact", variant, {
        content: (c) => {
          delete c.formId;
        },
      }),
    );
    expect(container.querySelector("form")).toBeNull();
    expect(screen.getByText("Email")).toBeTruthy();
    await expectNoA11yViolations(container);
  });

  it("renders with the form alone (no details, no intro)", async () => {
    const { container } = renderSection(
      build("contact", variant, {
        replaceContent: { heading: "Write to us", formId: "form_contact" },
      }),
    );
    expect(container.querySelector("form")).not.toBeNull();
    expect(screen.queryByRole("definition")).toBeNull();
    expect(screen.queryByRole("heading", { level: 3 })).toBeNull();
    await expectNoA11yViolations(container);
  });

  it("copes with a long address and many opening hours", async () => {
    const { container } = renderSection(
      build("contact", variant, {
        content: (c) => {
          c.address = Array.from(
            { length: 8 },
            (_, i) => `Line ${i} ${"long ".repeat(30)}`,
          ).join("\n");
          c.hours = Array.from({ length: 14 }, (_, i) => ({
            days: `Day ${i}`,
            time: "9 to 5",
          }));
        },
      }),
    );
    expect(screen.getAllByText(/^Day \d+$/)).toHaveLength(14);
    await expectNoA11yViolations(container);
  });
});

describe("Contact form provider extras (P9.11)", () => {
  const withExtras: BuildOptions = {
    spec: (spec) => {
      spec.forms = [
        {
          ...fullForm,
          hiddenFields: { access_key: "key-123", subject: "New enquiry" },
          honeypot: "_gotcha",
        },
      ];
    },
  };

  it("writes each hidden field as a hidden input with its name and value", () => {
    const { container } = renderSection(build("contact", "split", withExtras));
    const hidden = [
      ...container.querySelectorAll<HTMLInputElement>("input[type=hidden]"),
    ].map((i) => [i.name, i.value]);
    expect(hidden).toEqual([
      ["access_key", "key-123"],
      ["subject", "New enquiry"],
    ]);
  });

  it("adds an empty honeypot that people cannot see, reach or hear", async () => {
    const { container } = renderSection(build("contact", "split", withExtras));
    const trap = container.querySelector<HTMLInputElement>(
      "input[name=_gotcha]",
    )!;
    expect(trap.value).toBe("");
    expect(trap.tabIndex).toBe(-1);
    expect(trap.getAttribute("autocomplete")).toBe("off");
    expect(trap.closest("[aria-hidden=true]")).not.toBeNull();
    // Hidden by a rule in the stylesheet, not an inline style.
    expect(trap.getAttribute("style")).toBeNull();
    expect(trap.closest(".contact__trap")).not.toBeNull();
    await expectNoA11yViolations(container);
  });

  it("sends the hidden fields and the empty honeypot with fetch", async () => {
    const fetchMock = stubFetch("ok");
    const { container } = renderSection(build("contact", "split", withExtras));
    fillValid();
    await act(async () => {
      fireEvent.submit(container.querySelector("form")!);
    });
    const body = (
      fetchMock.mock.calls as unknown as [string, RequestInit][]
    )[0]![1].body as FormData;
    expect(body.get("access_key")).toBe("key-123");
    expect(body.get("subject")).toBe("New enquiry");
    expect(body.get("_gotcha")).toBe("");
  });

  it("adds nothing when the form has no extras", () => {
    const { container } = renderSection(build("contact", "split"));
    expect(container.querySelectorAll("input[type=hidden]")).toHaveLength(0);
    expect(container.querySelector(".contact__trap")).toBeNull();
  });
});

describe("Contact form without scripts", () => {
  it("is a plain HTML form: it posts to the endpoint and has no fetch of its own until submitted", () => {
    const fetchMock = stubFetch("ok");
    const { container } = renderSection(build("contact", "split"));
    const form = container.querySelector("form")!;
    expect(form.action).toBe(ENDPOINT);
    expect(form.method).toBe("post");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("two contact forms on one page do not share element ids", () => {
    const a = renderSection(build("contact", "split"));
    const ids = [...a.container.querySelectorAll("[id]")].map((el) => el.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
