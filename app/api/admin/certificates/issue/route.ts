import { NextResponse } from "next/server"
import { authenticateAdminRequest, isSupabaseAdminConfigured, supabaseAdmin } from "@/lib/supabase-admin"

const CERTIFICATE_TYPES = new Set(["Completion", "Proficiency", "Module"])

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

function isDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value
}

export async function POST(request: Request) {
  const auth = await authenticateAdminRequest(request)
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status })
  }
  if (!isSupabaseAdminConfigured) {
    return NextResponse.json({ error: "Certificate issuance is unavailable right now." }, { status: 503 })
  }

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Malformed request body." }, { status: 400 })
  }
  if (!isRecord(body)) {
    return NextResponse.json({ error: "Malformed request body." }, { status: 400 })
  }

  const studentId = typeof body.studentId === "string" ? body.studentId.trim() : ""
  const courseSlug = typeof body.courseSlug === "string" ? body.courseSlug.trim() : ""
  const name = typeof body.name === "string" ? body.name.trim() : ""
  const type = typeof body.type === "string" ? body.type : ""
  const credentialId = typeof body.credentialId === "string" ? body.credentialId.trim() : ""
  const issuedDate = body.issuedDate
  const courseStartDate = body.courseStartDate
  const courseEndDate = body.courseEndDate
  const division = typeof body.division === "string" ? body.division.trim() : ""
  const printableSnapshot = typeof body.printableSnapshot === "string" ? body.printableSnapshot : ""

  if (!studentId || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(courseSlug) || !name || name.length > 200) {
    return NextResponse.json({ error: "Choose a valid student, course, and certificate title." }, { status: 400 })
  }
  if (!CERTIFICATE_TYPES.has(type)) {
    return NextResponse.json({ error: "Choose a valid certificate type." }, { status: 400 })
  }
  if (!/^TNGC\/\d+\/N$/i.test(credentialId)) {
    return NextResponse.json({ error: "A valid certificate number is required." }, { status: 400 })
  }
  if (!isDate(issuedDate) || !isDate(courseStartDate) || !isDate(courseEndDate)) {
    return NextResponse.json({ error: "Enter valid certificate and course dates." }, { status: 400 })
  }
  if (courseEndDate < courseStartDate || !division || division.length > 100) {
    return NextResponse.json({ error: "Enter valid course dates and certificate division." }, { status: 400 })
  }
  if (!printableSnapshot || printableSnapshot.length > 250_000) {
    return NextResponse.json({ error: "The printable certificate data is invalid." }, { status: 400 })
  }

  const [{ data: student, error: studentError }, { data: course, error: courseError }, { data: fees, error: feesError }] =
    await Promise.all([
      supabaseAdmin.from("students").select("id, full_name, father_name").eq("id", studentId).maybeSingle(),
      supabaseAdmin.from("courses").select("slug, name, certification, certifications").eq("slug", courseSlug).maybeSingle(),
      supabaseAdmin.from("fees").select("id, total_fee, paid_amount, pending_amount").eq("student_id", studentId).eq("course_slug", courseSlug),
    ])

  const lookupError = studentError ?? courseError ?? feesError
  if (lookupError) {
    console.error("[admin certificate issue] eligibility lookup failed:", lookupError.message)
    return NextResponse.json({ error: "Unable to validate certificate eligibility." }, { status: 503 })
  }
  if (!student || !course || !fees?.length) {
    return NextResponse.json({ error: "This student is not enrolled in the selected course." }, { status: 404 })
  }

  const configuredTitles = Array.isArray(course.certifications) && course.certifications.length > 0
    ? course.certifications
    : [course.certification && !/^course completion certificate$/i.test(course.certification)
        ? course.certification
        : course.name]
  if (!configuredTitles.includes(name)) {
    return NextResponse.json({ error: "This certificate title is not configured for the selected course." }, { status: 400 })
  }

  const feeIds = fees.map((fee) => fee.id)
  const { data: installments, error: installmentError } = await supabaseAdmin
    .from("fee_installments")
    .select("status")
    .in("fee_id", feeIds)
  if (installmentError) {
    console.error("[admin certificate issue] installment eligibility lookup failed:", installmentError.message)
    return NextResponse.json({ error: "Unable to validate certificate eligibility." }, { status: 503 })
  }

  const feesArePaid = fees.every((fee) =>
    Number(fee.total_fee) > 0 &&
    Number(fee.paid_amount) >= Number(fee.total_fee) &&
    Number(fee.pending_amount) <= 0
  )
  const scheduleIsPaid = !!installments?.length && installments.every((installment) => installment.status === "Paid")
  if (!feesArePaid || !scheduleIsPaid) {
    return NextResponse.json({ error: "The student must complete all course installments before a certificate can be issued." }, { status: 409 })
  }

  const { data: existingCertificate, error: existingError } = await supabaseAdmin
    .from("certificates")
    .select("id, status")
    .eq("student_id", studentId)
    .eq("course_slug", courseSlug)
    .eq("name", name)
    .maybeSingle()
  if (existingError) {
    console.error("[admin certificate issue] existing certificate lookup failed:", existingError.message)
    return NextResponse.json({ error: "Unable to check whether this certificate was already issued." }, { status: 503 })
  }
  if (existingCertificate?.status === "Issued") {
    return NextResponse.json({ error: "This certificate has already been issued." }, { status: 409 })
  }

  const certificateData = {
    student_name: student.full_name,
    name,
    type: type as "Completion" | "Proficiency" | "Module",
    credential_id: credentialId,
    issued_date: issuedDate,
    guardian_name: student.father_name,
    course_start_date: courseStartDate,
    course_end_date: courseEndDate,
    division,
    issued_by: auth.userId,
    status: "Issued" as const,
    printable_snapshot: printableSnapshot,
    updated_at: new Date().toISOString(),
  }

  const result = existingCertificate
    ? await supabaseAdmin.from("certificates").update(certificateData).eq("id", existingCertificate.id)
    : await supabaseAdmin.from("certificates").insert({
        id: `CERT-${new Date().toISOString().slice(0, 10)}-${crypto.randomUUID().replace(/-/g, "").slice(0, 8)}`,
        student_id: studentId,
        course_slug: courseSlug,
        ...certificateData,
      })

  if (result.error) {
    console.error("[admin certificate issue] certificate write failed:", result.error.message)
    return NextResponse.json({ error: "The certificate could not be saved. Please try again." }, { status: 500 })
  }

  return NextResponse.json({ success: true })
}
