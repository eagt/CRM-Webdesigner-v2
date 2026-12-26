import { notFound } from "next/navigation";
import { devPreviewsEnabled } from "@/app/dev-previews";
import { NavigationPreview } from "./preview";

export default function Page() {
  if (!devPreviewsEnabled()) notFound();
  return <NavigationPreview />;
}
