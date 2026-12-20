import { describe, expect, it } from "vitest";
import {
  buildMediaPath,
  isOrgPath,
  orgOfPath,
  orgPrefix,
  companyPrefix,
  isCompanyPath,
  publicUrl,
  safeStem,
} from "@/crm/media/paths";

const ORG = "00000000-0000-4000-8000-00000000000a";
const OTHER = "00000000-0000-4000-8000-00000000000b";
const COMPANY = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const UNIQUE = "3f2b8a10-5c1d-4e7a-9a52-0c3e6d1f7b99";

describe("orgPrefix", () => {
  it("builds org/<id>/ for a lower-case uuid", () => {
    expect(orgPrefix(ORG)).toBe(`org/${ORG}/`);
  });
  it.each(["", "abc", ORG.toUpperCase(), `${ORG}/..`, "../x"])(
    "refuses %j",
    (id) => expect(orgPrefix(id)).toBeNull(),
  );
});

describe("companyPrefix", () => {
  it("builds org/<org>/company/<company>/", () => {
    expect(companyPrefix(ORG, COMPANY)).toBe(`org/${ORG}/company/${COMPANY}/`);
  });
  it.each(["", "abc", COMPANY.toUpperCase(), `${COMPANY}/..`, "../x"])(
    "refuses the company %j",
    (id) => expect(companyPrefix(ORG, id)).toBeNull(),
  );
  it("refuses a bad organisation", () => {
    expect(companyPrefix("x", COMPANY)).toBeNull();
  });
});

describe("isCompanyPath", () => {
  const prefix = `org/${ORG}/company/${COMPANY}/`;
  it("accepts a file in the company's folder", () => {
    expect(isCompanyPath(ORG, COMPANY, `${prefix}${UNIQUE}/a.png`)).toBe(true);
  });
  it.each([
    ["another company", `org/${ORG}/company/${OTHER}/${UNIQUE}/a.png`],
    ["another organisation", `org/${OTHER}/company/${COMPANY}/${UNIQUE}/a.png`],
    ["an old name with no company", `org/${ORG}/${UNIQUE}/a.png`],
    ["the folder itself", prefix],
    ["a path that climbs out", `${prefix}../${OTHER}/a.png`],
  ])("refuses %s", (_label, path) => {
    expect(isCompanyPath(ORG, COMPANY, path)).toBe(false);
  });
});

describe("files stored under an older name", () => {
  const path = `org/${ORG}/${UNIQUE}/old.jpg`;
  it("are still valid names of their organisation", () => {
    expect(isOrgPath(ORG, path)).toBe(true);
  });
  it("keep the same public address", () => {
    expect(publicUrl("https://x.example", path)).toBe(
      `https://x.example/storage/v1/object/public/media/${path}`,
    );
  });
});

describe("buildMediaPath", () => {
  const base = {
    organisationId: ORG,
    companyId: COMPANY,
    fileName: "My Photo (1).JPG",
    contentType: "image/jpeg",
    unique: UNIQUE,
  };
  it("puts the file under its company's prefix", () => {
    const path = buildMediaPath(base);
    expect(path).toBe(`org/${ORG}/company/${COMPANY}/${UNIQUE}/my-photo-1.jpg`);
    expect(isOrgPath(ORG, path!)).toBe(true);
    expect(isOrgPath(OTHER, path!)).toBe(false);
  });
  it("names a smaller copy with its width", () => {
    expect(buildMediaPath({ ...base, width: 480 })).toBe(
      `org/${ORG}/company/${COMPANY}/${UNIQUE}/my-photo-1-480w.jpg`,
    );
  });
  it("takes the extension from the type, never from the file name", () => {
    expect(
      buildMediaPath({ ...base, fileName: "a.php", contentType: "image/png" }),
    ).toBe(`org/${ORG}/company/${COMPANY}/${UNIQUE}/a.png`);
  });
  it("cannot be steered out of the prefix by the file name", () => {
    for (const fileName of [
      "../../org/x/evil.jpg",
      "..",
      "a/b/c.jpg",
      "%2e%2e",
    ]) {
      const path = buildMediaPath({ ...base, fileName });
      expect(path).not.toBeNull();
      expect(orgOfPath(path!)).toBe(ORG);
      expect(path!.split("/")).toHaveLength(6);
    }
  });
  it("refuses an unknown type, a bad organisation or a bad unique value", () => {
    expect(
      buildMediaPath({ ...base, contentType: "image/svg+xml" }),
    ).toBeNull();
    expect(buildMediaPath({ ...base, organisationId: "x" })).toBeNull();
    expect(buildMediaPath({ ...base, companyId: "x" })).toBeNull();
    expect(buildMediaPath({ ...base, unique: "../" })).toBeNull();
  });
});

describe("orgOfPath", () => {
  it("reads the organisation of a valid name", () => {
    expect(orgOfPath(`org/${ORG}/a/b.png`)).toBe(ORG);
  });
  it.each([
    `org/${ORG}/`,
    `org/${ORG}`,
    `org/${ORG}/../org/${OTHER}/x.png`,
    `org/${ORG}/./x.png`,
    `org/${ORG}//x.png`,
    `org/${ORG.toUpperCase()}/x.png`,
    `/org/${ORG}/x.png`,
    `other/${ORG}/x.png`,
    `org/${ORG}/x y.png`,
    `org/${ORG}/x\\y.png`,
    `org/${ORG}/%2e%2e/x.png`,
    `org/${ORG}/${"a".repeat(500)}.png`,
  ])("refuses %j", (path) => expect(orgOfPath(path)).toBeNull());
});

describe("safeStem and publicUrl", () => {
  it("cleans a name", () => {
    expect(safeStem("Café  Menu!!.png")).toBe("cafe-menu");
    expect(safeStem("....png")).toBe("file");
    expect(safeStem("a".repeat(100)).length).toBe(40);
  });
  it("builds the public address", () => {
    expect(publicUrl("http://h/", "org/x")).toBe(
      "http://h/storage/v1/object/public/media/org/x",
    );
  });
});
