import { NextResponse } from "next/server"
import { normalizeIndianPhone } from "@/lib/phone"
import {
  authenticateAdminRequest,
  isSupabaseAdminConfigured,
  supabaseAdmin,
} from "@/lib/supabase-admin"

const PAGE_SIZE = 20
const MAX_PAGE = 50_000
const STUDENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const STUDENT_LOGIN_EMAIL_SUFFIX = "@tngc.in"

function sanitizeSearchTerm(value: string) {
  return value.trim().slice(0, 80).replace(/[^\p{L}\p{M}\p{N}\s.'-]/gu, "")
}

export async function GET(request: Request) {
  try {
    const authorization = await authenticateAdminRequest(request)
    if (!authorization.ok) {
      return NextResponse.json({ error: authorization.error }, { status: authorization.status })
    }

    if (!isSupabaseAdminConfigured) {
      return NextResponse.json({ error: "Old student records are unavailable right now." }, { status: 503 })
    }

    const params = new URL(request.url).searchParams
    const rawPage = params.get("page") ?? "1"
    const page = /^\d+$/.test(rawPage) ? Number(rawPage) : 1
    if (!Number.isSafeInteger(page) || page < 1 || page > MAX_PAGE) {
      return NextResponse.json({ error: "Invalid old student search page." }, { status: 400 })
    }

    const term = sanitizeSearchTerm(params.get("search") ?? "")
    const offset = (page - 1) * PAGE_SIZE

    // Old students live in their own separate table, never merged with public.students.
    let query = supabaseAdmin
      .from("old_students")
      .select(
        "id, full_name, phone, father_name, father_phone, course_slug, enrollment_date, status, created_at",
        { count: "exact" }
      )
      .order("created_at", { ascending: false })
      .order("id", { ascending: false })

    if (term) {
      query = query.or(`full_name.ilike.%${term}%,phone.ilike.%${term}%,father_name.ilike.%${term}%`)
    }

    const { data, error, count } = await query.range(offset, offset + PAGE_SIZE - 1)
    if (error) {
      console.error("[admin old students] lookup failed:", {
        message: error.message,
        code: error.code,
        details: error.details,
        hint: error.hint,
      })
      const isMissingTable =
        error.code === "PGRST205" ||
        /relation.*old_students|old_students.*relation/i.test(error.message)
      return NextResponse.json(
        {
          error: isMissingTable
            ? "The old_students table is missing. Run sql/supabase.sql in Supabase SQL Editor, then reload."
            : error.message,
          code: error.code,
        },
        { status: 500 }
      )
    }

    const courseSlugs = [...new Set((data ?? []).map((row) => row.course_slug).filter(Boolean))]
    const { data: courses } = await (courseSlugs.length
      ? supabaseAdmin.from("courses").select("slug, name, short_name").in("slug", courseSlugs)
      : Promise.resolve({ data: [] as { slug: string; name: string; short_name: string | null }[], error: null }))

    const courseNames = new Map((courses ?? []).map((c) => [c.slug, c.name || c.short_name]))

    return NextResponse.json(
      {
        rows: (data ?? []).map((row) => ({
          id: row.id,
          name: row.full_name,
          phone: row.phone ?? "",
          fatherName: row.father_name ?? "",
          fatherPhone: row.father_phone ?? "",
          course: row.course_slug ? courseNames.get(row.course_slug) ?? row.course_slug : "",
          enrollmentDate: row.enrollment_date ?? null,
          status: row.status ?? "Pending",
        })),
        totalCount: count ?? 0,
        page,
        pageSize: PAGE_SIZE,
      },
      { headers: { "Cache-Control": "private, no-store" } }
    )
  } catch (error) {
    console.error("[admin old students] GET unexpected error:", error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unexpected server error." },
      { status: 500 }
    )
  }
}

export async function POST(request: Request) {
  try {
    const authorization = await authenticateAdminRequest(request)
    if (!authorization.ok) {
      return NextResponse.json({ error: authorization.error }, { status: authorization.status })
    }

    if (!isSupabaseAdminConfigured) {
      return NextResponse.json({ error: "Old student registration is unavailable right now." }, { status: 503 })
    }

    let body: Record<string, unknown>
    try {
      const parsed: unknown = await request.json()
      if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return NextResponse.json({ error: "Malformed request body." }, { status: 400 })
      }
      body = parsed as Record<string, unknown>
    } catch {
      return NextResponse.json({ error: "Malformed request body." }, { status: 400 })
    }

    const text = (value: unknown) => (typeof value === "string" ? value.trim() : "")
    const studentId = text(body.id)
    const fullName = text(body.fullName)
    const phone = text(body.phone)
    const fatherName = text(body.fatherName)
    const fatherPhone = text(body.fatherPhone)
    const courseSlug = text(body.courseSlug) || null
    const enrollmentDate = text(body.enrollmentDate)
    const startDate = text(body.startDate)
    const endDate = text(body.endDate)
    const certificateIssuedDate = text(body.certificateIssuedDate)
    const status = text(body.status) || "Pending"
    const normalizedPhone = normalizeIndianPhone(phone)
    const password = text(body.password) || normalizedPhone?.nationalNumber || ""

    if (!fullName) {
      return NextResponse.json({ error: "Student name is required." }, { status: 400 })
    }
    if (studentId && !STUDENT_ID_PATTERN.test(studentId)) {
      return NextResponse.json(
        { error: "Student ID must be 1–64 letters, numbers, dots, underscores, or hyphens." },
        { status: 400 }
      )
    }
    if (!fatherName) {
      return NextResponse.json({ error: "Father / guardian name is required." }, { status: 400 })
    }
    if (!normalizedPhone) {
      return NextResponse.json({ error: "Enter a valid 10-digit student phone number." }, { status: 400 })
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(enrollmentDate)) {
      return NextResponse.json({ error: "Enter a valid enrollment date." }, { status: 400 })
    }
    if (startDate && !/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      return NextResponse.json({ error: "Enter a valid start date." }, { status: 400 })
    }
    if (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      return NextResponse.json({ error: "Enter a valid end date." }, { status: 400 })
    }
    if (startDate && endDate && startDate > endDate) {
      return NextResponse.json({ error: "The end date cannot be earlier than the start date." }, { status: 400 })
    }
    if (certificateIssuedDate && !/^\d{4}-\d{2}-\d{2}$/.test(certificateIssuedDate)) {
      return NextResponse.json({ error: "Enter a valid certificate issued date." }, { status: 400 })
    }
    if (!["Active", "Inactive", "Pending"].includes(status)) {
      return NextResponse.json({ error: "Choose a valid student status." }, { status: 400 })
    }
    if (password.length < 6) {
      return NextResponse.json({ error: "The login password must be at least 6 characters." }, { status: 400 })
    }

    // Old students live in their own table; check phone uniqueness there only.
    const { data: existing, error: lookupError } = await supabaseAdmin
      .from("old_students")
      .select("id")
      .eq("phone", normalizedPhone.nationalNumber)
      .limit(1)
      .maybeSingle()

    if (lookupError) {
      console.error("[admin old students] phone lookup failed:", {
        message: lookupError.message,
        code: lookupError.code,
        details: lookupError.details,
        hint: lookupError.hint,
      })
      return NextResponse.json(
        {
          error: "Unable to check whether this phone is already registered.",
          code: lookupError.code,
          details: lookupError.details ?? undefined,
          hint: lookupError.hint ?? undefined,
        },
        { status: 503 }
      )
    }
    if (existing) {
      return NextResponse.json(
        { error: "A student is already registered with this phone number." },
        { status: 409 }
      )
    }

    const loginEmail = `${normalizedPhone.nationalNumber}${STUDENT_LOGIN_EMAIL_SUFFIX}`
    const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: loginEmail,
      email_confirm: true,
      phone: normalizedPhone.e164,
      phone_confirm: true,
      password,
      user_metadata: {
        full_name: fullName,
        phone: normalizedPhone.nationalNumber,
        account_type: "old_student",
      },
    })

    if (!created.user) {
      console.error("[admin old students] Auth user creation failed:", createError?.message ?? "No user returned")
      const duplicate = /already registered|already been registered|already exists|already been confirmed|phone number.*already|email.*already/i.test(createError?.message ?? "")
      return NextResponse.json(
        {
          error: duplicate
            ? "An account with this phone number or email already exists."
            : "Could not create the old student login.",
        },
        { status: duplicate ? 409 : 500 }
      )
    }

    const userId = created.user.id
    let insertResult: { data: unknown; error: unknown }
    try {
      insertResult = await supabaseAdmin
        .from("old_students")
        .insert({
          ...(studentId ? { id: studentId } : {}),
          full_name: fullName,
          phone: normalizedPhone.nationalNumber,
          father_name: fatherName,
          father_phone: fatherPhone || null,
          course_slug: courseSlug,
          enrollment_date: enrollmentDate,
          start_date: startDate || null,
          end_date: endDate || null,
          certificate_issued_date: certificateIssuedDate || null,
          status,
          user_id: userId,
        })
        .select("id, full_name, phone, created_at")
        .maybeSingle()
    } catch (insertException) {
      console.error("[admin old students] insert exception:", insertException)
      const { error: cleanupError } = await supabaseAdmin.auth.admin.deleteUser(userId)
      if (cleanupError) {
        console.error("[admin old students] Auth cleanup failed:", cleanupError.message)
      }
      return NextResponse.json(
        {
          error: "Could not save the old student record.",
          exception: insertException instanceof Error ? insertException.message : String(insertException),
        },
        { status: 500 }
      )
    }

    const { data, error } = insertResult as { data: unknown; error: unknown }

    if (error) {
      const { error: cleanupError } = await supabaseAdmin.auth.admin.deleteUser(userId)
      if (cleanupError) {
        console.error("[admin old students] Auth cleanup failed:", cleanupError.message)
      }
      const err = error as { message?: string; code?: string; details?: string; hint?: string }
      console.error("[admin old students] insert failed:", err)
      if (err.code === "23505") {
        const duplicateId =
          `${err.message ?? ""} ${err.details ?? ""}`.includes("old_students_pkey")
        return NextResponse.json(
          {
            error: duplicateId
              ? "An old student record already uses this ID."
              : "A student is already registered with this phone number.",
          },
          { status: 409 }
        )
      }
      return NextResponse.json(
        {
          error: "Could not save the old student record.",
          code: err.code,
          details: err.details ?? undefined,
          hint: err.hint ?? undefined,
          message: err.message,
        },
        { status: 500 }
      )
    }

    const insertData = data as { id: string; full_name: string; phone: string; created_at: string } | null

    if (!insertData) {
      const { error: cleanupError } = await supabaseAdmin.auth.admin.deleteUser(userId)
      if (cleanupError) {
        console.error("[admin old students] Auth cleanup failed:", cleanupError.message)
      }
      return NextResponse.json({ error: "Could not save the old student record." }, { status: 500 })
    }

    return NextResponse.json({
      success: true,
      student: {
        id: insertData.id,
        name: insertData.full_name,
        phone: insertData.phone,
        createdAt: insertData.created_at,
      },
    })
  } catch (error) {
    console.error("[admin old students] POST unexpected error:", error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unexpected server error." },
      { status: 500 }
    )
  }
}
