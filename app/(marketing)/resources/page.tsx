import type { Metadata } from "next";
import Link from "next/link";

import { ResourceShell } from "@/components/resources/ResourceShell";

export const metadata: Metadata = {
  title: "Resource Center | Bridalync",
  description:
    "Practical tools for glam teams. Write booking terms, then use them with clients on Bridalync.",
};

export const viewport = {
  themeColor: "#230b17",
};

export default function ResourceCenterPage() {
  return (
    <ResourceShell>
      <div className="mx-auto max-w-6xl">
        <h1 className="font-serif text-4xl tracking-tight text-white md:text-5xl">
          Resource Center
        </h1>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-zinc-300">
          Practical tools for glam teams. Bridalync shows these terms to
          clients before they confirm a booking.
        </p>
        <Link
          href="/resources/booking-terms"
          className="mt-8 block max-w-xl rounded-2xl border border-white/10 bg-white/5 p-5 transition-colors hover:bg-white/10"
        >
          <h2 className="font-serif text-2xl text-white">Booking terms</h2>
          <p className="mt-2 text-sm leading-relaxed text-zinc-300">
            Write terms for makeup and hijab bookings. Copy them, download
            them, or save them onto your Bridalync invoices.
          </p>
        </Link>
      </div>
    </ResourceShell>
  );
}
