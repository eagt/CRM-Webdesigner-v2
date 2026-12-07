/**
 * `fetch` for an AI service on this machine. Node's own `fetch` gives up after
 * five minutes without a reply, whatever the signal says, and a local model can
 * take longer. This uses `node:http`, where only the signal sets the limit.
 * It follows no redirect (a redirect could carry the key to another host).
 *
 * The modules are read with `process.getBuiltinModule`, not imported, because
 * `providers.ts` is also part of a browser bundle.
 */
export const localFetch = (async (
  input: string | URL,
  init: RequestInit = {},
): Promise<Response> => {
  const url = new URL(input);
  const { request } = process.getBuiltinModule(
    url.protocol === "https:" ? "node:https" : "node:http",
  );
  const signal = init.signal ?? undefined;
  return new Promise<Response>((resolve, reject) => {
    // `node:http` reports an abort as `AbortError`; the signal knows why.
    const fail = (error: unknown) =>
      reject(signal?.aborted ? signal.reason : error);
    const req = request(
      url,
      {
        method: init.method ?? "GET",
        headers: Object.fromEntries(new Headers(init.headers)),
        ...(signal ? { signal } : {}),
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.destroy();
          reject(new TypeError("The service answered with a redirect"));
          return;
        }
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("error", fail);
        res.on("end", () => {
          const headers = new Headers();
          for (const [name, value] of Object.entries(res.headers)) {
            if (value !== undefined) headers.set(name, String(value));
          }
          resolve(
            new Response(Buffer.concat(chunks).toString("utf8"), {
              status,
              headers,
            }),
          );
        });
      },
    );
    req.on("error", fail);
    req.end(typeof init.body === "string" ? init.body : undefined);
  });
}) as typeof fetch;
