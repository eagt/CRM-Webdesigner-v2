// X.2: Next.js calls this once per server start (`register`) and on every
// request error it catches (`onRequestError`). Only the route and the error
// go to monitoring: no headers, cookies or body.
import { reportError } from "@/monitoring";

type RequestInfo = { path: string; method: string; headers: unknown };
type ErrorInfo = {
  routerKind: string;
  routePath: string;
  routeType: string;
};

export async function onRequestError(
  error: unknown,
  request: RequestInfo,
  context: ErrorInfo,
) {
  const digest =
    typeof (error as { digest?: unknown })?.digest === "string"
      ? (error as { digest: string }).digest
      : undefined;
  await reportError(error, {
    where: `${context.routeType}:${context.routePath}`,
    path: request.path,
    ...(digest ? { digest } : {}),
  });
}
