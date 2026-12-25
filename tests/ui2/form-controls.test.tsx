import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from "@/components/ui/select";
import { Field, FieldLabel, FieldError } from "@/components/ui/field";
import { expectNoA11yViolations } from "../helpers/axe";

afterEach(cleanup);

it("names form controls and retains their slots", async () => {
  const { container } = render(
    <div>
      <Label htmlFor="name">Name</Label>
      <Input id="name" />
      <Label htmlFor="notes">Notes</Label>
      <Textarea id="notes" />
      <Label htmlFor="agree">Agree</Label>
      <Checkbox id="agree" />
      <RadioGroup aria-label="Choice">
        <RadioGroupItem value="one" aria-label="One" />
      </RadioGroup>
      <Select>
        <SelectTrigger aria-label="Colour">
          <SelectValue placeholder="Choose" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="red">Red</SelectItem>
        </SelectContent>
      </Select>
      <Field>
        <FieldLabel htmlFor="error">Email</FieldLabel>
        <Input id="error" aria-invalid="true" aria-describedby="issue" />
        <FieldError id="issue">Required</FieldError>
      </Field>
    </div>,
  );
  for (const [name, slot] of [
    ["Name", "input"],
    ["Notes", "textarea"],
    ["Agree", "checkbox"],
    ["One", "radio"],
    ["Colour", "select-trigger"],
    ["Email", "input"],
  ])
    expect(screen.getByLabelText(name).dataset.slot).toBe(slot);
  expect(screen.getByText("Name").dataset.slot).toBe("label");
  expect(screen.getByText("Email").dataset.slot).toBe("field-label");
  expect(screen.getByText("Required").dataset.slot).toBe("field-error");
  await expectNoA11yViolations(container);
});

it("exposes disabled and invalid states and supports focus", async () => {
  const { container } = render(
    <div>
      <Label htmlFor="disabled">Disabled</Label>
      <Input id="disabled" disabled />
      <Label htmlFor="invalid">Invalid</Label>
      <Textarea id="invalid" aria-invalid="true" aria-describedby="problem" />
      <FieldError id="problem">Required</FieldError>
      <Label htmlFor="check">Check</Label>
      <Checkbox id="check" disabled />
      <RadioGroup aria-label="Options">
        <RadioGroupItem value="a" aria-label="A" disabled />
      </RadioGroup>
      <Select disabled>
        <SelectTrigger aria-label="Disabled select">
          <SelectValue placeholder="Choose" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">A</SelectItem>
        </SelectContent>
      </Select>
    </div>,
  );
  expect(screen.getByLabelText("Disabled").hasAttribute("disabled")).toBe(true);
  expect(screen.getByLabelText("Invalid").getAttribute("aria-invalid")).toBe(
    "true",
  );
  screen.getByLabelText("Invalid").focus();
  expect(document.activeElement).toBe(screen.getByLabelText("Invalid"));
  expect(
    screen.getByRole("checkbox").getAttribute("aria-disabled") === "true" ||
      screen.getByRole("checkbox").hasAttribute("disabled"),
  ).toBe(true);
  await expectNoA11yViolations(container);
});

it("renders Field orientations and select sizes with accessible states", async () => {
  const { container } = render(
    <div>
      {(["vertical", "horizontal", "responsive"] as const).map(
        (orientation) => (
          <Field
            key={orientation}
            orientation={orientation}
            aria-label={`${orientation} field`}
          >
            <FieldLabel htmlFor={orientation}>{orientation}</FieldLabel>
            <Input id={orientation} aria-invalid="true" />
          </Field>
        ),
      )}
      {(["sm", "default"] as const).map((size) => (
        <Select key={size}>
          <SelectTrigger
            size={size}
            aria-label={`${size} select`}
            aria-invalid="true"
          >
            <SelectValue placeholder="Choose" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="a">A</SelectItem>
          </SelectContent>
        </Select>
      ))}
    </div>,
  );
  for (const orientation of ["vertical", "horizontal", "responsive"]) {
    expect(
      screen.getByRole("group", { name: `${orientation} field` }).dataset
        .orientation,
    ).toBe(orientation);
    expect(screen.getByLabelText(orientation).dataset.slot).toBe("input");
  }
  for (const size of ["sm", "default"]) {
    expect(
      screen.getByRole("combobox", { name: `${size} select` }).dataset.size,
    ).toBe(size);
  }
  await expectNoA11yViolations(container);
});

it("exposes checked, invalid and disabled control states", async () => {
  const { container } = render(
    <div>
      <Label htmlFor="check-state">Accept</Label>
      <Checkbox id="check-state" aria-invalid="true" />
      <RadioGroup aria-label="Delivery" defaultValue="post">
        <RadioGroupItem aria-label="Post" value="post" aria-invalid="true" />
        <RadioGroupItem aria-label="Online" value="online" />
      </RadioGroup>
      <Label htmlFor="disabled-notes">Disabled notes</Label>
      <Textarea id="disabled-notes" disabled />
    </div>,
  );
  const check = screen.getByRole("checkbox", { name: "Accept" });
  expect(check.dataset.slot).toBe("checkbox");
  expect(check.getAttribute("aria-invalid")).toBe("true");
  fireEvent.click(check);
  expect(check.getAttribute("aria-checked")).toBe("true");
  const post = screen.getByRole("radio", { name: "Post" });
  expect(post.dataset.slot).toBe("radio");
  expect(post.getAttribute("aria-checked")).toBe("true");
  expect(
    screen.getByRole("radiogroup", { name: "Delivery" }).dataset.slot,
  ).toBe("radio-group");
  expect(screen.getByLabelText("Disabled notes").hasAttribute("disabled")).toBe(
    true,
  );
  await expectNoA11yViolations(container);
});

it("passes axe with each control in an error or disabled state", async () => {
  const { container } = render(
    <div>
      <Label htmlFor="bad-input">Bad input</Label>
      <Input id="bad-input" aria-invalid="true" />
      <Label htmlFor="bad-textarea">Bad textarea</Label>
      <Textarea id="bad-textarea" aria-invalid="true" />
      <Label htmlFor="bad-check">Bad check</Label>
      <Checkbox id="bad-check" aria-invalid="true" />
      <RadioGroup aria-label="Bad radio group" aria-invalid="true">
        <RadioGroupItem
          value="one"
          aria-label="Bad radio"
          aria-invalid="true"
        />
      </RadioGroup>
      <Select>
        <SelectTrigger aria-label="Bad select" aria-invalid="true">
          <SelectValue placeholder="Choose" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="one">One</SelectItem>
        </SelectContent>
      </Select>
      <Label htmlFor="off-input">Off input</Label>
      <Input id="off-input" disabled />
      <Label htmlFor="off-textarea">Off textarea</Label>
      <Textarea id="off-textarea" disabled />
      <Label htmlFor="off-check">Off check</Label>
      <Checkbox id="off-check" disabled />
      <RadioGroup aria-label="Off radio group" disabled>
        <RadioGroupItem value="one" aria-label="Off radio" />
      </RadioGroup>
      <Select disabled>
        <SelectTrigger aria-label="Off select">
          <SelectValue placeholder="Choose" />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="one">One</SelectItem>
        </SelectContent>
      </Select>
    </div>,
  );
  await expectNoA11yViolations(container);
});
