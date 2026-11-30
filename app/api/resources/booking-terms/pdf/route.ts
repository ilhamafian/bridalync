import { NextResponse } from "next/server";
import { z } from "zod";

import { generateBookingTermsPdf } from "@/utils/resources/bookingTermsPdf";

export const runtime = "nodejs";

const documentSchema = z.object({
  title: z.string().trim().min(1).max(200),
  businessName: z.string().trim().min(1).max(120),
  registration: z.string().trim().max(60).nullable(),
  intro: z.string().trim().min(1).max(2000),
  clauses: z
    .array(
      z.object({
        title: z.string().trim().min(1).max(200),
        paragraphs: z.array(z.string().trim().min(1).max(2000)).min(1).max(12),
      })
    )
    .min(1)
    .max(20),
  logoPngBase64: z.string().max(1_200_000).nullable(),
});

function logoBuffer(value: string | null): Buffer | null {
  if (!value) return null;
  const cleaned = value.replace(/^data:image\/png;base64,/, "");
  if (!/^[A-Za-z0-9+/=\s]+$/.test(cleaned)) return null;
  const buffer = Buffer.from(cleaned, "base64");
  const png =
    buffer.length > 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47;
  if (!png || buffer.length > 900_000) return null;
  return buffer;
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const parsed = documentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Check the business name and try again." },
      { status: 400 }
    );
  }

  const { logoPngBase64, ...document } = parsed.data;
  const pdf = await generateBookingTermsPdf(document, logoBuffer(logoPngBase64));

  return new NextResponse(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition":
        'attachment; filename="bridalync-booking-terms.pdf"',
      "Cache-Control": "no-store",
    },
  });
}
