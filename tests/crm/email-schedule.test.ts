import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  after: vi.fn(),
  notify: vi.fn(),
  client: vi.fn(),
}));
vi.mock("next/server", () => ({ after: mocks.after }));
vi.mock("@/crm/email/notify", () => ({ notify: mocks.notify }));
vi.mock("@/crm/auth/service-client", () => ({
  createServiceClient: mocks.client,
}));

import { notifyAfterResponse } from "@/crm/email/schedule";

beforeEach(() => {
  vi.clearAllMocks();
  mocks.client.mockReturnValue({ db: true });
  mocks.notify.mockResolvedValue({ status: "queued" });
});

describe("notifyAfterResponse (P6.5)", () => {
  it("hands the work to `after` and does not run it inside the request", () => {
    mocks.after.mockImplementation(() => undefined);
    notifyAfterResponse({ type: "comment", id: "c1" });
    expect(mocks.after).toHaveBeenCalledOnce();
    expect(mocks.notify).not.toHaveBeenCalled();
  });

  it("runs the work when `after` is called", async () => {
    mocks.after.mockImplementation((run: () => Promise<void>) => run());
    notifyAfterResponse({ type: "review_event", id: "e1" });
    await vi.waitFor(() =>
      expect(mocks.notify).toHaveBeenCalledWith(
        { db: true },
        { type: "review_event", id: "e1" },
      ),
    );
  });

  it("outside a request it still runs, and never throws", async () => {
    mocks.after.mockImplementation(() => {
      throw new Error("outside a request scope");
    });
    expect(() =>
      notifyAfterResponse({ type: "comment", id: "c2" }),
    ).not.toThrow();
    await vi.waitFor(() => expect(mocks.notify).toHaveBeenCalled());
  });

  it("does nothing without a server client, and a failing send is swallowed", async () => {
    mocks.after.mockImplementation((run: () => Promise<void>) => run());
    mocks.client.mockReturnValue(null);
    notifyAfterResponse({ type: "comment", id: "c3" });
    expect(mocks.notify).not.toHaveBeenCalled();
    mocks.client.mockReturnValue({ db: true });
    mocks.notify.mockRejectedValue(new Error("boom"));
    mocks.after.mockImplementation(() => {
      throw new Error("outside");
    });
    expect(() =>
      notifyAfterResponse({ type: "comment", id: "c4" }),
    ).not.toThrow();
    await new Promise((r) => setTimeout(r, 10));
  });
});
