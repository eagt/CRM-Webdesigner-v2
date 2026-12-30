import { describe, expect, it } from "vitest";
import { orgStorageUsage } from "@/crm/media/uploads";

// X.3c: the organisation's 1 GB is counted over both layouts: files under a
// company, and files stored before files had a company in their name.

const ORG = "00000000-0000-4000-8000-00000000000a";
const A = "7c9e6679-7425-40de-944b-e07fc1f90ae7";
const B = "8d0f7780-8536-41ef-a55c-f18fd2f91bf8";

function fakeDb(files: Record<string, number>) {
  return {
    storage: {
      from: () => ({
        list: async (
          folder: string,
          { limit = 100, offset = 0 }: { limit?: number; offset?: number },
        ) => {
          const entries = new Map<
            string,
            { name: string; id: string | null; metadata: object | null }
          >();
          for (const [path, size] of Object.entries(files)) {
            if (!path.startsWith(`${folder}/`)) continue;
            const rest = path.slice(folder.length + 1).split("/");
            const name = rest[0]!;
            entries.set(
              name,
              rest.length === 1
                ? { name, id: path, metadata: { size } }
                : { name, id: null, metadata: null },
            );
          }
          return {
            data: [...entries.values()].slice(offset, offset + limit),
            error: null,
          };
        },
      }),
    },
  } as unknown as Parameters<typeof orgStorageUsage>[0];
}

describe("orgStorageUsage", () => {
  it("counts files stored before X.3c", async () => {
    expect(
      await orgStorageUsage(fakeDb({ [`org/${ORG}/u1/a.png`]: 7 }), ORG),
    ).toBe(7);
  });

  it("counts the files of every company, with the older ones", async () => {
    const db = fakeDb({
      [`org/${ORG}/u1/a.png`]: 7,
      [`org/${ORG}/company/${A}/u2/b.png`]: 11,
      [`org/${ORG}/company/${A}/u2/b-480w.webp`]: 13,
      [`org/${ORG}/company/${B}/u3/font.woff2`]: 17,
    });
    expect(await orgStorageUsage(db, ORG)).toBe(48);
  });

  it("counts a client's logo, one folder deeper (X.32)", async () => {
    const db = fakeDb({
      [`org/${ORG}/company/${A}/client-logo/1/logo.png`]: 5,
      [`org/${ORG}/company/${A}/client-logo/1/icon.png`]: 3,
    });
    expect(await orgStorageUsage(db, ORG)).toBe(8);
  });

  it("reads a folder with more than one page of entries", async () => {
    const files: Record<string, number> = {};
    for (let i = 0; i < 230; i++)
      files[`org/${ORG}/company/${A}/u${i}/a.png`] = 1;
    expect(await orgStorageUsage(fakeDb(files), ORG)).toBe(230);
  });
});
