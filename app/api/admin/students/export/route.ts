import { NextResponse } from "next/server"
import { authenticateAdminRequest, supabaseAdmin } from "@/lib/supabase-admin"

const PAGE_SIZE = 500
const STUDENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const CURSOR_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/
const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/

function validDate(value: string) {
  if (!DATE_PATTERN.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export async function GET(request: Request) {
  const authorization = await authenticateAdminRequest(request)
  if (!authorization.ok) {
    return NextResponse.json({ error: authorization.error }, { status: authorization.status })
  }

  const params = new URL(request.url).searchParams
  const status = params.get("status") ?? "all"
  const courseSlug = params.get("course") ?? ""
  const branchId = params.get("branch") ?? ""
  const fromDate = params.get("from") ?? ""
  const toDate = params.get("to") ?? ""
  const includeTotal = params.get("includeTotal") === "true"
  const includeOptions = params.get("includeOptions") === "true"
  const cursorCreatedAt = params.get("cursorCreatedAt")
  const cursorId = params.get("cursorId")
  const hasCursor = cursorCreatedAt !== null || cursorId !== null
  const validCursor =
    !hasCursor ||
    (cursorCreatedAt !== null &&
      cursorId !== null &&
      STUDENT_ID_PATTERN.test(cursorId) &&
      (cursorCreatedAt === "null" ||
        (CURSOR_DATE_PATTERN.test(cursorCreatedAt) && Number.isFinite(Date.parse(cursorCreatedAt)))))

  if (!["all", "Active", "Pending", "Inactive"].includes(status)) {
    return NextResponse.json({ error: "Choose a valid student status." }, { status: 400 })
  }
  if (courseSlug.length > 120 || branchId.length > 64) {
    return NextResponse.json({ error: "The selected course or branch is invalid." }, { status: 400 })
  }
  if ((fromDate && !validDate(fromDate)) || (toDate && !validDate(toDate))) {
    return NextResponse.json({ error: "Choose valid enrollment dates." }, { status: 400 })
  }
  if (fromDate && toDate && fromDate > toDate) {
    return NextResponse.json({ error: "The start date must be on or before the end date." }, { status: 400 })
  }
  if (!validCursor) {
    return NextResponse.json({ error: "The export cursor is invalid. Start the export again." }, { status: 400 })
  }

  if (includeOptions) {
    const [courseResult, branchResult] = await Promise.all([
      supabaseAdmin.from("courses").select("slug, name, short_name").order("name"),
      supabaseAdmin.from("branches").select("id, name").order("name"),
    ])

    if (courseResult.error || branchResult.error) {
      console.error(
        "[admin students export] filter options lookup failed:",
        courseResult.error?.message ?? branchResult.error?.message
      )
      return NextResponse.json({ error: "Unable to load course and branch filters." }, { status: 500 })
    }

    return NextResponse.json(
      {
        courses: courseResult.data ?? [],
        branches: branchResult.data ?? [],
      },
      { headers: { "Cache-Control": "private, no-store" } }
    )
  }

  let query = supabaseAdmin
    .from("students")
    .select(
      "id, full_name, email, phone, course_slug, branch_id, enrollment_date, status, created_at",
      includeTotal ? { count: "exact" } : undefined
    )
    .eq("is_legacy_import", false)
    .order("created_at", { ascending: false, nullsFirst: false })
    .order("id", { ascending: false })
    .limit(PAGE_SIZE)

  if (status !== "all") query = query.eq("status", status)
  if (courseSlug) query = query.eq("course_slug", courseSlug)
  if (branchId) query = query.eq("branch_id", branchId)
  if (fromDate) query = query.gte("enrollment_date", fromDate)
  if (toDate) query = query.lte("enrollment_date", toDate)
  if (cursorCreatedAt === "null" && cursorId) {
    query = query.is("created_at", null).lt("id", cursorId)
  } else if (cursorCreatedAt && cursorId) {
    query = query.or(
      `created_at.lt.${cursorCreatedAt},and(created_at.eq.${cursorCreatedAt},id.lt.${cursorId}),created_at.is.null`
    )
  }

  const { data, error, count } = await query
  if (error) {
    console.error("[admin students export] student page lookup failed:", error.message)
    return NextResponse.json({ error: "Unable to load all student records for export." }, { status: 500 })
  }

  const rows = data ?? []
  const courseSlugs = [...new Set(rows.map((row) => row.course_slug).filter((slug): slug is string => Boolean(slug)))]
  const branchIds = [...new Set(rows.map((row) => row.branch_id).filter((id): id is string => Boolean(id)))]
  const [courseResult, branchResult] = await Promise.all([
    courseSlugs.length
      ? supabaseAdmin.from("courses").select("slug, name, short_name").in("slug", courseSlugs)
      : Promise.resolve({ data: [], error: null }),
    branchIds.length
      ? supabaseAdmin.from("branches").select("id, name").in("id", branchIds)
      : Promise.resolve({ data: [], error: null }),
  ])

  if (courseResult.error || branchResult.error) {
    console.error(
      "[admin students export] related record lookup failed:",
      courseResult.error?.message ?? branchResult.error?.message
    )
    return NextResponse.json({ error: "Unable to load course or branch details for export." }, { status: 500 })
  }

  const courseNames = new Map(
    (courseResult.data ?? []).map((course) => [course.slug, course.short_name || course.name])
  )
  const branchNames = new Map((branchResult.data ?? []).map((branch) => [branch.id, branch.name]))
  const exportRows = rows.map((row) => ({
    id: row.id,
    full_name: row.full_name,
    email: row.email,
    phone: row.phone,
    course: courseNames.get(row.course_slug ?? "") ?? row.course_slug,
    branch: branchNames.get(row.branch_id ?? "") ?? null,
    enrollment_date: row.enrollment_date,
    status: row.status,
    created_at: row.created_at,
  }))
  const lastRow = rows.at(-1)

  return NextResponse.json(
    {
      rows: exportRows,
      ...(includeTotal ? { total: count ?? 0 } : {}),
      nextCursor:
        rows.length === PAGE_SIZE && lastRow
          ? { createdAt: lastRow.created_at, id: lastRow.id }
          : null,
    },
    { headers: { "Cache-Control": "private, no-store" } }
  )
}
