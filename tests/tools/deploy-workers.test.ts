import { afterEach, expect, it, vi } from "vitest";

vi.mock("../../e2e/support/e2e-stack", () => ({ localStack: () => null }));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("limits Vitest workers for the deploy check on this machine", async () => {
  vi.stubEnv("DEPLOY_CHECK", "1");
  vi.resetModules();
  const config = (await import("../../vitest.config")).default;
  expect(config.test?.maxWorkers).toBe(3);
});

it("runs browser checks one worker at a time during the deploy check", async () => {
  vi.stubEnv("DEPLOY_CHECK", "1");
  vi.resetModules();
  const config = (await import("../../playwright.config")).default;
  expect(config.workers).toBe(1);
});
