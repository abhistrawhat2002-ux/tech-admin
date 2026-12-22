import { NextResponse } from "next/server"
import { authenticateAdminRequest, isSupabaseAdminConfigured, supabaseAdmin } from "@/lib/supabase-admin"
import { normalizeIndianPhone } from "@/lib/phone"
import { isValidDateOnly } from "@/lib/date-only"
import {
  checkAmountAgainstTotal,
  parsePaymentAmount,
} from "@/lib/amount-split"

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/
const STUDENT_LOGIN_EMAIL_SUFFIX = "@tngc.in"

function buildStudentLoginEmail(phone: string): string {
  const digits = phone.replace(/\D/g, "")
  return `${digits}${STUDENT_LOGIN_EMAIL_SUFFIX}`
}

async function discardOrphanAccount(userId: string): Promise<boolean> {
  const { error } = await supabaseAdmin.auth.admin.deleteUser(userId)
  if (error) {
    console.error("[admin student registration] orphan cleanup failed:", error.message)
    return false
  }
  return true
}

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

  const [{ count: studentCount, error: studentError }, { count: adminCount, error: adminError }, { count: teacherCount, error: teacherError }] = await Promise.all([
    supabaseAdmin.from("students").select("id", { count: "exact", head: true }).eq("user_id", user.id),
    supabaseAdmin.from("admins").select("id", { count: "exact", head: true }).eq("user_id", user.id),
    supabaseAdmin.from("teachers").select("id", { count: "exact", head: true }).eq("user_id", user.id),
  ])

  if (studentError || adminError || teacherError) {
    return {
      user: null,
      error: studentError ?? adminError ?? teacherError,
      loginEmailConflict: false,
    }
  }

  return {
    user: studentCount || adminCount || teacherCount ? null : user,
    error: null,
    loginEmailConflict: false,
  }
}

export async function POST(request: Request) {
  const authorization = await authenticateAdminRequest(request)
  if (!authorization.ok) {
    return NextResponse.json({ error: authorization.error }, { status: authorization.status })
  }

  if (!isSupabaseAdminConfigured) {
    return NextResponse.json({ error: "Student registration is unavailable right now." }, { status: 503 })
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

  const text = (value: unknown) => typeof value === "string" ? value.trim() : ""
  const email = text(body.email).toLowerCase()
  const fullName = text(body.fullName)
  const phone = text(body.phone)
  const normalizedPhone = normalizeIndianPhone(phone)
  const enrollmentDate = text(body.enrollmentDate)
  const fatherName = text(body.fatherName)
  const fatherPhone = text(body.fatherPhone)
  const courseSlug = text(body.courseSlug)
  const discountType = body.discountType
  const discountValue = body.discountValue === undefined ? 0 : Number(body.discountValue)
  // Registration creates one schedule line for the full fee; this is the amount
  // collected against Installment 1 at registration.
  const paidNow = parsePaymentAmount(body.paymentAmount)
  const paymentMethod = text(body.paymentMethod).toLowerCase() || "cash"
  const paymentReference = text(body.paymentReference)
  // The administrator chooses the login password. Blank falls back to the
  // long-standing default — the student's own 10-digit number — so an
  // enrolment without a chosen password still leaves a usable login behind.
  const password = text(body.password) || normalizedPhone?.nationalNumber || ""

  if (email && !EMAIL_PATTERN.test(email)) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 })
  if (!fullName || !fatherName) return NextResponse.json({ error: "Student and father/guardian names are required." }, { status: 400 })
  if (!normalizedPhone) return NextResponse.json({ error: "Enter a valid 10-digit student phone number." }, { status: 400 })
  if (!isValidDateOnly(enrollmentDate)) {
    return NextResponse.json({ error: "Enter a valid student registration date." }, { status: 400 })
  }
  if (password.length < 6) return NextResponse.json({ error: "The login password must be at least 6 characters." }, { status: 400 })
  if (fatherPhone && !/^\d{10}$/.test(fatherPhone)) return NextResponse.json({ error: "Enter a valid 10-digit father/guardian phone number." }, { status: 400 })
  if (!courseSlug) return NextResponse.json({ error: "Select a course." }, { status: 400 })
  if (discountType !== "fixed" && discountType !== "percentage") {
    return NextResponse.json({ error: "Choose a valid discount type." }, { status: 400 })
  }
  if (!Number.isFinite(discountValue) || discountValue < 0) {
    return NextResponse.json({ error: "Enter a valid discount." }, { status: 400 })
  }
  if (discountType === "percentage" && discountValue > 100) {
    return NextResponse.json({ error: "The discount percentage cannot be more than 100%." }, { status: 400 })
  }
  if (paidNow.error) return NextResponse.json({ error: paidNow.error }, { status: 400 })
  if (!/^(upi|cash|bank)$/.test(paymentMethod)) return NextResponse.json({ error: "Choose a valid payment method." }, { status: 400 })

  const { data: courseResult, error: courseError } = await supabaseAdmin
    .from("courses")
    .select("slug, status, fee_numeric")
    .eq("slug", courseSlug)
    .maybeSingle()
  if (courseError) {
    console.error("[admin student registration] catalogue lookup failed:", courseError.message)
    return NextResponse.json({ error: "Unable to validate the selected course." }, { status: 503 })
  }
  if (!courseResult || courseResult.status !== "active") {
    return NextResponse.json({ error: "The selected course is no longer available." }, { status: 400 })
  }
  const courseFee = Number(courseResult.fee_numeric)
  if (!Number.isFinite(courseFee) || courseFee <= 0) {
    return NextResponse.json({ error: "The selected course has an invalid listed fee." }, { status: 400 })
  }
  const discountAmount = discountType === "fixed"
    ? Math.round((discountValue + Number.EPSILON) * 100) / 100
    : Math.round((courseFee * discountValue + Number.EPSILON) * 100) / 100
  const totalFee = Math.round((courseFee - discountAmount + Number.EPSILON) * 100) / 100
  if (discountAmount >= courseFee) {
    return NextResponse.json({ error: "The discount must be less than the course fee." }, { status: 400 })
  }

  const paymentError = checkAmountAgainstTotal(paidNow.amount, totalFee)
  if (paymentError) return NextResponse.json({ error: paymentError }, { status: 400 })

  const { data: existingStudent, error: studentLookupError } = await supabaseAdmin
    .from("students")
    .select("id")
    .eq("phone", normalizedPhone.nationalNumber)
    .limit(1)
    .maybeSingle()

  if (studentLookupError) {
    console.error("[admin student registration] existing student lookup failed:", studentLookupError.message)
    return NextResponse.json({ error: "Unable to check whether this phone is already registered." }, { status: 503 })
  }
  if (existingStudent) {
    return NextResponse.json({ error: "A student is already registered with this phone number." }, { status: 409 })
  }

  const loginEmail = buildStudentLoginEmail(normalizedPhone.nationalNumber)
  const createUserInput = {
    email: loginEmail,
    email_confirm: true,
    phone: normalizedPhone.e164,
    phone_confirm: true,
    password,
    user_metadata: { full_name: fullName, phone: normalizedPhone.nationalNumber },
  }
  let userId: string
  let createdNewUser = false

  const { data: created, error: createError } = await supabaseAdmin.auth.admin.createUser(createUserInput)
  if (created.user) {
    userId = created.user.id
    createdNewUser = true
  } else {
    const duplicate = /already registered|already been registered|already exists|already been confirmed|phone number.*already|email.*already/i.test(createError?.message ?? "")
    if (!duplicate) {
      console.error("[admin student registration] Auth user creation failed:", createError?.message ?? "No user returned")
      return NextResponse.json({ error: "Could not create the student login." }, { status: 500 })
    }

    const existingAccount = await findUnlinkedAuthAccount(
      normalizedPhone.nationalNumber,
      loginEmail
    )
    if (existingAccount.error) {
      console.error("[admin student registration] existing Auth account lookup failed:", existingAccount.error.message)
      return NextResponse.json({ error: "Unable to check the existing login account." }, { status: 503 })
    }
    if (existingAccount.loginEmailConflict) {
      return NextResponse.json(
        { error: "The generated student login email is already linked to another account." },
        { status: 409 }
      )
    }
    if (!existingAccount.user) {
      return NextResponse.json(
        { error: "An account with this phone number or email already exists." },
        { status: 409 }
      )
    }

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
        },
      }
    )
    if (updateError || !updated.user) {
      console.error("[admin student registration] orphan Auth account recovery failed:", {
        message: updateError?.message ?? "No user returned",
        status: updateError?.status,
        code: updateError?.code,
      })
      const emailConflict =
        updateError?.code === "email_exists" ||
        /email.*already|already.*email/i.test(updateError?.message ?? "")
      return NextResponse.json(
        {
          error: emailConflict
            ? "The generated student login email is already linked to another account."
            : "Could not prepare the existing student login. Check the server log for the Auth error details.",
        },
        { status: emailConflict ? 409 : 500 }
      )
    }
    userId = updated.user.id
  }

  const { data, error } = await supabaseAdmin.rpc("register_student", {
    p_user_id: userId,
    p_full_name: fullName,
    p_email: email || null,
    p_phone: normalizedPhone.nationalNumber,
    p_father_name: fatherName,
    p_father_phone: fatherPhone || null,
    p_course_slugs: [courseSlug],
    p_present_status: "Student",
    p_signature: fullName,
    p_payment_method: paymentMethod || "cash",
    p_payment_description: paymentReference || "Student account created by administrator",
    p_payment_amount: paidNow.amount,
    p_total_fee_override: totalFee,
    p_discount_amount: discountAmount,
    p_enrollment_date: enrollmentDate,
  })

  if (error) {
    const orphanRemoved = createdNewUser ? await discardOrphanAccount(userId) : false
    if (
      error.code === "23505" &&
      /phone.*already registered|already registered.*phone/i.test(error.message)
    ) {
      return NextResponse.json(
        { error: "A student is already registered with this phone number." },
        { status: 409 }
      )
    }
    console.error("[admin student registration] enrollment transaction failed:", {
      message: error.message,
      code: error.code,
      details: error.details,
      hint: error.hint,
    })

    const databaseFunctionOutdated = error.code === "PGRST202" || error.code === "PGRST203"
    const errorMessage = databaseFunctionOutdated
      ? "Student registration database setup is out of date. Apply the latest sql/supabase.sql, then retry."
      : createdNewUser
        ? orphanRemoved
          ? "Could not save the student and fee schedule. No new login account remains."
          : "Could not save the student and fee schedule, and the new login cleanup failed. Contact support before retrying."
        : "Could not save the student and fee schedule. The existing login account remains unlinked."
    return NextResponse.json(
      { error: errorMessage },
      { status: databaseFunctionOutdated ? 503 : 500 }
    )
  }

  const row = Array.isArray(data) ? data[0] : data
  return NextResponse.json({ success: true, studentId: row?.student_id ?? null, totalFee: row?.total_fee ?? totalFee })
}
