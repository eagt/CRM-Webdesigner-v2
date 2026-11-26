import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/types/database.types";

/** What a query resolves to: the `{ data, error }` pair supabase-js returns. */
export interface FakeResponse {
  data: unknown;
  error: { code?: string; message: string } | null;
}

/** One call the code under test made: the table (or rpc name) and each chained method. */
export interface FakeCall {
  /** `from("sites")` is `"sites"`; `rpc("create_site", ...)` is `"rpc:create_site"`. */
  target: string;
  /** Chained methods in order, e.g. `["select", "eq", "maybeSingle"]`, with their arguments. */
  ops: { method: string; args: unknown[] }[];
}

/** The arguments of the first call to `method` in `call`. */
export function argsOf(call: FakeCall, method: string): unknown[] {
  const op = call.ops.find((o) => o.method === method);
  if (!op) throw new Error(`No ${method}() call on ${call.target}`);
  return op.args;
}

/**
 * A stand-in for the Supabase client in unit tests, so the repository's
 * validation and error mapping run without a database.
 *
 * Responses are scripted per target, in the order the code makes its queries:
 * `{ sites: [first, second], "rpc:create_site": [only] }`. Every chained method
 * (`select`, `eq`, `order`, `insert`, `maybeSingle`...) is recorded in
 * `calls` and returns the same builder; awaiting the builder resolves with the
 * next scripted response. A query with no scripted response fails the test, so
 * a query the test did not expect cannot slip through.
 */
export function fakeSupabase(script: Record<string, FakeResponse[]>) {
  const queues = new Map(
    Object.entries(script).map(([target, responses]) => [
      target,
      [...responses],
    ]),
  );
  const calls: FakeCall[] = [];

  const next = (target: string): FakeResponse => {
    const response = queues.get(target)?.shift();
    if (!response) {
      throw new Error(`Unexpected query on ${target}: nothing scripted`);
    }
    return response;
  };

  function builder(call: FakeCall) {
    const proxy: object = new Proxy(
      {},
      {
        get(_, method: string) {
          if (method === "then") {
            // Awaiting the builder runs the query.
            return (
              resolve: (value: FakeResponse) => void,
              reject: (reason: unknown) => void,
            ) => {
              try {
                resolve(next(call.target));
              } catch (error) {
                reject(error);
              }
            };
          }
          return (...args: unknown[]) => {
            call.ops.push({ method, args });
            return proxy;
          };
        },
      },
    );
    return proxy;
  }

  const db = {
    from(table: string) {
      const call: FakeCall = { target: table, ops: [] };
      calls.push(call);
      return builder(call);
    },
    rpc(name: string, args: unknown) {
      const call: FakeCall = {
        target: `rpc:${name}`,
        ops: [{ method: "rpc", args: [args] }],
      };
      calls.push(call);
      return builder(call);
    },
  };

  return {
    db: db as unknown as SupabaseClient<Database>,
    calls,
    /** Scripted responses nobody asked for (a query the code did not make). */
    unused: () => [...queues].filter(([, q]) => q.length > 0).map(([t]) => t),
  };
}
