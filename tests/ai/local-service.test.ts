import { createServer, type RequestListener, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  AiGenerationError,
  ClaudeApiError,
  createOpenAiCompatibleClient,
  generateContent,
  LOCAL_TIMEOUT_MS,
  localFetch,
  type ClaudeClient,
  type ClaudeMessageParams,
} from "@/ai";
import { bakery, noSleep } from "./helpers";

// A model on this machine is slow: it gets ten minutes, and a request that ran
// out of time is not sent again (it would start from nothing).

const LOCAL = "http://localhost:11434/v1";
const REMOTE = "https://llm.example.test/v1";

const params: ClaudeMessageParams = {
  model: "some-model",
  max_tokens: 200,
  messages: [{ role: "user", content: "Write it." }],
};

const timingOut = (async () => {
  throw Object.assign(new Error("t"), { name: "TimeoutError" });
}) as unknown as typeof fetch;

const failureOf = async (client: ClaudeClient) =>
  (await client.messages
    .create(params)
    .catch((e: unknown) => e)) as ClaudeApiError;

let server: Server | undefined;
afterEach(() => {
  server?.closeAllConnections();
  server?.close();
  server = undefined;
  vi.restoreAllMocks();
});

async function listen(handler: RequestListener): Promise<string> {
  server = createServer(handler);
  await new Promise<void>((done) => server?.listen(0, "127.0.0.1", done));
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

describe("the time a service gets", () => {
  it.each([
    [LOCAL, 600_000],
    [REMOTE, 60_000],
  ])("%s waits %i ms", async (baseUrl, ms) => {
    const timeout = vi.spyOn(AbortSignal, "timeout");
    await failureOf(
      createOpenAiCompatibleClient({ baseUrl, fetch: timingOut }),
    );
    expect(timeout).toHaveBeenCalledWith(ms);
    expect(LOCAL_TIMEOUT_MS).toBe(600_000);
  });

  it.each([
    [LOCAL, false],
    [REMOTE, true],
  ])("a timeout at %s is retryable: %s", async (baseUrl, retryable) => {
    const error = await failureOf(
      createOpenAiCompatibleClient({ baseUrl, fetch: timingOut }),
    );
    expect(error.kind).toBe("timeout");
    expect(error.retryable).toBe(retryable);
  });

  it("asks a local model once, and says it was a timeout", async () => {
    const fetchMock = vi.fn(timingOut);
    const error = await generateContent({
      client: createOpenAiCompatibleClient({
        baseUrl: LOCAL,
        fetch: fetchMock,
      }),
      model: "some-model",
      answers: bakery(),
      sleep: noSleep,
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AiGenerationError);
    expect((error as AiGenerationError).code).toBe("timeout");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

// Node's own fetch gives up after five minutes without a reply, whatever the
// signal says, so a local service is called with node:http.
describe("localFetch", () => {
  it("posts the body and headers and returns the reply", async () => {
    const url = await listen((req, res) => {
      let body = "";
      req.on("data", (chunk) => (body += chunk));
      req.on("end", () => {
        res.writeHead(429, { "retry-after": "3" });
        res.end(
          JSON.stringify({
            method: req.method,
            type: req.headers["content-type"],
            body,
          }),
        );
      });
    });
    const reply = await localFetch(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "héllo",
    });
    expect(reply.status).toBe(429);
    expect(reply.headers.get("retry-after")).toBe("3");
    expect(await reply.json()).toEqual({
      method: "POST",
      type: "application/json",
      body: "héllo",
    });
  });

  it("refuses a redirect", async () => {
    const url = await listen((_req, res) => {
      res.writeHead(307, { location: "https://elsewhere.example.test" });
      res.end();
    });
    await expect(localFetch(url, { method: "POST" })).rejects.toThrow(
      /redirect/i,
    );
  });

  it("stops with a TimeoutError when the signal's time is up", async () => {
    const url = await listen(() => {});
    await expect(
      localFetch(url, { method: "POST", signal: AbortSignal.timeout(50) }),
    ).rejects.toMatchObject({ name: "TimeoutError" });
  });

  it("is what a local service is called with", async () => {
    const url = await listen((_req, res) => res.end("<html>"));
    const spy = vi.spyOn(globalThis, "fetch");
    const error = await failureOf(
      createOpenAiCompatibleClient({ baseUrl: url }),
    );
    expect(error.kind).toBe("invalid_response");
    expect(spy).not.toHaveBeenCalled();
  });
});
