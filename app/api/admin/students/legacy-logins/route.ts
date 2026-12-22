import { NextResponse } from "next/server"
import {
  authenticateAdminRequest,
  isSupabaseAdminConfigured,
  supabaseAdmin,
} from "@/lib/supabase-admin"
import { normalizeIndianPhone } from "@/lib/phone"

const BATCH_SIZE = 25
const WORKER_COUNT = 5
const STUDENT_LOGIN_EMAIL_SUFFIX = "@tngc.in"

interface LegacyLoginStudent {
  id: string
  legacy_original_id: string | null
  full_name: string
  phone: string
  user_id: string | null
}

interface LoginIssue {
  studentId: string
  name: string
  reason: string
}

export async function POST(request: Request) {
  const authorization = await authenticateAdminRequest(request)
  if (!authorization.ok) {
    return NextResponse.json({ error: authorization.error }, { status: authorization.status })
  }

  if (!isSupabaseAdminConfigured) {
    return NextResponse.json({ error: "Student login setup is unavailable right now." }, { status: 503 })
  }

  let afterId = ""
  try {
    const body: unknown = await request.json()
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json({ error: "Malformed request body." }, { status: 400 })
    }
    const cursor = (body as Record<string, unknown>).afterId
    if (typeof cursor !== "string" || cursor.length > 100) {
      return NextResponse.json({ error: "Invalid student batch cursor." }, { status: 400 })
    }
    afterId = cursor
  } catch {
    return NextResponse.json({ error: "Malformed request body." }, { status: 400 })
  }

  const { data: students, error } = await supabaseAdmin
    .from("students")
    .select("id, legacy_original_id, full_name, phone, user_id")
    .eq("is_legacy_import", true)
    .is("user_id", null)
    .gt("id", afterId)
    .order("id")
    .limit(BATCH_SIZE)

  if (error) {
    console.error("[admin legacy logins] student batch lookup failed:", error.message)
    return NextResponse.json({ error: "Unable to load imported students for login setup." }, { status: 500 })
  }

  const rows = (students ?? []) as LegacyLoginStudent[]
  const result = { created: 0, alreadyLinked: 0, skipped: 0, failed: 0 }
  const issues: LoginIssue[] = []
  const seenPhones = new Set<string>()
  let nextIndex = 0

  async function provisionLogin(student: LegacyLoginStudent) {
    const phone = normalizeIndianPhone(student.phone)
    if (!phone) {
      result.skipped += 1
      issues.push({ studentId: student.id, name: student.full_name, reason: "A valid 10-digit Indian phone number is required." })
      return
    }

    if (seenPhones.has(phone.nationalNumber)) {
      result.skipped += 1
      issues.push({ studentId: student.id, name: student.full_name, reason: "This phone number is duplicated in this batch." })
      return
    }
    seenPhones.add(phone.nationalNumber)

    if (student.user_id) {
      result.alreadyLinked += 1
      return
    }

    const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email: `${phone.nationalNumber}${STUDENT_LOGIN_EMAIL_SUFFIX}`,
      email_confirm: true,
      phone: phone.e164,
      phone_confirm: true,
      password: phone.nationalNumber,
      user_metadata: { full_name: student.full_name, phone: phone.nationalNumber },
    })

    if (createError || !created.user) {
      console.error(`[admin legacy logins] account creation failed for ${student.id}:`, createError?.message)
      result.failed += 1
      issues.push({
        studentId: student.id,
        name: student.full_name,
        reason: "Could not create a login. This phone may already be linked to another Auth account.",
      })
      return
    }

    const { data: linkedRows, error: linkError } = await supabaseAdmin
      .from("students")
      .update({ user_id: created.user.id })
      .eq("id", student.id)
      .is("user_id", null)
      .select("id")

    if (linkError || !linkedRows?.length) {
      const { error: cleanupError } = await supabaseAdmin.auth.admin.deleteUser(created.user.id)
      if (cleanupError) {
        console.error(`[admin legacy logins] orphan account cleanup failed for ${student.id}:`, cleanupError.message)
      }
      if (linkError) {
        console.error(`[admin legacy logins] account linking failed for ${student.id}:`, linkError.message)
      }
      result.failed += 1
      issues.push({
        studentId: student.id,
        name: student.full_name,
        reason: "Could not link the login to this student. Retry the setup.",
      })
      return
    }

    result.created += 1
  }

  await Promise.all(Array.from({ length: Math.min(WORKER_COUNT, rows.length) }, async () => {
    while (nextIndex < rows.length) {
      const student = rows[nextIndex]
      nextIndex += 1
      try {
        await provisionLogin(student)
      } catch (cause) {
        console.error(
          `[admin legacy logins] unexpected setup failure for ${student.id}:`,
          cause instanceof Error ? cause.message : cause
        )
        result.failed += 1
        issues.push({
          studentId: student.id,
          name: student.full_name,
          reason: "Unexpected error while creating or linking this login.",
        })
      }
    }
  }))

  return NextResponse.json({
    ...result,
    issues,
    nextAfterId: rows.at(-1)?.id ?? afterId,
    complete: rows.length < BATCH_SIZE,
  }, {
    headers: { "Cache-Control": "private, no-store" },
  })
}
