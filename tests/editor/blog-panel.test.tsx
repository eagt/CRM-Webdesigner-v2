import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FULL_RIGHTS, type EditorRights } from "@/crm/save-permission";
import { EditorShell } from "@/editor/EditorShell";
import { UI } from "@/editor/strings";
import { readSectionCss } from "@/renderer/section-css";
import { expectNoA11yViolations } from "../helpers/axe";
import { fixtureSpec } from "../renderer/helpers";
import { chooseWithin, optionTexts } from "../helpers/shadcn";

// P8.5a: the blog's posts, edited in the editor when the blog's post list is
// the selected section. A post is site-wide content: closed without
// site-wide rights; Remove Post only with `delete`. The schema's problems are
// shown at their fields; the draft keeps its last good spec.

const sectionCss = readSectionCss();
const shell = (rights: EditorRights = FULL_RIGHTS) =>
  render(
    <EditorShell
      spec={fixtureSpec("valid-restaurant")}
      sectionCss={sectionCss}
      rights={rights}
    />,
  );
const shown = () => {
  const frame = screen.getByTitle(/^Preview of the/) as HTMLIFrameElement;
  return (
    new DOMParser().parseFromString(
      frame.getAttribute("srcdoc") ?? "",
      "text/html",
    ).body.textContent ?? ""
  );
};
const status = () => screen.getByRole("status").textContent ?? "";

/** Open "Find us" and select its post list (the section called "Blog"). */
function selectBlog() {
  fireEvent.click(
    within(screen.getByRole("navigation", { name: "Pages" })).getByRole(
      "button",
      { name: /^Find us/ },
    ),
  );
  const rows = within(
    screen.getByRole("region", { name: /^Sections on/ }),
  ).getAllByRole("listitem");
  fireEvent.click(
    rows
      .find((row) => /^Blog/.test(row.textContent ?? ""))!
      .querySelector("button")!,
  );
}
const panel = () => screen.getByRole("region", { name: "Blog Posts" });
const postList = () =>
  within(panel()).getByRole("list", { name: "Posts" }) as HTMLElement;
const openPost = (title: RegExp) =>
  fireEvent.click(within(postList()).getByRole("button", { name: title }));
const postForm = () => within(panel()).getByRole("group", { name: /^Post:/ });
const field = (name: string | RegExp) =>
  within(postForm()).getByLabelText(name) as
    HTMLInputElement | HTMLTextAreaElement;
/** A shadcn Select of the open post: its trigger shows the chosen option. */
const picker = (name: string) =>
  within(postForm()).getByRole("combobox", { name });

describe("the blog posts panel", () => {
  it("is there only for the post list, and lists every post, newest first, with its status", async () => {
    const { container } = shell();
    expect(screen.queryByRole("region", { name: "Blog Posts" })).toBeNull();
    selectBlog();
    const rows = within(postList()).getAllByRole("listitem");
    expect(rows.map((row) => row.textContent)).toEqual([
      expect.stringMatching(/^Christmas bookings.*Draft/),
      expect.stringMatching(/^The summer menu is here.*Published/),
      expect.stringMatching(/^Our new oven.*Published/),
    ]);
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("opens a post's fields, and an edited title reaches the preview", async () => {
    const { container } = shell();
    selectBlog();
    openPost(/^The summer menu is here/);
    expect(field("Title").value).toBe("The summer menu is here");
    expect(field("Address").value).toBe("summer-menu");
    expect(field("Date").value).toBe("2026-06-01");
    expect(field("Author").value).toBe("Marco Esposito");
    expect(field("Tags").value).toBe("menu, seasonal");
    expect(picker("Status").textContent).toBe("Published");
    expect(field(/^Text/).value).toMatch(/^## Summer/);
    // The address field says where the post's page is.
    expect(postForm().textContent).toContain("/visit/find-us/summer-menu");
    fireEvent.change(field("Title"), {
      target: { value: "Summer, at last" },
    });
    expect(shown()).toContain("Summer, at last");
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("adds a new post as a draft, opens it with focus on its title, and shows it on the site once published", async () => {
    shell();
    selectBlog();
    fireEvent.click(within(panel()).getByRole("button", { name: "New Post" }));
    expect(status()).toBe(UI.blog.added);
    expect(document.activeElement).toBe(field("Title"));
    expect(picker("Status").textContent).toBe("Draft");
    fireEvent.change(field("Title"), {
      target: { value: "Truffle week" },
    });
    // P8.5b: the open post's own page is in the preview, a draft's too.
    expect(shown()).toContain("Truffle week");
    // A draft is never in the list of posts.
    fireEvent.click(
      within(postForm()).getByRole("button", { name: "Close Post" }),
    );
    expect(shown()).not.toContain("Truffle week");
    openPost(/^Truffle week/);
    await chooseWithin(postForm(), "Status", "Published");
    expect(status()).toMatch(/Truffle week is published/);
    fireEvent.click(
      within(postForm()).getByRole("button", { name: "Close Post" }),
    );
    expect(shown()).toContain("Truffle week");
  });

  it("shows the schema's problem at the field and keeps the last good spec", () => {
    shell();
    selectBlog();
    openPost(/^Our new oven/);
    fireEvent.change(field("Address"), { target: { value: "summer-menu" } });
    expect(field("Address").getAttribute("aria-invalid")).toBe("true");
    expect(postForm().textContent).toContain("Another post has this address.");
    // The typed text stays, so it can be mended.
    expect(field("Address").value).toBe("summer-menu");
    fireEvent.change(field("Title"), { target: { value: "" } });
    expect(postForm().textContent).toContain(UI.form.required);
    expect(shown()).toContain("Our new oven");
  });

  it("files a post under a category of the blog", async () => {
    shell();
    selectBlog();
    openPost(/^Our new oven/);
    expect(await optionTexts(picker("Category"))).toEqual([
      UI.blog.noCategory,
      "menu",
      "news",
      "seasonal",
    ]);
    await chooseWithin(postForm(), "Category", "news");
    expect(shown()).toContain("In news");
  });

  it("reads tags separated by commas", () => {
    shell();
    selectBlog();
    openPost(/^Our new oven/);
    fireEvent.change(field("Tags"), { target: { value: "kitchen, oak, " } });
    // What is being typed stays as typed.
    expect(field("Tags").value).toBe("kitchen, oak, ");
    expect(shown()).toContain("kitchen");
    expect(shown()).toContain("oak");
  });

  it("removes a post with the delete right, and offers no Remove without it", () => {
    shell();
    selectBlog();
    openPost(/^The summer menu is here/);
    fireEvent.click(
      within(postForm()).getByRole("button", { name: "Remove Post" }),
    );
    expect(status()).toMatch(/The summer menu is here removed/);
    expect(within(postList()).getAllByRole("listitem")).toHaveLength(2);
    expect(shown()).not.toContain("The summer menu is here");
  });

  it("offers no Remove Post without the delete right, and says so", () => {
    shell({ ...FULL_RIGHTS, delete: false });
    selectBlog();
    openPost(/^The summer menu is here/);
    expect(
      within(panel()).queryByRole("button", { name: "Remove Post" }),
    ).toBeNull();
    expect(panel().textContent).toContain(UI.blog.noRemove);
  });

  it("is closed, with the reason, to someone without site-wide rights", () => {
    shell({ ...FULL_RIGHTS, siteWide: false });
    selectBlog();
    expect(
      (
        within(panel()).getByRole("button", {
          name: "New Post",
        }) as HTMLButtonElement
      ).closest("fieldset")?.disabled,
    ).toBe(true);
    expect(
      within(panel().closest("fieldset")!).getByText(UI.rights.siteWide),
    ).toBeTruthy();
  });
});

describe("the blog's settings", () => {
  const settings = () =>
    within(panel()).getByRole("group", { name: "Blog Settings" });

  it("adds a category, and refuses to remove one a post uses", async () => {
    const { container } = shell();
    selectBlog();
    fireEvent.change(within(settings()).getByLabelText("New category"), {
      target: { value: "events" },
    });
    fireEvent.click(
      within(settings()).getByRole("button", { name: "Add Category" }),
    );
    expect(
      within(settings())
        .getAllByRole("listitem")
        .map((row) => row.firstChild?.textContent),
    ).toEqual(["menu", "news", "seasonal", "events"]);
    // File a post under "news", then try to remove "news".
    openPost(/^Our new oven/);
    await chooseWithin(postForm(), "Category", "news");
    fireEvent.click(
      within(settings()).getByRole("button", {
        name: "Remove Category: news",
      }),
    );
    expect(status()).toBe(UI.blog.categoryInUse("news"));
    expect(
      within(settings()).getByRole("button", {
        name: "Remove Category: news",
      }),
    ).toBeTruthy();
    fireEvent.click(
      within(settings()).getByRole("button", {
        name: "Remove Category: seasonal",
      }),
    );
    expect(
      within(settings()).queryByRole("button", {
        name: "Remove Category: seasonal",
      }),
    ).toBeNull();
    await expectNoA11yViolations(container, { page: true, iframes: false });
  });

  it("sets the posts per page, refusing what is not 1 to 100", () => {
    shell();
    selectBlog();
    const perPage = within(settings()).getByLabelText(
      "Posts per page",
    ) as HTMLInputElement;
    expect(perPage.value).toBe("6");
    fireEvent.change(perPage, { target: { value: "1" } });
    // One post a page: the list now has a menu of its pages.
    expect(shown()).toContain("Older posts");
    fireEvent.change(perPage, { target: { value: "0" } });
    expect(perPage.getAttribute("aria-invalid")).toBe("true");
    expect(settings().textContent).toContain(UI.blog.perPageProblem);
  });
});

// P8.5b: the open post is shown in the preview as its own page, drawn by the
// real renderer, drafts too (the editor only); the body's Markdown follows
// as it is typed; a picture from the library goes into the body.
describe("the open post in the preview", () => {
  const frameDoc = () => {
    const frame = screen.getByTitle(/^Preview of/) as HTMLIFrameElement;
    return new DOMParser().parseFromString(
      frame.getAttribute("srcdoc") ?? "",
      "text/html",
    );
  };

  it("shows the open post's page, a draft's too, and the page again on Close Post", async () => {
    const { container } = shell();
    selectBlog();
    expect(frameDoc().querySelector("h1")).toBeNull();
    openPost(/^Christmas bookings/);
    expect(frameDoc().querySelector("h1")?.textContent).toBe(
      "Christmas bookings (draft)",
    );
    expect(screen.getByTitle(/^Preview of/).getAttribute("title")).toBe(
      UI.previewPost("Christmas bookings (draft)"),
    );
    expect(postForm().textContent).toContain(UI.blog.inPreview);
    await expectNoA11yViolations(container, { page: true, iframes: false });
    fireEvent.click(
      within(postForm()).getByRole("button", { name: "Close Post" }),
    );
    expect(screen.queryByRole("group", { name: /^Post:/ })).toBeNull();
    expect(frameDoc().querySelector("h1")).toBeNull();
    expect(status()).toBe(UI.blog.closed);
  });

  it("draws the body's Markdown as it is typed", () => {
    shell();
    selectBlog();
    openPost(/^Our new oven/);
    fireEvent.change(field(/^Text/), {
      target: { value: "## Wood\n\nOak **only**.\n\n- Hot\n- Fast" },
    });
    const doc = frameDoc();
    expect(doc.querySelector(".blog-post__body h2")?.textContent).toBe("Wood");
    expect(doc.querySelector(".blog-post__body strong")?.textContent).toBe(
      "only",
    );
    expect(doc.querySelectorAll(".blog-post__body li")).toHaveLength(2);
  });

  it("goes back to the page when another section is selected", () => {
    shell();
    selectBlog();
    openPost(/^Our new oven/);
    expect(frameDoc().querySelector("h1")?.textContent).toBe("Our new oven");
    const rows = within(
      screen.getByRole("region", { name: /^Sections on/ }),
    ).getAllByRole("listitem");
    fireEvent.click(rows[0].querySelector("button")!);
    expect(frameDoc().querySelector("h1")).toBeNull();
  });

  it("adds a picture from the library at the end of the body, drawn with its alt text", () => {
    shell();
    selectBlog();
    openPost(/^Our new oven/);
    const picture = within(postForm()).getAllByRole("button", {
      name: "Choose Image",
    })[1];
    fireEvent.click(picture);
    fireEvent.click(
      screen.getByRole("radio", { name: /^Use A margherita pizza/ }),
    );
    expect(field(/^Text/).value).toBe(
      "It arrived on a lorry.\n\n![](media:img_pizza)",
    );
    const img = frameDoc().querySelector(".blog-post__body img");
    expect(img?.getAttribute("alt")).toBe(
      "A margherita pizza on a wooden board",
    );
    expect(status()).toMatch(/added at the end of the text/);
  });
});
