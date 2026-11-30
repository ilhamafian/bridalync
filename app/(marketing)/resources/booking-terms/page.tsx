import type { Metadata } from "next";

import {
  BookingTermsGenerator,
  type ResourceViewer,
} from "@/components/resources/BookingTermsGenerator";
import { ResourceShell } from "@/components/resources/ResourceShell";
import { isOnboardingComplete } from "@/schemas/onboardingSchema";
import { getSessionUser } from "@/utils/auth/session";

export const metadata: Metadata = {
  title: "Booking terms | Bridalync",
  description:
    "Write booking terms for makeup and hijab styling. Copy them, download them, or save them to your Bridalync invoices.",
};

export const viewport = {
  themeColor: "#230b17",
};

export default async function BookingTermsPage() {
  const user = await getSessionUser();
  const viewer: ResourceViewer = !user
    ? "signed-out"
    : isOnboardingComplete(user.onboarding)
      ? "ready"
      : "onboarding";

  return (
    <ResourceShell>
      <BookingTermsGenerator viewer={viewer} />
    </ResourceShell>
  );
}
