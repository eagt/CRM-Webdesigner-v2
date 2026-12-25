"use client";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Toaster, toast } from "@/components/ui/toast";

export function FeedbackPreview() {
  return (
    <main id="main" className="flex max-w-xl flex-col gap-6 p-4">
      <h1>Feedback and Overlays Preview</h1>
      <Alert>
        <AlertTitle>Information</AlertTitle>
        <AlertDescription>Your details are ready.</AlertDescription>
      </Alert>
      <Alert variant="destructive">
        <AlertTitle>Attention</AlertTitle>
        <AlertDescription>Check your details.</AlertDescription>
      </Alert>
      <div className="flex flex-wrap gap-2">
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
            {variant}
          </Badge>
        ))}
      </div>
      <Badge variant="destructive" render={<a href="#main" />}>
        Review Issue
      </Badge>
      <div role="status" aria-label="Loading">
        <Skeleton className="h-6 w-40" />
      </div>
      <Dialog>
        <DialogTrigger render={<Button />}>Open Dialog</DialogTrigger>
        <DialogContent>
          <DialogTitle>Confirm action</DialogTitle>
          <DialogDescription>Check the details.</DialogDescription>
        </DialogContent>
      </Dialog>
      <Tooltip>
        <TooltipTrigger render={<Button variant="outline" />}>
          Help
        </TooltipTrigger>
        <TooltipContent>Helpful details</TooltipContent>
      </Tooltip>
      <Button
        onClick={() =>
          toast.success("Changes saved", {
            description: "Your changes are ready.",
            duration: Infinity,
          })
        }
      >
        Show Toast
      </Button>
      <Toaster />
    </main>
  );
}
