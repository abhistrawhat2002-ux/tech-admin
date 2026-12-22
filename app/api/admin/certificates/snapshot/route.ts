import { NextResponse } from "next/server"
import { authenticateAdminRequest, isSupabaseAdminConfigured, supabaseAdmin } from "@/lib/supabase-admin"

export async function POST(request: Request) {
  const auth = await authenticateAdminRequest(request)
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }
  if (!isSupabaseAdminConfigured) {
    return NextResponse.json({ error: "Certificate updates are unavailable right now." }, { status: 503 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Malformed request body." }, { status: 400 })
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Malformed request body." }, { status: 400 })
  }

  const { certificateId, snapshot } = body as { certificateId?: unknown; snapshot?: unknown }
  if (
    typeof certificateId !== "string" ||
    !certificateId.trim() ||
    typeof snapshot !== "string" ||
    !snapshot ||
    snapshot.length > 250_000
  ) {
    return NextResponse.json({ error: "The certificate snapshot data is invalid." }, { status: 400 })
  }

  const { error } = await supabaseAdmin
    .from("certificates")
    .update({ printable_snapshot: snapshot })
    .eq("id", certificateId)
    .eq("status", "Issued")
    .is("printable_snapshot", null)

  if (error) {
    console.error("[admin certificates] snapshot update failed:", error.message)
    return NextResponse.json({ error: "Unable to preserve the certificate design." }, { status: 500 })
  }

  return NextResponse.json({ success: true })
}
