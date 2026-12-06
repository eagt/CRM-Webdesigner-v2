import { describe, expect, it } from "vitest";
import { loadVariants } from "@/app/(site)/dev/site/variants";
import {
  assertFormsPostToThirdParty,
  checkExportForms,
  ExportFormsError,
  formsReadmeText,
  type ExportForm,
} from "@/export/forms";
import type { MediaFetcher } from "@/export/media";
import { buildExportPackage } from "@/export/package";
import { buildStaticSite, type ExportFile } from "@/export/static-site";
import { readSectionCss } from "@/renderer/section-css";
import {
  FIRST_PARTY_DOMAINS,
  sectionVariants,
  siteSpecSchema,
  SpecMigrationError,
  type SiteSpec,
} from "@/spec";
import { fixtureSpec } from "../renderer/helpers";
import { mockFontFetcher } from "../helpers/font-fetcher";

const sectionCss = readSectionCss();
const fetcher: MediaFetcher = { fetch: async () => new Uint8Array(3) };

const onePage = (name: string): SiteSpec => {
  const raw = structuredClone(fixtureSpec(name));
  raw.meta.layout = "single";
  return siteSpecSchema.parse(raw);
};

const build = (spec: SiteSpec) => buildStaticSite(spec, { sectionCss });

/** `<form` start tags in a page, counted on the text (independent of parse5). */
const formTags = (html: string) => html.match(/<form[\s>]/g)?.length ?? 0;

const FORMSPREE = "https://formspree.io/f/xnqkbdzr";
const WEB3FORMS = "https://api.web3forms.com/submit";

const page = (path: string, body: string): ExportFile => ({
  path,
  contents: `<!doctype html><html><head><title>t</title></head><body>${body}</body></html>`,
});

describe("checkExportForms: every form of every built page", () => {
  it("finds the studio's contact form on its contact page, posting to Formspree", () => {
    const spec = fixtureSpec("valid-studio");
    expect(checkExportForms(build(spec), spec)).toEqual({
      forms: [
        {
          page: "contact/index.html",
          action: FORMSPREE,
          method: "post",
          host: "formspree.io",
          formIds: ["form_enquiry"],
        },
      ],
      problems: [],
    });
  });

  it("finds the restaurant's booking form on its nested page, posting to Web3Forms", () => {
    const spec = fixtureSpec("valid-restaurant");
    expect(checkExportForms(build(spec), spec)).toEqual({
      forms: [
        {
          page: "visit/find-us/index.html",
          action: WEB3FORMS,
          method: "post",
          host: "api.web3forms.com",
          formIds: ["form_booking"],
        },
      ],
      problems: [],
    });
  });

  it("finds the form of a one-page site on index.html", () => {
    for (const [name, endpoint] of [
      ["valid-restaurant", WEB3FORMS],
      ["valid-studio", FORMSPREE],
    ] as const) {
      const spec = onePage(name);
      const { forms, problems } = checkExportForms(build(spec), spec);
      expect(problems).toEqual([]);
      expect(forms.map((f) => [f.page, f.action])).toEqual([
        ["index.html", endpoint],
      ]);
    }
  });

  it("writes a form's hidden fields and honeypot into the exported page, and still passes (P9.11)", () => {
    const raw = structuredClone(fixtureSpec("valid-restaurant"));
    raw.forms[0].hiddenFields = { access_key: "key-123" };
    raw.forms[0].honeypot = "botcheck";
    const spec = siteSpecSchema.parse(raw);
    const files = build(spec);
    const { forms, problems } = checkExportForms(files, spec);
    expect(problems).toEqual([]);
    expect(forms).toHaveLength(1);
    const html = files.find((f) => f.path === forms[0]!.page)!.contents;
    expect(html).toMatch(/<input[^>]*type="hidden"[^>]*name="access_key"/);
    expect(html).toMatch(/<input[^>]*name="botcheck"/);
    expect(html).toContain('class="contact__trap"');
  });

  it("finds every contact variant's form in the variants site, and only those", () => {
    const spec = loadVariants();
    const files = build(spec);
    const { forms, problems } = checkExportForms(files, spec);
    expect(problems).toEqual([]);
    expect(forms).toHaveLength(sectionVariants.contact.length);
    for (const form of forms) {
      expect(form).toMatchObject({ action: FORMSPREE, method: "post" });
    }
    // The count on each page agrees with a plain text count of `<form` tags.
    for (const file of files.filter((f) => f.path.endsWith(".html"))) {
      expect(forms.filter((f) => f.page === file.path)).toHaveLength(
        formTags(file.contents),
      );
    }
  });

  it("finds nothing on a site with no forms, and on a page without one", () => {
    const raw = structuredClone(fixtureSpec("valid-studio"));
    raw.pages = raw.pages.map((p) => ({
      ...p,
      sections: p.sections.filter((s) => s.type !== "contact"),
    }));
    const spec = siteSpecSchema.parse(raw);
    expect(checkExportForms(build(spec), spec)).toEqual({
      forms: [],
      problems: [],
    });
  });

  it("does not render a hidden contact section's form", () => {
    const raw = structuredClone(fixtureSpec("valid-studio"));
    for (const p of raw.pages)
      for (const s of p.sections) if (s.type === "contact") s.visible = false;
    const spec = siteSpecSchema.parse(raw);
    expect(checkExportForms(build(spec), spec).forms).toEqual([]);
  });

  it("reads only HTML files", () => {
    const spec = fixtureSpec("valid-studio");
    const css: ExportFile = {
      path: "site.css",
      contents: `/* <form action="/x"></form> */`,
    };
    expect(checkExportForms([css], spec)).toEqual({ forms: [], problems: [] });
  });

  it("is deterministic and names none of our domains", () => {
    for (const spec of [
      fixtureSpec("valid-studio"),
      fixtureSpec("valid-restaurant"),
      onePage("valid-restaurant"),
      loadVariants(),
    ]) {
      const first = checkExportForms(build(spec), spec);
      expect(checkExportForms(build(spec), spec)).toEqual(first);
      const text = JSON.stringify(first) + formsReadmeText(first.forms);
      for (const domain of FIRST_PARTY_DOMAINS)
        expect(text).not.toContain(domain);
    }
  });
});

describe("checkExportForms: forms that must not be exported", () => {
  const spec = fixtureSpec("valid-studio");
  const problemsOf = (body: string) =>
    checkExportForms([page("index.html", body)], spec).problems;

  it("reports a form posting to one of our domains", () => {
    const problems = problemsOf(
      `<form action="https://abc.supabase.co/functions/v1/form" method="post"></form>`,
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatchObject({
      page: "index.html",
      action: "https://abc.supabase.co/functions/v1/form",
    });
    expect(problems[0]?.problem).toMatch(/our own servers/);
  });

  it("reports a Vercel preview host of ours", () => {
    expect(
      problemsOf(
        `<form action="https://crm-webdesigner-git-main-x.vercel.app/api" method="post"></form>`,
      ),
    ).toHaveLength(1);
  });

  it("reports an endpoint that is not https", () => {
    const [problem] = problemsOf(
      `<form action="http://formspree.io/f/xnqkbdzr" method="post"></form>`,
    );
    expect(problem?.problem).toMatch(/https/);
  });

  it("reports a relative, root-relative, protocol-relative or missing action", () => {
    for (const action of [
      `action="/api/forms"`,
      `action="send.php"`,
      `action="//formspree.io/f/xnqkbdzr"`,
      `action=""`,
      ``,
    ]) {
      const problems = problemsOf(`<form ${action} method="post"></form>`);
      expect(problems, action).toHaveLength(1);
      expect(problems[0]?.problem, action).toMatch(/full https:\/\/ address/);
    }
  });

  it("reports the site's own domain", () => {
    const raw = structuredClone(fixtureSpec("valid-studio"));
    raw.meta.domain = "studio.example";
    const own = siteSpecSchema.parse(raw);
    const { problems } = checkExportForms(
      [
        page(
          "index.html",
          `<form action="https://www.studio.example/contact" method="post"></form>`,
        ),
      ],
      own,
    );
    expect(problems[0]?.problem).toMatch(/own domain/);
  });

  it("reports a form that does not post (no method, or GET)", () => {
    for (const method of [``, `method="get"`, `method="dialog"`]) {
      const problems = problemsOf(
        `<form action="${FORMSPREE}" ${method}></form>`,
      );
      expect(problems, method).toHaveLength(1);
      expect(problems[0]?.problem, method).toMatch(/post/);
    }
    expect(
      problemsOf(`<form action="${FORMSPREE}" method="POST"></form>`),
    ).toEqual([]);
  });

  it("reports an endpoint that is not a form of the spec", () => {
    const [problem] = problemsOf(
      `<form action="https://other-service.example/f/1" method="post"></form>`,
    );
    expect(problem?.problem).toMatch(/not the endpoint of any form/);
  });

  it("reports a submit button that sends the form elsewhere (formaction)", () => {
    const problems = problemsOf(
      `<form action="${FORMSPREE}" method="post"><button formaction="/api/forms">Send</button></form>`,
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]?.action).toBe("/api/forms");
  });

  it("reads forms anywhere in the page, nested in templates too", () => {
    const problems = problemsOf(
      `<div><section><form action="/a" method="post"></form></section></div><template><form action="/b" method="post"></form></template>`,
    );
    expect(problems.map((p) => p.action)).toEqual(["/a", "/b"]);
  });
});

describe("assertFormsPostToThirdParty and the package", () => {
  it("throws an ExportFormsError listing every problem", () => {
    const spec = fixtureSpec("valid-studio");
    const check = checkExportForms(
      [
        page("index.html", `<form action="/a" method="post"></form>`),
        page("b/index.html", `<form action="${FORMSPREE}"></form>`),
      ],
      spec,
    );
    expect(() => assertFormsPostToThirdParty(check)).toThrow(ExportFormsError);
    try {
      assertFormsPostToThirdParty(check);
    } catch (error) {
      expect((error as ExportFormsError).problems).toEqual(check.problems);
      expect((error as Error).message).toContain("index.html");
      expect((error as Error).message).toContain("b/index.html");
    }
  });

  it("passes a clean check through", () => {
    const spec = fixtureSpec("valid-studio");
    expect(() =>
      assertFormsPostToThirdParty(checkExportForms(build(spec), spec)),
    ).not.toThrow();
  });

  it("puts the checked forms in the package", async () => {
    const spec = fixtureSpec("valid-restaurant");
    const pkg = await buildExportPackage(spec, {
      sectionCss,
      fetcher,
      fontFetcher: mockFontFetcher(),
    });
    expect(pkg.forms).toEqual(checkExportForms(pkg.files, spec).forms);
    expect(pkg.forms.map((f) => f.page)).toEqual(["visit/find-us/index.html"]);
  });

  it("refuses a spec whose form posts to our domains or not over https", async () => {
    for (const endpoint of [
      "https://abc.supabase.co/functions/v1/form",
      "http://formspree.io/f/xnqkbdzr",
    ]) {
      const raw = structuredClone(fixtureSpec("valid-studio")) as unknown as {
        forms: { endpoint: string }[];
      };
      raw.forms[0]!.endpoint = endpoint;
      await expect(
        buildExportPackage(raw, {
          sectionCss,
          fetcher,
          fontFetcher: mockFontFetcher(),
        }),
      ).rejects.toThrow(SpecMigrationError);
    }
  });
});

describe("formsReadmeText: how to change a form's endpoint", () => {
  const forms: ExportForm[] = [
    {
      page: "contact/index.html",
      action: FORMSPREE,
      method: "post",
      host: "formspree.io",
      formIds: ["form_enquiry"],
    },
    {
      page: "index.html",
      action: "https://example-forms.example/f?a=1&b=2",
      method: "post",
      host: "example-forms.example",
      formIds: ["form_x"],
    },
  ];

  it("lists each form's page file and address, and says how to change it", () => {
    const text = formsReadmeText(forms);
    expect(text).toContain("`contact/index.html`");
    expect(text).toContain(FORMSPREE);
    expect(text).toContain("`index.html`");
    expect(text).toMatch(/action="/);
    // An `&` is written `&amp;` inside the page's HTML.
    expect(text).toContain("a=1&amp;b=2");
    expect(text).toMatch(/https:\/\//);
    expect(text.endsWith("\n")).toBe(true);
  });

  it("says the site has no forms when there are none", () => {
    expect(formsReadmeText([])).toMatch(/no forms/i);
  });

  it("says which provider needs which hidden field, and what the free plans lack (P9.11)", () => {
    const text = formsReadmeText(forms);
    expect(text).toMatch(/### Hidden fields and spam protection/);
    expect(text).toContain("`access_key`");
    expect(text).toContain("`_gotcha`");
    expect(text).toContain("`botcheck`");
    expect(text).toMatch(/Web3Forms/);
    expect(text).toMatch(/Formspree/);
    expect(text).toMatch(/Basin/);
    expect(text).toMatch(/redirect/i);
    expect(text).toMatch(/paid/i);
    expect(text).toContain("https://docs.web3forms.com/");
  });

  it("is deterministic", () => {
    expect(formsReadmeText(forms)).toBe(formsReadmeText(forms));
  });
});
