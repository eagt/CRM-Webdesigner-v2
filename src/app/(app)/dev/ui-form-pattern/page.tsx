import { notFound } from "next/navigation";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { FormPatternPreview } from "./preview";

export default function Page() {
  if (!devPreviewsEnabled()) notFound();
  return <FormPatternPreview />;
}
