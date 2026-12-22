import { NextResponse } from "next/server"
import { normalizeIndianPhone } from "@/lib/phone"
import {
  authenticateAdminRequest,
  isSupabaseAdminConfigured,
  supabaseAdmin,
} from "@/lib/supabase-admin"

const STUDENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/
const STUDENT_LOGIN_EMAIL_SUFFIX = "@tngc.in"

async function findUnlinkedAuthAccount(phone: string, loginEmail: string) {
  const { data, error } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 })
  if (error) return { user: null, error, loginEmailConflict: false }

  const user = data.users.find((candidate) =>
    normalizeIndianPhone(candidate.phone ?? "")?.nationalNumber === phone
  )
  const loginEmailOwner = data.users.find(
    (candidate) => candidate.email?.toLowerCase() === loginEmail
  )
  if (loginEmailOwner && loginEmailOwner.id !== user?.id) {
    return { user: null, error: null, loginEmailConflict: true }
  }
  if (!user) return { user: null, error: null, loginEmailConflict: false }

  const [{ count: studentCount, error: studentError }, { count: adminCount, error: adminError }, { count: teacherCount, error: teacherError }, { count: oldStudentCount, error: oldStudentError }] =
    await Promise.all([
      supabaseAdmin.from("students").select("id", { count: "exact", head: true }).eq("user_id", user.id),
      supabaseAdmin.from("admins").select("id", { count: "exact", head: true }).eq("user_id", user.id),
      supabaseAdmin.from("teachers").select("id", { count: "exact", head: true }).eq("user_id", user.id),
      supabaseAdmin.from("old_students").select("id", { count: "exact", head: true }).eq("user_id", user.id),
    ])

  if (studentError || adminError || teacherError || oldStudentError) {
    return {
      user: null,
      error: studentError ?? adminError ?? teacherError ?? oldStudentError,
      loginEmailConflict: false,
    }
  }

  return {
    user: studentCount || adminCount || teacherCount || oldStudentCount ? null : user,
    error: null,
    loginEmailConflict: false,
  }
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authorization = await authenticateAdminRequest(request)
    if (!authorization.ok) {
      return NextResponse.json({ error: authorization.error }, { status: authorization.status })
    }

    if (!isSupabaseAdminConfigured) {
      return NextResponse.json({ error: "Old student records are unavailable right now." }, { status: 503 })
    }

    const { id } = await params
    const { data, error } = await supabaseAdmin
      .from("old_students")
      .select("id, full_name, phone, father_name, father_phone, course_slug, enrollment_date, start_date, end_date, certificate_issued_date, status, created_at, updated_at")
      .eq("id", id)
      .maybeSingle()

    if (error) {
      console.error("[admin old student] lookup failed:", {
        message: error.message,
        code: error.code,
      })
      return NextResponse.json({ error: error.message, code: error.code }, { status: 500 })
    }

    if (!data) {
      return NextResponse.json({ error: "Old student not found." }, { status: 404 })
    }

    // Fetch course name
    let courseName: string | null = null
    if (data.course_slug) {
      const { data: course } = await supabaseAdmin
        .from("courses")
        .select("slug, name, short_name")
        .eq("slug", data.course_slug)
        .maybeSingle()
      if (course) {
        courseName = course.short_name || course.name || data.course_slug
      }
    }

    return NextResponse.json({
      id: data.id,
      name: data.full_name,
      phone: data.phone ?? "",
      fatherName: data.father_name ?? "",
      fatherPhone: data.father_phone ?? "",
      course: courseName ?? data.course_slug ?? "",
      courseSlug: data.course_slug ?? null,
      enrollmentDate: data.enrollment_date ?? null,
      startDate: data.start_date ?? null,
      endDate: data.end_date ?? null,
      certificateIssuedDate: data.certificate_issued_date ?? null,
      status: data.status ?? "Pending",
      createdAt: data.created_at,
      updatedAt: data.updated_at,
    })
  } catch (error) {
    console.error("[admin old student] GET unexpected error:", error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unexpected server error." },
      { status: 500 }
    )
  }
}

export async function PUT(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authorization = await authenticateAdminRequest(request)
    if (!authorization.ok) {
      return NextResponse.json({ error: authorization.error }, { status: authorization.status })
    }

    if (!isSupabaseAdminConfigured) {
      return NextResponse.json({ error: "Old student registration is unavailable right now." }, { status: 503 })
    }

    const { id } = await params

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
    const studentId = text(body.id) || id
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
    const requestedPassword = text(body.password)
    const password = requestedPassword || normalizedPhone?.nationalNumber || ""

    if (!fullName) {
      return NextResponse.json({ error: "Student name is required." }, { status: 400 })
    }
    if (!STUDENT_ID_PATTERN.test(studentId)) {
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

    const { data: current, error: currentError } = await supabaseAdmin
      .from("old_students")
      .select("user_id")
      .eq("id", id)
      .maybeSingle()

    if (currentError) {
      console.error("[admin old student] current record lookup failed:", currentError.message)
      return NextResponse.json({ error: "Unable to load the old student record." }, { status: 503 })
    }
    if (!current) {
      return NextResponse.json({ error: "Old student not found." }, { status: 404 })
    }

    // Check phone uniqueness excluding this student
    const { data: existing, error: lookupError } = await supabaseAdmin
      .from("old_students")
      .select("id")
      .eq("phone", normalizedPhone.nationalNumber)
      .neq("id", id)
      .limit(1)
      .maybeSingle()

    if (lookupError) {
      console.error("[admin old student] phone lookup failed:", lookupError.message)
      return NextResponse.json(
        { error: "Unable to check whether this phone is already registered." },
        { status: 503 }
      )
    }
    if (existing) {
      return NextResponse.json(
        { error: "A student is already registered with this phone number." },
        { status: 409 }
      )
    }

    let userId = current.user_id
    let createdNewUser = false
    if (userId) {
      if (requestedPassword) {
        const { error: updateAuthError } = await supabaseAdmin.auth.admin.updateUserById(userId, {
          password: requestedPassword,
          user_metadata: {
            full_name: fullName,
            phone: normalizedPhone.nationalNumber,
            account_type: "old_student",
          },
        })
        if (updateAuthError) {
          console.error("[admin old student] Auth password reset failed:", updateAuthError.message)
          return NextResponse.json({ error: "Could not update the old student login." }, { status: 500 })
        }
      }
    } else {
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
        console.error("[admin old student] Auth user creation failed:", createError?.message ?? "No user returned")
        const duplicate = /already registered|already been registered|already exists|already been confirmed|phone number.*already|email.*already/i.test(createError?.message ?? "")
        if (duplicate) {
          const existingAccount = await findUnlinkedAuthAccount(
            normalizedPhone.nationalNumber,
            loginEmail
          )
          if (existingAccount.error) {
            console.error("[admin old student] existing Auth account lookup failed:", existingAccount.error.message)
            return NextResponse.json({ error: "Unable to check the existing login account." }, { status: 503 })
          }
          if (existingAccount.loginEmailConflict) {
            return NextResponse.json(
              { error: "The generated old-student login email is already linked to another account." },
              { status: 409 }
            )
          }
          if (existingAccount.user) {
            const { data: updated, error: updateError } = await supabaseAdmin.auth.admin.updateUserById(
              existingAccount.user.id,
              {
                password,
                ...(existingAccount.user.email?.toLowerCase() === loginEmail
                  ? {}
                  : { email: loginEmail }),
                email_confirm: true,
                user_metadata: {
                  ...(existingAccount.user.user_metadata ?? {}),
                  full_name: fullName,
                  phone: normalizedPhone.nationalNumber,
                  account_type: "old_student",
                },
              }
            )
            if (updateError || !updated.user) {
              console.error("[admin old student] orphan Auth account recovery failed:", updateError?.message ?? "No user returned")
              return NextResponse.json({ error: "Could not prepare the existing old-student login." }, { status: 500 })
            }
            userId = updated.user.id
            createdNewUser = false
          } else {
            return NextResponse.json(
              { error: "An account with this phone number or email already exists." },
              { status: 409 }
            )
          }
        } else {
        return NextResponse.json(
          {
            error: "Could not create the old student login.",
          },
          { status: 500 }
        )
        }
      }
      if (created.user) {
        userId = created.user.id
        createdNewUser = true
      }
    }

    const { data, error } = await supabaseAdmin
      .from("old_students")
      .update({
        id: studentId,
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
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("id, full_name, phone, created_at, updated_at")
      .maybeSingle()

    if (error) {
      if (createdNewUser && userId) {
        const { error: cleanupError } = await supabaseAdmin.auth.admin.deleteUser(userId)
        if (cleanupError) {
          console.error("[admin old student] Auth cleanup failed:", cleanupError.message)
        }
      }
      console.error("[admin old student] update failed:", error.message)
      if (error.code === "23505") {
        const duplicateId =
          `${error.message} ${error.details ?? ""}`.includes("old_students_pkey")
        return NextResponse.json(
          {
            error: duplicateId
              ? "An old student record already uses this ID."
              : "A student is already registered with this phone number.",
          },
          { status: 409 }
        )
      }
      return NextResponse.json({ error: "Could not update the old student record." }, { status: 500 })
    }

    if (!data) {
      if (createdNewUser && userId) {
        const { error: cleanupError } = await supabaseAdmin.auth.admin.deleteUser(userId)
        if (cleanupError) {
          console.error("[admin old student] Auth cleanup failed:", cleanupError.message)
        }
      }
      return NextResponse.json({ error: "Old student not found." }, { status: 404 })
    }

    return NextResponse.json({
      success: true,
      student: {
        id: data.id,
        name: data.full_name,
        phone: data.phone,
        createdAt: data.created_at,
        updatedAt: data.updated_at,
      },
    })
  } catch (error) {
    console.error("[admin old student] PUT unexpected error:", error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unexpected server error." },
      { status: 500 }
    )
  }
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const authorization = await authenticateAdminRequest(request)
    if (!authorization.ok) {
      return NextResponse.json({ error: authorization.error }, { status: authorization.status })
    }

    if (!isSupabaseAdminConfigured) {
      return NextResponse.json({ error: "Old student records are unavailable right now." }, { status: 503 })
    }

    const { id } = await params

    const { error } = await supabaseAdmin.from("old_students").delete().eq("id", id)

    if (error) {
      console.error("[admin old student] delete failed:", error.message)
      return NextResponse.json({ error: "Could not delete the old student record." }, { status: 500 })
    }

    return NextResponse.json({ success: true })
  } catch (error) {
    console.error("[admin old student] DELETE unexpected error:", error)
    return NextResponse.json(
      { error: error instanceof Error ? error.message : "Unexpected server error." },
      { status: 500 }
    )
  }
}
