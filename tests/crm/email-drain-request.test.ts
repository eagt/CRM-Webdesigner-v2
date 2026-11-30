import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ drain: vi.fn() }));
vi.mock("@/crm/email/outbox", () => ({ drainOutbox: mocks.drain }));

import { handleDrainRequest } from "@/crm/email/drain-request";
import { POST } from "@/app/api/email/drain/route";
import * as route from "@/app/api/email/drain/route";

const SECRET = "s3cret-value-for-tests-0123456789";
const ENV = {
  OUTBOX_DRAIN_SECRET: SECRET,
  EMAIL_PROVIDER: "smtp",
  SMTP_HOST: "smtp.example.test",
  SMTP_PORT: "587",
  SMTP_USER: "user",
  SMTP_PASS: "pass-never-returned",
};
const db = { fake: true };
const deps = (env: Record<string, string | undefined> = ENV) => ({
  env,
  createDb: () => db as never,
});
const post = (auth?: string) =>
  new Request("http://app.test/api/email/drain", {
    method: "POST",
    headers: auth === undefined ? {} : { authorization: auth },
  });

beforeEach(() => {
  vi.clearAllMocks();
  mocks.drain.mockResolvedValue({ sent: 2, retry: 1, failed: 0 });
});

describe("drain route (P6.5c)", () => {
  it.each([
    ["no header", undefined],
    ["empty header", ""],
    ["empty bearer", "Bearer "],
    ["wrong secret", "Bearer nope"],
    ["wrong scheme", `Basic ${SECRET}`],
    ["secret without scheme", SECRET],
    ["longer than the secret", `Bearer ${SECRET}x`],
  ])("refuses %s with a bare 401", async (_name, auth) => {
    const res = await handleDrainRequest(post(auth), deps());
    expect(res.status).toBe(401);
    expect(await res.text()).toBe("");
    expect(mocks.drain).not.toHaveBeenCalled();
  });

  it("refuses everything when the server has no secret, even an empty one", async () => {
    for (const secret of [undefined, ""]) {
      const env = { ...ENV, OUTBOX_DRAIN_SECRET: secret };
      for (const auth of [undefined, "Bearer ", "Bearer anything"]) {
        const res = await handleDrainRequest(post(auth), deps(env));
        expect(res.status).toBe(401);
      }
    }
    expect(mocks.drain).not.toHaveBeenCalled();
  });

  it("drains once with a valid secret and returns only the counts", async () => {
    const res = await handleDrainRequest(post(`Bearer ${SECRET}`), deps());
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toEqual({ sent: 2, retry: 1, failed: 0 });
    expect(mocks.drain).toHaveBeenCalledTimes(1);
    expect(mocks.drain.mock.calls[0]![0]).toBe(db);
  });

  it("answers off, without draining, when EMAIL_PROVIDER is empty", async () => {
    const res = await handleDrainRequest(
      post(`Bearer ${SECRET}`),
      deps({ ...ENV, EMAIL_PROVIDER: "" }),
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "off" });
    expect(mocks.drain).not.toHaveBeenCalled();
  });

  it("answers off when the provider settings are invalid", async () => {
    const res = await handleDrainRequest(
      post(`Bearer ${SECRET}`),
      deps({ ...ENV, SMTP_HOST: "" }),
    );
    expect(await res.json()).toEqual({ status: "off" });
    expect(mocks.drain).not.toHaveBeenCalled();
  });

  it("never returns a secret or the raw error when draining throws", async () => {
    mocks.drain.mockRejectedValue(
      new Error(`boom ${SECRET} ${ENV.SMTP_PASS} person@example.com`),
    );
    const res = await handleDrainRequest(post(`Bearer ${SECRET}`), deps());
    const text = await res.text();
    expect(res.status).toBe(500);
    expect(text).toBe('{"status":"error"}');
    for (const leak of [SECRET, ENV.SMTP_PASS, "person@example.com", "boom"]) {
      expect(text).not.toContain(leak);
    }
  });

  it("answers an error, not a drain, when the server client is missing", async () => {
    const res = await handleDrainRequest(post(`Bearer ${SECRET}`), {
      env: ENV,
      createDb: () => null,
    });
    expect(res.status).toBe(500);
    expect(mocks.drain).not.toHaveBeenCalled();
  });

  it("the route exports POST only", () => {
    const methods = Object.keys(route).filter((k) =>
      ["GET", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"].includes(k),
    );
    expect(methods).toEqual([]);
    expect(typeof POST).toBe("function");
  });
});
