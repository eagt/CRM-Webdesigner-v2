import { describe, expect, it, vi } from "vitest";
import {
  ICON_SIZE,
  LOGO_MAX_BYTES,
  uploadLogo,
  type LogoHost,
} from "@/crm/questionnaire/logo";

// P3.14: the steps of uploading a logo, with no interface in them. The host
// is a fake: the real one needs a browser (canvas) and the e2e test runs it.

const file = (name: string, type: string, size = 1000) =>
  new File([new Uint8Array(size)], name, { type });

function host(overrides: Partial<LogoHost> = {}) {
  const sent: { url: string; name: string }[] = [];
  const prepare = vi.fn(async (request: { files: { name: string }[] }) => ({
    ok: true as const,
    limitBytes: 50 * 1024 * 1024,
    uploads: request.files.map((f, i) => ({
      path: `org/x/u/${i}`,
      signedUrl: `https://sign.example/${i}`,
      publicUrl: `https://files.example/${f.name}`,
    })),
  }));
  const fake: LogoHost = {
    prepare: prepare as unknown as LogoHost["prepare"],
    send: async (url, blob) => {
      sent.push({ url, name: (blob as File).name });
      return { ok: true };
    },
    readImage: async () => ({ width: 640, height: 200 }),
    makeIcon: async () => file("icon.png", "image/png", 300),
    ...overrides,
  };
  return { fake, prepare, sent };
}

describe("uploadLogo", () => {
  it("sends the picture and its small copy, and says where both are", async () => {
    const { fake, prepare, sent } = host();
    const result = await uploadLogo(fake, file("My Logo.png", "image/png"));
    expect(result).toEqual({
      ok: true,
      logo: {
        url: "https://files.example/My Logo.png",
        width: 640,
        height: 200,
        icon: {
          url: "https://files.example/icon.png",
          width: ICON_SIZE,
          height: ICON_SIZE,
        },
      },
    });
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(prepare.mock.calls[0]?.[0]).toMatchObject({
      kind: "image",
      files: [
        { name: "My Logo.png", type: "image/png", size: 1000 },
        { name: "icon.png", type: "image/png", size: 300 },
      ],
    });
    expect(sent.map((s) => s.name)).toEqual(["My Logo.png", "icon.png"]);
  });

  it("sends only the picture when no small copy can be made", async () => {
    const { fake, prepare } = host({ makeIcon: async () => null });
    const result = await uploadLogo(fake, file("logo.webp", "image/webp"));
    expect(result.ok && result.logo).toEqual({
      url: "https://files.example/logo.webp",
      width: 640,
      height: 200,
    });
    expect(prepare.mock.calls[0]?.[0].files).toHaveLength(1);
  });

  it("accepts PNG, JPEG and WebP, and refuses everything else before sending anything", async () => {
    for (const type of ["image/png", "image/jpeg", "image/webp"]) {
      const { fake } = host();
      expect((await uploadLogo(fake, file("a", type))).ok, type).toBe(true);
    }
    for (const type of [
      "image/svg+xml",
      "image/gif",
      "application/pdf",
      "video/mp4",
      "",
    ]) {
      const { fake, prepare } = host();
      expect(await uploadLogo(fake, file("a", type)), type).toEqual({
        ok: false,
        reason: "type",
      });
      expect(prepare).not.toHaveBeenCalled();
    }
  });

  it("refuses an empty file and one over the limit", async () => {
    const { fake, prepare } = host();
    expect(await uploadLogo(fake, file("a.png", "image/png", 0))).toEqual({
      ok: false,
      reason: "empty",
    });
    expect(
      await uploadLogo(fake, file("a.png", "image/png", LOGO_MAX_BYTES + 1)),
    ).toEqual({ ok: false, reason: "too-large", limitBytes: LOGO_MAX_BYTES });
    expect(
      (await uploadLogo(fake, file("a.png", "image/png", LOGO_MAX_BYTES))).ok,
    ).toBe(true);
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it("says unreadable when the picture cannot be opened, and sends nothing", async () => {
    const { fake, prepare } = host({
      readImage: async () => {
        throw new Error("bad");
      },
    });
    expect(await uploadLogo(fake, file("a.png", "image/png"))).toEqual({
      ok: false,
      reason: "unreadable",
    });
    expect(prepare).not.toHaveBeenCalled();
  });

  it("says unreadable for a picture with no size", async () => {
    const { fake } = host({ readImage: async () => ({ width: 0, height: 0 }) });
    expect(await uploadLogo(fake, file("a.png", "image/png"))).toEqual({
      ok: false,
      reason: "unreadable",
    });
  });

  it("passes on why the server said no", async () => {
    for (const reason of ["storage-full", "signed-out", "failed", "invalid"]) {
      const { fake } = host({
        prepare: async () => ({ ok: false, reason }) as never,
      });
      expect(await uploadLogo(fake, file("a.png", "image/png"))).toEqual({
        ok: false,
        reason,
      });
    }
  });

  it("says failed when a file cannot be sent, or the host throws", async () => {
    const { fake } = host({ send: async () => ({ ok: false }) });
    expect(await uploadLogo(fake, file("a.png", "image/png"))).toEqual({
      ok: false,
      reason: "failed",
    });
    const throwing = host({
      send: async () => {
        throw new Error("network");
      },
    });
    expect(await uploadLogo(throwing.fake, file("a.png", "image/png"))).toEqual(
      {
        ok: false,
        reason: "failed",
      },
    );
  });
});

// X.32: after the files are sent the server reads them back; a refusal is
// shown in words and nothing is kept.
describe("uploadLogo with the read-back", () => {
  it("asks the server to read back both files, by their paths, after sending", async () => {
    const order: string[] = [];
    const verify = vi.fn(async (paths: string[]) => {
      order.push(`verify:${paths.join(",")}`);
      return { ok: true as const };
    });
    const { fake } = host({
      verify,
      send: async (url) => {
        order.push(`send:${url}`);
        return { ok: true };
      },
    });
    const result = await uploadLogo(fake, file("a.png", "image/png"));
    expect(result.ok).toBe(true);
    expect(order).toEqual([
      "send:https://sign.example/0",
      "send:https://sign.example/1",
      "verify:org/x/u/0,org/x/u/1",
    ]);
  });

  it.each([
    ["content", "content"],
    ["too-large", "too-large"],
    ["invalid", "invalid"],
    ["failed", "failed"],
    ["signed-out", "signed-out"],
  ] as const)(
    "says %s when the read-back refuses",
    async (reason, expected) => {
      const { fake } = host({
        verify: async () => ({
          ok: false as const,
          reason,
          ...(reason === "too-large" ? { limitBytes: 5 } : {}),
        }),
      });
      expect(await uploadLogo(fake, file("a.png", "image/png"))).toEqual({
        ok: false,
        reason: expected,
        ...(reason === "too-large" ? { limitBytes: 5 } : {}),
      });
    },
  );

  it("says failed when the read-back throws", async () => {
    const { fake } = host({
      verify: async () => {
        throw new Error("network");
      },
    });
    expect(await uploadLogo(fake, file("a.png", "image/png"))).toEqual({
      ok: false,
      reason: "failed",
    });
  });

  it("passes on that the logo was tried too often", async () => {
    const { fake } = host({
      prepare: async () => ({ ok: false, reason: "limit" }) as never,
    });
    expect(await uploadLogo(fake, file("a.png", "image/png"))).toEqual({
      ok: false,
      reason: "limit",
    });
  });
});
