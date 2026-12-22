import { NextResponse } from "next/server"
import {
  authenticateAdminRequest,
  supabaseAdmin,
} from "@/lib/supabase-admin"

const PAGE_SIZE = 20
const MAX_PAGE = 50_000

function sanitizeSearchTerm(value: string) {
  return value.trim().slice(0, 80).replace(/[^\p{L}\p{M}\p{N}\s.'-]/gu, "")
}

export async function GET(request: Request) {
  const authorization = await authenticateAdminRequest(request)
  if (!authorization.ok) {
    return NextResponse.json({ error: authorization.error }, { status: authorization.status })
  }

  const params = new URL(request.url).searchParams
  const rawPage = params.get("page") ?? "1"
  const page = /^\d+$/.test(rawPage) ? Number(rawPage) : 1
  if (!Number.isSafeInteger(page) || page < 1 || page > MAX_PAGE) {
    return NextResponse.json({ error: "Invalid student search page." }, { status: 400 })
  }

  const term = sanitizeSearchTerm(params.get("search") ?? "")
  const includeMetadata = params.get("includeMetadata") === "true"
  const { data, error } = await supabaseAdmin.rpc("admin_search_students", {
    p_term: term,
    p_limit: PAGE_SIZE,
    p_offset: (page - 1) * PAGE_SIZE,
    p_include_metadata: includeMetadata,
  })

  if (error) {
    console.error("[admin students] search failed:", error.message)
    return NextResponse.json({ error: "Unable to search students right now." }, { status: 500 })
  }

  return NextResponse.json(data, {
    headers: { "Cache-Control": "private, no-store" },
  })
}
