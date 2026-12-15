import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { EditorShell } from "@/editor/EditorShell";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { at, editedSpec, fixtureSpec } from "../renderer/helpers";

// P4.3: the copy form of the selected section, as a person uses it. The form
// is made from the section type's Zod schema; each valid change reaches the
// draft and the preview at once, an invalid one stays in the form with its
// problem and the preview keeps the last correct version.

const sectionCss = readSectionCss();
const studio = fixtureSpec("valid-studio");

const shell = (spec = studio) =>
  render(<EditorShell spec={spec} sectionCss={sectionCss} />);

const sections = () => screen.getByRole("region", { name: /^Sections on/ });
const rows = () => within(sections()).getAllByRole("listitem");
const select = (row: number) => rows()[row].querySelector("button")!;
const panel = (name: RegExp | string) =>
  screen.getByRole("region", { name: name });
const status = () => screen.getByRole("status").textContent ?? "";
const srcdoc = () =>
  (screen.getByTitle(/^Preview of the/) as HTMLIFrameElement).getAttribute(
    "srcdoc",
  ) ?? "";
/** The words the preview shows (the page's own text, not its head: the description repeats some of it). */
const shown = () =>
  new DOMParser().parseFromString(srcdoc(), "text/html").body.textContent ?? "";
const type = (el: HTMLElement, text: string) =>
  fireEvent.change(el, { target: { value: text } });
const field = (name: RegExp | string) =>
  screen.getByRole("textbox", { name }) as HTMLInputElement;

const HERO = /^Edit Top banner/;

describe("the panel", () => {
  it("asks for a selection when there is none, and passes axe", async () => {
    const { container } = shell();
    expect(panel("Edit text")).toBeTruthy();
    expect(screen.getByText("Select a section to edit its text.")).toBeTruthy();
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("shows the form of the selected section, named by it, with required fields marked in words", async () => {
    const { container } = shell();
    fireEvent.click(select(0));
    const form = panel(HERO);
    expect(
      within(form).getByRole("textbox", { name: "Heading (required)" }),
    ).toHaveProperty("value", "Design that gets remembered");
    expect(
      within(form).getByRole("textbox", { name: "Subheading" }),
    ).toHaveProperty(
      "value",
      "Identity, web and packaging for ambitious teams.",
    );
    // Optional fields carry no marker.
    expect(within(form).queryByText("Subheading (required)")).toBeNull();
    expect(
      within(form).getByRole("group", { name: "Main button" }),
    ).toBeTruthy();
    expect(within(form).getByText(/^Fields marked required/)).toBeTruthy();
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("marks the required text with aria-required", () => {
    shell();
    fireEvent.click(select(0));
    expect(field("Heading (required)").getAttribute("aria-required")).toBe(
      "true",
    );
    expect(field("Subheading").getAttribute("aria-required")).toBeNull();
  });

  it("shows the chosen media by its name, with buttons to change it, not a text box for the id", () => {
    shell();
    fireEvent.click(select(0));
    const form = panel(HERO);
    expect(within(form).getByText(/^Current: /).textContent).not.toContain(
      "vid_showreel",
    );
    expect(
      within(form).queryByRole("textbox", { name: /Image or video/ }),
    ).toBeNull();
    expect(
      within(form).getByRole("button", { name: "Replace Image or Video" }),
    ).toBeTruthy();
  });

  it("starts a fresh form for another section", () => {
    shell();
    fireEvent.click(select(0));
    type(field("Heading (required)"), "");
    expect(
      within(panel(HERO)).getByText(
        "1 problem. The preview still shows the last version that was correct.",
      ),
    ).toBeTruthy();
    fireEvent.click(select(1));
    const about = panel(/^Edit About/);
    expect(within(about).queryByText(/problem/)).toBeNull();
    fireEvent.click(select(0));
    // The draft kept the last correct heading; the unsaved blank is gone.
    expect(field("Heading (required)").value).toBe(
      "Design that gets remembered",
    );
  });
});

describe("editing text", () => {
  it("changes the preview, the list and the draft at once, and keeps focus", () => {
    shell();
    fireEvent.click(select(0));
    const heading = field("Heading (required)");
    heading.focus();
    type(heading, "A better heading");
    expect(srcdoc()).toContain("A better heading");
    const h1 = new DOMParser()
      .parseFromString(srcdoc(), "text/html")
      .querySelector("h1")!.textContent;
    expect(h1).toBe("A better heading");
    expect(select(0).textContent).toContain("A better heading");
    expect(document.activeElement).toBe(heading);
    // Still a draft: unsaved, and this host cannot save.
    expect(screen.getAllByText(/^Unsaved changes\./)[0]).toBeTruthy();
  });

  it("edits a long text in a text area", () => {
    shell();
    fireEvent.click(select(1));
    const body = screen.getByRole("textbox", { name: "Text (required)" });
    expect(body.tagName).toBe("TEXTAREA");
    type(body, "First paragraph.\n\nSecond paragraph.");
    expect(srcdoc()).toContain("Second paragraph.");
  });

  it("leaves out an optional text that is emptied", () => {
    shell();
    fireEvent.click(select(0));
    type(field("Subheading"), "");
    expect(shown()).not.toContain("ambitious teams");
    expect(within(panel(HERO)).queryByText(/problem/)).toBeNull();
  });

  it("does not move the page's other sections or pages", () => {
    shell();
    fireEvent.click(select(0));
    const before = rows().map((row) => row.textContent);
    type(field("Heading (required)"), "Changed");
    expect(
      rows()
        .slice(1)
        .map((row) => row.textContent),
    ).toEqual(before.slice(1));
  });
});

describe("a problem", () => {
  it("is shown under the field, tied to it, and the preview keeps the last correct text", async () => {
    const { container } = shell();
    fireEvent.click(select(0));
    const heading = field("Heading (required)");
    type(heading, "Good heading");
    type(heading, "");
    expect(heading.getAttribute("aria-invalid")).toBe("true");
    const error = document.getElementById(
      heading.getAttribute("aria-describedby")!,
    )!;
    expect(error.textContent).toBe("Required");
    expect(srcdoc()).toContain("Good heading");
    // What was typed stays in the form.
    expect(heading.value).toBe("");
    expect(within(panel(HERO)).getByText(/^1 problem\./)).toBeTruthy();
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("goes away when fixed, and the preview follows", () => {
    shell();
    fireEvent.click(select(0));
    const heading = field("Heading (required)");
    type(heading, "");
    type(heading, "Fixed");
    expect(heading.getAttribute("aria-invalid")).toBeNull();
    expect(heading.getAttribute("aria-describedby")).toBeNull();
    expect(srcdoc()).toContain("Fixed");
    expect(within(panel(HERO)).queryByText(/problem/)).toBeNull();
  });

  it("is said in the live region when the field is left, without moving focus", () => {
    shell();
    fireEvent.click(select(0));
    const heading = field("Heading (required)");
    heading.focus();
    type(heading, "");
    fireEvent.blur(heading);
    expect(status()).toBe(
      "Heading: Required The preview still shows the last correct version.",
    );
  });

  it("shows a wrong email in words, not the schema's message", () => {
    shell();
    fireEvent.click(select(2));
    // Contact page.
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Pages" })).getByRole(
        "button",
        { name: /^Contact/ },
      ),
    );
    const contactRow = rows().findIndex((row) =>
      /Contact/.test(row.textContent ?? ""),
    );
    fireEvent.click(select(contactRow));
    const email = screen.getByRole("textbox", { name: "Email address" });
    expect(email.getAttribute("type")).toBe("email");
    type(email, "not an email");
    expect(email.getAttribute("aria-invalid")).toBe("true");
    expect(
      document.getElementById(email.getAttribute("aria-describedby")!)!
        .textContent,
    ).toBe("Enter an email address such as name@example.com.");
    expect(shown()).not.toContain("not an email");
  });

  it("shows a rule about the whole content in the summary", () => {
    const onlyEmail = editedSpec("valid-studio", (raw) => {
      const contact = at(raw, "pages", 2, "sections", 1, "content") as Record<
        string,
        unknown
      >;
      delete contact.formId;
      delete contact.phone;
      delete contact.address;
    });
    shell(onlyEmail);
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Pages" })).getByRole(
        "button",
        { name: /^Contact/ },
      ),
    );
    const contactRow = rows().findIndex((row) =>
      /Contact/.test(row.textContent ?? ""),
    );
    fireEvent.click(select(contactRow));
    type(screen.getByRole("textbox", { name: "Email address" }), "");
    expect(
      screen.getByText(/^Give a form, email, phone or address/),
    ).toBeTruthy();
    expect(screen.getByText(/^1 problem\./)).toBeTruthy();
  });
});

describe("lists", () => {
  const openServices = () => {
    shell();
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Pages" })).getByRole(
        "button",
        { name: /^Services/ },
      ),
    );
    fireEvent.click(select(0));
    return panel(/^Edit Services/);
  };

  it("has a group for every entry, named and numbered", () => {
    const form = openServices();
    expect(within(form).getByRole("group", { name: "Service 1" })).toBeTruthy();
    expect(within(form).getByRole("group", { name: "Service 3" })).toBeTruthy();
    expect(
      within(within(form).getByRole("group", { name: "Service 2" })).getByRole(
        "textbox",
        { name: "Title (required)" },
      ),
    ).toHaveProperty("value", "Websites");
  });

  it("adds an entry, puts focus on its first field and waits for the required text", () => {
    const form = openServices();
    const before = srcdoc();
    fireEvent.click(
      within(form).getByRole("button", { name: "Add Another Service" }),
    );
    const entry = within(form).getByRole("group", { name: "Service 4" });
    const title = within(entry).getByRole("textbox", {
      name: "Title (required)",
    });
    expect(document.activeElement).toBe(title);
    expect(status()).toBe("Service 4 added.");
    // Required and empty: told, and the preview is as it was.
    expect(title.getAttribute("aria-invalid")).toBe("true");
    expect(srcdoc()).toBe(before);
    type(title, "Photography");
    type(
      within(entry).getByRole("textbox", { name: "Description (required)" }),
      "Shot on film.",
    );
    expect(srcdoc()).toContain("Photography");
    expect(within(form).queryByText(/problem/)).toBeNull();
  });

  it("removes an entry, keeps focus on the add button and announces it", () => {
    const form = openServices();
    fireEvent.click(
      within(form).getByRole("button", { name: "Remove Service 2" }),
    );
    expect(within(form).queryByRole("group", { name: "Service 3" })).toBeNull();
    expect(shown()).not.toContain("Fast, accessible, easy to edit.");
    expect(status()).toBe("Service 2 removed.");
    expect(document.activeElement).toBe(
      within(form).getByRole("button", { name: "Add Another Service" }),
    );
  });

  it("does not remove the last entry that is needed", () => {
    const form = openServices();
    fireEvent.click(
      within(form).getByRole("button", { name: "Remove Service 3" }),
    );
    fireEvent.click(
      within(form).getByRole("button", { name: "Remove Service 2" }),
    );
    const last = within(form).getByRole("button", { name: "Remove Service 1" });
    expect(last.getAttribute("aria-disabled")).toBe("true");
    expect(last.getAttribute("aria-describedby")).toBeTruthy();
    fireEvent.click(last);
    expect(within(form).getByRole("group", { name: "Service 1" })).toBeTruthy();
  });

  it("edits a list of plain texts (a plan's features)", () => {
    shell();
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Pages" })).getByRole(
        "button",
        { name: /^Services/ },
      ),
    );
    fireEvent.click(select(1));
    const form = panel(/^Edit Pricing/);
    const first = within(form).getAllByRole("textbox", {
      name: /^Feature 1/,
    })[0];
    type(first, "Everything, twice");
    // Pricing has no design yet, so the draft is the proof: another section
    // and back starts the form again from it.
    expect(within(form).queryByText(/problem/)).toBeNull();
    fireEvent.click(select(0));
    fireEvent.click(select(1));
    expect(
      within(panel(/^Edit Pricing/)).getAllByRole("textbox", {
        name: /^Feature 1/,
      })[0],
    ).toHaveProperty("value", "Everything, twice");
  });
});

describe("buttons and links", () => {
  it("removes an optional button and puts focus on the button that adds it back", () => {
    shell();
    fireEvent.click(select(0));
    const form = panel(HERO);
    fireEvent.click(
      within(form).getByRole("button", { name: "Remove Second Button" }),
    );
    expect(shown()).not.toContain("Get in touch");
    const add = within(form).getByRole("button", { name: "Add Second Button" });
    expect(document.activeElement).toBe(add);
    expect(status()).toBe("Second button removed.");
    fireEvent.click(add);
    const group = within(form).getByRole("group", { name: "Second button" });
    // Needs its text before it counts; focus is on its first field.
    expect(document.activeElement).toBe(
      within(group).getByRole("textbox", { name: "Button text (required)" }),
    );
    type(
      within(group).getByRole("textbox", { name: "Button text (required)" }),
      "Hello",
    );
    expect(srcdoc()).toContain("Hello");
  });

  it("chooses the page a button goes to from the site's pages", () => {
    shell();
    fireEvent.click(select(0));
    const group = within(panel(HERO)).getByRole("group", {
      name: "Main button",
    });
    const page = within(group).getByRole("combobox", {
      name: "Page (required)",
    });
    expect(page).toHaveProperty("value", "page_services");
    expect(
      within(page)
        .getAllByRole("option")
        .map((o) => o.textContent),
    ).toEqual(["Home", "Services", "Contact"]);
    fireEvent.change(page, { target: { value: "page_contact" } });
    expect(srcdoc()).toContain('href="/preview/contact"');
  });

  it("switches a link to a web address and checks it", () => {
    shell();
    fireEvent.click(select(0));
    const group = within(panel(HERO)).getByRole("group", {
      name: "Main button",
    });
    fireEvent.change(within(group).getByRole("combobox", { name: "Link to" }), {
      target: { value: "external" },
    });
    const url = within(group).getByRole("textbox", {
      name: "Web address (required)",
    });
    expect(url.getAttribute("type")).toBe("url");
    expect(url.getAttribute("aria-invalid")).toBe("true");
    type(url, "nonsense");
    expect(
      document.getElementById(url.getAttribute("aria-describedby")!)!
        .textContent,
    ).toMatch(/http/);
    type(url, "https://example.org/");
    expect(url.getAttribute("aria-invalid")).toBeNull();
    expect(srcdoc()).toContain("https://example.org/");
  });

  it("checks an anchor's name against the schema's rule", () => {
    shell();
    fireEvent.click(select(0));
    const group = within(panel(HERO)).getByRole("group", {
      name: "Second button",
    });
    const anchor = within(group).getByRole("textbox", {
      name: "Section anchor (required)",
    });
    type(anchor, "1bad");
    expect(anchor.getAttribute("aria-invalid")).toBe("true");
    expect(
      document.getElementById(anchor.getAttribute("aria-describedby")!)!
        .textContent,
    ).toMatch(/^Start with a letter/);
  });
});

describe("visibility", () => {
  it("hides a section on the live site, announced, and shows it again", () => {
    shell();
    fireEvent.click(select(1));
    const box = within(panel(/^Edit About/)).getByRole("checkbox", {
      name: "Show this section on the live site",
    });
    expect(box).toHaveProperty("checked", true);
    box.focus();
    fireEvent.click(box);
    expect(status()).toBe("About is hidden on the live site.");
    expect(rows()[1].textContent).toContain("Hidden on the live site");
    expect(document.activeElement).toBe(box);
    fireEvent.click(box);
    expect(status()).toBe("About will show on the live site.");
    expect(rows()[1].textContent).not.toContain("Hidden on the live site");
  });
});

describe("other states", () => {
  it("replaces the placeholder text of an added section", () => {
    shell();
    fireEvent.click(select(1));
    fireEvent.click(
      within(sections()).getByRole("button", { name: "Add Services" }),
    );
    const form = panel(/^Edit Services/);
    const heading = within(form).getByRole("textbox", {
      name: "Heading (required)",
    });
    expect(heading).toHaveProperty("value", "Our services");
    type(heading, "What we make");
    expect(srcdoc()).toContain("What we make");
  });

  it("keeps the edited text when the layout changes", () => {
    shell();
    fireEvent.click(select(0));
    type(field("Heading (required)"), "Kept");
    fireEvent.change(screen.getByLabelText("Layout of Top banner"), {
      target: { value: "centered" },
    });
    expect(field("Heading (required)").value).toBe("Kept");
    expect(srcdoc()).toContain("Kept");
  });

  it("draws every type: the blog's post list has no 'no design yet' note", async () => {
    // Since P8.4a every type has a design. Before, FAQ, then Pricing, then
    // Gallery, then Custom, then the blog post were the example of one that
    // has none, which this test showed was said to be missing from the preview.
    const { container } = shell(fixtureSpec("valid-restaurant"));
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Pages" })).getByRole(
        "button",
        { name: /^Find us|^Visit/ },
      ),
    );
    const post = rows().findIndex((row) => /Blog/.test(row.textContent ?? ""));
    fireEvent.click(select(post));
    const form = panel(/^Edit Blog/);
    expect(within(form).queryByText(/no design yet/)).toBeNull();
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("offers the post list's heading and introduction (it had no content until P8.4a)", () => {
    shell(fixtureSpec("valid-restaurant"));
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Pages" })).getByRole(
        "button",
        { name: /^Find us|^Visit/ },
      ),
    );
    const post = rows().findIndex((row) => /Blog/.test(row.textContent ?? ""));
    fireEvent.click(select(post));
    const form = panel(/^Edit Blog/);
    expect(within(form).queryByText(/has no text to edit yet/)).toBeNull();
    expect(
      within(form).getByRole("textbox", { name: /^Heading/ }),
    ).toBeTruthy();
    expect(
      within(form).getByRole("textbox", { name: /^Introduction/ }),
    ).toBeTruthy();
  });

  it("is only keyboard controls: native fields and buttons, none taken out of the tab order", () => {
    shell();
    fireEvent.click(select(0));
    const controls = panel(HERO).querySelectorAll(
      "input, textarea, select, button",
    );
    expect(controls.length).toBeGreaterThan(8);
    for (const control of controls) {
      expect(control.getAttribute("tabindex")).toBeNull();
      expect(control.hasAttribute("disabled")).toBe(false);
    }
    for (const el of panel(HERO).querySelectorAll("input, textarea, select")) {
      const id = el.getAttribute("id")!;
      expect(
        panel(HERO).querySelector(`label[for="${CSS.escape(id)}"]`),
        id,
      ).toBeTruthy();
    }
  });
});
