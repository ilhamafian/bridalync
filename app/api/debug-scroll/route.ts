export async function POST(request: Request) {
  if (process.env.NODE_ENV !== "development") {
    return new Response(null, { status: 404 });
  }
  const body = await request.json().catch(() => null);
  console.log("[scroll-jump]", JSON.stringify(body));
  return Response.json({ ok: true });
}
