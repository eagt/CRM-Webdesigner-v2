import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EditAnswersScreen } from "@/crm/edit-answers/EditAnswersScreen";
import { logoHostFor } from "@/crm/questionnaire/logo-browser";
import { questionnaireAnswersSchema } from "@/spec";
import bakery from "../fixtures/questionnaire/bakery.json";

// P3.14: the screens give the form a way to upload a logo only when the page
// hands them the server step that prepares an upload (like `generate`).

const answers = () => questionnaireAnswersSchema.parse(bakery);
const SITE = "6f1f4c0e-2b1d-4c53-9d1e-0a1b2c3d4e5f";

describe("logoHostFor", () => {
  it("is null without a way to prepare uploads", () => {
    expect(logoHostFor(undefined)).toBeNull();
  });

  it("is a host that asks the server where files go", async () => {
    const prepare = vi.fn(async () => ({
      ok: false as const,
      reason: "signed-out" as const,
    }));
    const host = logoHostFor(prepare)!;
    expect(typeof host.send).toBe("function");
    expect(typeof host.readImage).toBe("function");
    expect(typeof host.makeIcon).toBe("function");
    await host.prepare({
      kind: "image",
      files: [{ name: "a.png", size: 1, type: "image/png" }],
    });
    expect(prepare).toHaveBeenCalledTimes(1);
  });

  it("passes the read-back on to the host (X.32)", async () => {
    const prepare = vi.fn(async () => ({
      ok: false as const,
      reason: "signed-out" as const,
    }));
    const verify = vi.fn(async () => ({ ok: true as const }));
    const host = logoHostFor(prepare, verify);
    await host?.verify?.(["a/b.png"]);
    expect(verify).toHaveBeenCalledWith({ paths: ["a/b.png"] });
    expect(logoHostFor(prepare)?.verify).toBeUndefined();
  });
});

describe("the edit-answers screen", () => {
  const toBrand = (withUpload: boolean) => {
    render(
      <EditAnswersScreen
        siteId={SITE}
        version={1}
        answers={answers()}
        {...(withUpload
          ? {
              prepareUpload: vi.fn(async () => ({
                ok: false as const,
                reason: "signed-out" as const,
              })),
            }
          : {})}
      />,
    );
    // Saved answers: every step can be opened at once.
    fireEvent.click(screen.getByRole("button", { name: /Brand Style/ }));
  };

  it("offers Upload Logo when it can prepare uploads", async () => {
    toBrand(true);
    await act(async () => undefined);
    expect(screen.getByRole("button", { name: "Upload Logo" })).toBeTruthy();
  });

  it("says uploading is not available when it cannot", async () => {
    toBrand(false);
    await act(async () => undefined);
    expect(screen.queryByRole("button", { name: "Upload Logo" })).toBeNull();
    expect(screen.getByText(/Uploading is not available here/)).toBeTruthy();
  });
});
