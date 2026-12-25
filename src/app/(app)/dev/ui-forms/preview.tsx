"use client";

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
import {
  Field,
  FieldError,
  FieldLabel,
  FieldSet,
  FieldLegend,
  FieldDescription,
} from "@/components/ui/field";

export function FormsPreview() {
  return (
    <main id="main" className="flex max-w-xl flex-col gap-6 p-4">
      <h1>Form Controls Preview</h1>
      <Field>
        <FieldLabel htmlFor="name">Name</FieldLabel>
        <Input id="name" placeholder="Enter your name" />
        <FieldDescription>Your full name.</FieldDescription>
      </Field>
      <Field>
        <FieldLabel htmlFor="notes">Notes</FieldLabel>
        <Textarea id="notes" placeholder="Add notes" />
      </Field>
      <Field data-invalid="true">
        <FieldLabel htmlFor="email">Email</FieldLabel>
        <Input
          id="email"
          aria-invalid="true"
          aria-describedby="email-error"
          placeholder="Enter email"
        />
        <FieldError id="email-error">Enter a valid email.</FieldError>
      </Field>
      <Field>
        <FieldLabel htmlFor="disabled">Disabled input</FieldLabel>
        <Input id="disabled" disabled value="Unavailable" />
      </Field>
      <div className="flex items-center gap-3">
        <Checkbox id="agree" />
        <Label htmlFor="agree">Agree to terms</Label>
      </div>
      <div className="flex items-center gap-3">
        <Checkbox id="disabled-check" disabled />
        <Label htmlFor="disabled-check">Disabled checkbox</Label>
      </div>
      <FieldSet>
        <FieldLegend>Contact method</FieldLegend>
        <RadioGroup defaultValue="email">
          <div className="flex items-center gap-3">
            <RadioGroupItem id="radio-email" value="email" />
            <Label htmlFor="radio-email">Email</Label>
          </div>
          <div className="flex items-center gap-3">
            <RadioGroupItem id="radio-phone" value="phone" />
            <Label htmlFor="radio-phone">Phone</Label>
          </div>
          <div className="flex items-center gap-3">
            <RadioGroupItem id="radio-disabled" value="disabled" disabled />
            <Label htmlFor="radio-disabled">Unavailable</Label>
          </div>
        </RadioGroup>
      </FieldSet>
      <Field>
        <FieldLabel htmlFor="colour">Colour</FieldLabel>
        <Select>
          <SelectTrigger id="colour">
            <SelectValue placeholder="Choose a colour" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="red">Red</SelectItem>
            <SelectItem value="blue">Blue</SelectItem>
          </SelectContent>
        </Select>
      </Field>
      <Field>
        <FieldLabel htmlFor="disabled-select">Disabled select</FieldLabel>
        <Select disabled>
          <SelectTrigger id="disabled-select">
            <SelectValue placeholder="Unavailable" />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="red">Red</SelectItem>
          </SelectContent>
        </Select>
      </Field>
    </main>
  );
}
