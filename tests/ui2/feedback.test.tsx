import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Alert, AlertTitle, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { expectNoA11yViolations } from "../helpers/axe";

afterEach(cleanup);

it("renders alert and badge variants and a loading placeholder with slots", async () => {
  const { container } = render(
    <main>
      {(["default", "destructive"] as const).map((variant) => (
        <Alert key={variant} variant={variant}>
          <AlertTitle>{variant} alert</AlertTitle>
          <AlertDescription>Details</AlertDescription>
        </Alert>
      ))}
      {(
        [
          "default",
          "secondary",
          "destructive",
          "outline",
          "ghost",
          "link",
        ] as const
      ).map((variant) => (
        <Badge key={variant} variant={variant}>
          {variant} badge
        </Badge>
      ))}
      <Skeleton role="status" aria-label="Loading" />
    </main>,
  );
  expect(screen.getAllByRole("alert")).toHaveLength(2);
  expect(screen.getByText("default alert").dataset.slot).toBe("alert-title");
  expect(screen.getAllByText("Details")[0].dataset.slot).toBe(
    "alert-description",
  );
  expect(screen.getByText("destructive badge").dataset.slot).toBe("badge");
  expect(screen.getByLabelText("Loading").dataset.slot).toBe("skeleton");
  await expectNoA11yViolations(container);
});
