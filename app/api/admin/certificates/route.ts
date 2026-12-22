import { NextResponse } from "next/server"
import { authenticateAdminRequest, isSupabaseAdminConfigured, supabaseAdmin } from "@/lib/supabase-admin"

export async function GET(request: Request) {
  const auth = await authenticateAdminRequest(request)
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }
  if (!isSupabaseAdminConfigured) {
    return NextResponse.json({ error: "Certificate records are unavailable right now." }, { status: 503 })
  }

  const { searchParams } = new URL(request.url)
  const requestedPage = Number(searchParams.get("page") ?? "1")
  const pageSize = Number(searchParams.get("pageSize") ?? "20")
  const search = (searchParams.get("search") ?? "")
    .trim()
    .slice(0, 80)
    .replace(/[%_,()[\]]/g, " ")
    .trim()

  if (!Number.isSafeInteger(requestedPage) || requestedPage < 1 ||
      !Number.isSafeInteger(pageSize) || pageSize < 1 || pageSize > 100) {
    return NextResponse.json({ error: "Invalid certificate page parameters." }, { status: 400 })
  }

  const searchFilter = search
    ? `student_name.ilike.%${search}%,name.ilike.%${search}%,credential_id.ilike.%${search}%,course_slug.ilike.%${search}%`
    : null
  let countQuery = supabaseAdmin
    .from("certificates")
    .select("id", { count: "exact", head: true })

  if (searchFilter) countQuery = countQuery.or(searchFilter)

  const [
    { count: filteredCount, error: countError },
    { count: issuedCount, error: issuedError },
    { count: pendingCount, error: pendingError },
    { count: rejectedCount, error: rejectedError },
    { count: totalCount, error: totalError },
  ] = await Promise.all([
    countQuery,
    supabaseAdmin.from("certificates").select("id", { count: "exact", head: true }).eq("status", "Issued"),
    supabaseAdmin.from("certificates").select("id", { count: "exact", head: true }).eq("status", "Pending"),
    supabaseAdmin.from("certificates").select("id", { count: "exact", head: true }).eq("status", "Rejected"),
    supabaseAdmin.from("certificates").select("id", { count: "exact", head: true }),
  ])

  const statsError = issuedError ?? pendingError ?? rejectedError ?? totalError
  if (countError || statsError) {
    console.error("[admin certificates] certificate count lookup failed:", countError?.message ?? statsError?.message)
    return NextResponse.json({ error: "Unable to load certificate records." }, { status: 503 })
  }

  const currentPage = Math.min(requestedPage, Math.max(1, Math.ceil((filteredCount ?? 0) / pageSize)))

  let certificateQuery = supabaseAdmin
    .from("certificates")
    .select("*")
    .order("created_at", { ascending: false })
    .order("id", { ascending: true })
    .range((currentPage - 1) * pageSize, currentPage * pageSize - 1)
  if (searchFilter) certificateQuery = certificateQuery.or(searchFilter)

  const { data: certificates, error } = await certificateQuery
  if (error) {
    console.error("[admin certificates] certificate lookup failed:", error.message)
    return NextResponse.json({ error: "Unable to load certificate records." }, { status: 503 })
  }

  const courseSlugs = [...new Set((certificates ?? [])
    .map((certificate) => certificate.course_slug)
    .filter((slug): slug is string => Boolean(slug)))]
  const { data: courses, error: coursesError } = courseSlugs.length
    ? await supabaseAdmin.from("courses").select("slug, name").in("slug", courseSlugs)
    : { data: [], error: null }

  if (coursesError) {
    console.error("[admin certificates] course lookup failed:", coursesError.message)
    return NextResponse.json({ error: "Unable to load certificate course details." }, { status: 503 })
  }

  return NextResponse.json({
    certificates: certificates ?? [],
    courses: courses ?? [],
    currentPage,
    pageSize,
    totalCount: filteredCount ?? 0,
    totalPages: Math.max(1, Math.ceil((filteredCount ?? 0) / pageSize)),
    stats: {
      issued: issuedCount ?? 0,
      pending: pendingCount ?? 0,
      rejected: rejectedCount ?? 0,
      total: totalCount ?? 0,
    },
  })
}
