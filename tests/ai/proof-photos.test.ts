import { describe, expect, it } from "vitest";
import {
  applyContent,
  buildRequest,
  generatedContentSchema,
  planContent,
  promptAnswers,
  userPrompt,
} from "@/ai";
import {
  orderSections,
  questionnaireAnswersSchema,
  starterSpec,
  DEFAULT_TEMPLATE,
  type QuestionnaireAnswers,
} from "@/spec";
import proofJson from "../fixtures/questionnaire/proof.json";
import { loadClaudeFixture } from "../mocks/claude";
import { bakery, edited } from "./helpers";

// P3.25b: the photos of "Proof and Photos". Decision: they go into ONE gallery
// section on the home page (in the template's place for a gallery), built by
// code with the descriptions word for word. The AI never sees a photo, its
// address or its description. No photos: no gallery. The reviews are unchanged.

const PHOTOS = [
  {
    url: "https://media.example/storage/v1/object/public/media/org/o/company/c/client-photo/1/photo.jpg",
    width: 1600,
    height: 900,
    alt: "  The shop front at dawn, with the door open  ".trim(),
  },
  {
    url: "https://media.example/storage/v1/object/public/media/org/o/company/c/client-photo/2/photo.png",
    width: 800,
    height: 800,
    alt: "Loaves cooling on a wire rack",
  },
];

const withPhotos = (wanted: string[] = ["home"]) =>
  edited(bakery(), (a) => {
    a.proof = { photos: structuredClone(PHOTOS) };
    a.pages = { wanted: wanted as QuestionnaireAnswers["pages"]["wanted"] };
  });

const recorded = () =>
  loadClaudeFixture("site-content-bakery").response.toolUses?.[0]
    ?.input as Record<string, unknown>;

function build(answers: QuestionnaireAnswers) {
  const plan = planContent(answers);
  const input = {
    ...Object.fromEntries(
      ["seo", ...plan.slots].map((slot) => [slot, recorded()[slot]]),
    ),
    ...(plan.slots.includes("testimonials")
      ? { testimonials: { heading: "What our customers say" } }
      : {}),
  };
  const content = generatedContentSchema(plan, answers).parse(input);
  const starter = starterSpec(answers, {
    siteId: "pending",
    now: "2027-01-01T10:00:00.000Z",
    updatedBy: "user_1",
  });
  return { starter, ...applyContent(starter, answers, { plan, content }) };
}

describe("the starter site's media and gallery", () => {
  it("has no photo media and no gallery without photos", () => {
    const { starter } = build(bakery());
    expect(starter.galleries).toEqual([]);
    expect(
      starter.mediaLibrary.filter((m) => m.id.startsWith("photo_")),
    ).toEqual([]);
  });

  it("holds each photo as an image with its own description, and a gallery in order", () => {
    const { starter } = build(withPhotos());
    const photos = starter.mediaLibrary.filter((m) =>
      m.id.startsWith("photo_"),
    );
    expect(photos.map((m) => m.id)).toEqual(["photo_1", "photo_2"]);
    expect(photos).toEqual(
      PHOTOS.map((p, i) => ({
        id: `photo_${i + 1}`,
        kind: "image",
        url: p.url,
        alt: p.alt,
        width: p.width,
        height: p.height,
      })),
    );
    expect(starter.galleries).toEqual([
      {
        id: "gallery_proof",
        items: [{ mediaId: "photo_1" }, { mediaId: "photo_2" }],
      },
    ]);
  });

  it("keeps the logo's media beside the photos", () => {
    const answers = edited(withPhotos(), (a) => {
      a.brand.logo = {
        url: "https://media.example/l.png",
        width: 5,
        height: 5,
      };
    });
    const { starter } = build(answers);
    expect(starter.mediaLibrary.map((m) => m.id)).toEqual([
      "logo",
      "photo_1",
      "photo_2",
    ]);
  });
});

describe("the gallery section", () => {
  const galleries = (spec: ReturnType<typeof build>["spec"]) =>
    spec.pages.flatMap((page) =>
      page.sections
        .filter((s) => s.type === "gallery")
        .map((s) => ({ page: page.slug, section: s })),
    );

  it("is not there without photos", () => {
    expect(galleries(build(bakery()).spec)).toEqual([]);
  });

  it("is one section on the home page, pointing at the gallery, with no text from the AI", () => {
    const { spec } = build(withPhotos());
    const found = galleries(spec);
    expect(found).toHaveLength(1);
    expect(found[0]!.page).toBe("");
    expect(found[0]!.section).toMatchObject({
      type: "gallery",
      variant: DEFAULT_TEMPLATE.variants.gallery,
      content: { galleryId: "gallery_proof" },
      media: [],
      visible: true,
      anchorId: "gallery",
    });
    expect(found[0]!.section.content).not.toHaveProperty("heading");
  });

  it("is on home only, also when the site has other pages", () => {
    const { spec } = build(
      withPhotos(["home", "about", "services", "contact"]),
    );
    expect(galleries(spec).map((g) => g.page)).toEqual([""]);
  });

  it("sits in the template's place for a gallery, before the footer", () => {
    const { spec } = build(withPhotos());
    const home = spec.pages.find((p) => p.slug === "")!;
    const types = home.sections.map((s) => s.type);
    expect(types.at(-1)).toBe("footer");
    const body = types.slice(0, -1);
    expect(body).toEqual(orderSections(DEFAULT_TEMPLATE, "home", body));
  });

  it("leaves the reviews exactly as the person typed them, with photos beside them", () => {
    const proof = questionnaireAnswersSchema.parse(
      structuredClone(proofJson),
    ).proof!;
    const answers = edited(withPhotos(), (a) => {
      a.proof = { ...structuredClone(proof), photos: structuredClone(PHOTOS) };
    });
    const { spec } = build(answers);
    const items = spec.pages
      .flatMap((p) => p.sections)
      .flatMap((s) => (s.type === "testimonials" ? s.content.items : []));
    expect(items.map((i) => i.quote)).toEqual(
      proof.reviews!.map((r) => r.quote),
    );
    expect(galleries(spec)).toHaveLength(1);
  });

  it("keeps the photos in the answers stored with the site", () => {
    const { spec } = build(withPhotos());
    expect(spec.source.origin).toBe("questionnaire");
    if (spec.source.origin !== "questionnaire") return;
    expect(
      questionnaireAnswersSchema.parse(spec.source.questionnaireAnswers).proof
        ?.photos,
    ).toEqual(PHOTOS);
  });
});

describe("the AI never sees a photo", () => {
  it("leaves the address and the description out of the prompt and the request", () => {
    const answers = withPhotos();
    expect(JSON.stringify(promptAnswers(answers))).not.toMatch(
      /photo|media\.example|shop front/i,
    );
    const plan = planContent(answers);
    const sent =
      userPrompt(plan, answers) +
      JSON.stringify(
        buildRequest(plan, answers, { model: "m", maxTokens: 1000 }),
      );
    for (const secret of [
      ...PHOTOS.flatMap((p) => [p.url, p.alt]),
      "client-photo",
    ]) {
      expect(sent).not.toContain(secret);
    }
  });

  it("plans the same slots with and without photos", () => {
    const without = edited(withPhotos(), (a) => {
      delete a.proof;
    });
    expect(planContent(withPhotos()).slots).toEqual(planContent(without).slots);
  });
});
