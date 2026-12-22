import { NextResponse } from "next/server"
import {
  bodyText,
  databaseErrorResponse,
  isUuid,
  noStoreJson,
  parsePage,
  readJsonObject,
  sanitizeSearchTerm,
  withEventAdmin,
} from "@/lib/event-admin-api"
import { supabaseAdmin } from "@/lib/supabase-admin"
import type {
  EventPaymentStatus,
  EventRegistration,
  PagedResult,
  RegistrationStatus,
} from "@/lib/event-management"

const PAGE_SIZE = 25
const REGISTRATION_STATUSES = new Set<string>(["registered", "cancelled"])
const PAYMENT_STATUSES = new Set<string>(["pending", "success", "failed", "expired", "not_required"])
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

type Relation<T> = T | T[] | null
type TeamMember = {
  name: string
  rollNumber: string
  collegeName: string
  phone: string
}
type RegistrationRow = {
  id: string
  event_id: string
  participant_name: string
  participant_email: string
  participant_phone: string
  college_name: string | null
  team_name: string | null
  leader_roll_number: string | null
  leader_department: string | null
  leader_year: string | null
  organizer_notes: string | null
  team_members: TeamMember[]
  fee_amount: number
  status: RegistrationStatus
  registered_at: string
  events: Relation<{
    title: string
    departments: Relation<{ name: string }>
  }>
  academic_courses: Relation<{ name: string }>
  event_payments: Relation<{ status: EventPaymentStatus }>
}

function one<T>(value: Relation<T> | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

function toRegistration(row: RegistrationRow): EventRegistration {
  const event = one(row.events)
  const department = one(event?.departments)
  const course = one(row.academic_courses)
  const payment = one(row.event_payments)
  return {
    id: row.id,
    eventId: row.event_id,
    eventTitle: event?.title ?? "Event unavailable",
    departmentName: department?.name ?? "Department unavailable",
    participantName: row.participant_name,
    participantEmail: row.participant_email,
    participantPhone: row.participant_phone,
    academicCourse: course?.name ?? null,
    collegeName: row.college_name,
    teamName: row.team_name,
    leaderRollNumber: row.leader_roll_number,
    leaderDepartment: row.leader_department,
    leaderYear: row.leader_year,
    organizerNotes: row.organizer_notes,
    teamMembers: row.team_members ?? [],
    feeAmount: Number(row.fee_amount),
    status: row.status,
    registeredAt: row.registered_at,
    paymentStatus: payment?.status ?? "pending",
  }
}

export async function GET(request: Request) {
  return withEventAdmin(request, "admin event registrations", async () => {
    const params = new URL(request.url).searchParams
    const page = parsePage(params)
    if (page === null) return NextResponse.json({ error: "Invalid registrations page." }, { status: 400 })

    const eventId = params.get("eventId") ?? "all"
    const registrationStatus = params.get("status") ?? "all"
    const paymentStatus = params.get("paymentStatus") ?? "all"
    const eligibleOnly = params.get("eligibleOnly") === "true"
    if (eventId !== "all" && !isUuid(eventId)) {
      return NextResponse.json({ error: "Choose a valid event." }, { status: 400 })
    }
    if (registrationStatus !== "all" && !REGISTRATION_STATUSES.has(registrationStatus)) {
      return NextResponse.json({ error: "Choose a valid registration status." }, { status: 400 })
    }
    if (paymentStatus !== "all" && !PAYMENT_STATUSES.has(paymentStatus)) {
      return NextResponse.json({ error: "Choose a valid payment status." }, { status: 400 })
    }

    let query = supabaseAdmin
      .from("event_registrations")
      .select(
        "id,event_id,participant_name,participant_email,participant_phone,college_name,team_name,leader_roll_number,leader_department,leader_year,organizer_notes,team_members,fee_amount,status,registered_at,events!inner(title,departments(name)),academic_courses(name),event_payments!inner(status)",
        { count: "exact" }
      )
      .order("registered_at", { ascending: false })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)

    if (eventId !== "all") query = query.eq("event_id", eventId)
    if (registrationStatus !== "all") query = query.eq("status", registrationStatus)
    if (eligibleOnly) query = query.in("event_payments.status", ["success", "not_required"])
    else if (paymentStatus !== "all") query = query.eq("event_payments.status", paymentStatus)

    const search = sanitizeSearchTerm(params.get("search") ?? "")
    if (search) {
      query = query.or(
        `participant_name.ilike.%${search}%,participant_email.ilike.%${search}%,participant_phone.ilike.%${search}%`
      )
    }

    const { data, error, count } = await query
    if (error) return databaseErrorResponse(error, "admin event registrations")

    const total = count ?? 0
    const result: PagedResult<EventRegistration> = {
      items: ((data ?? []) as RegistrationRow[]).map(toRegistration),
      page,
      pageSize: PAGE_SIZE,
      total,
      totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    }
    return noStoreJson(result)
  })
}

export async function POST(request: Request) {
  return withEventAdmin(request, "admin event registration create", async () => {
    const parsed = await readJsonObject(request)
    if (!parsed.ok) return parsed.response

    const eventId = bodyText(parsed.body, "eventId")
    const participantName = bodyText(parsed.body, "participantName")
    const participantEmail = bodyText(parsed.body, "participantEmail").toLowerCase()
    const participantPhone = bodyText(parsed.body, "participantPhone")
    const academicCourseId = bodyText(parsed.body, "academicCourseId")

    if (!isUuid(eventId)) return NextResponse.json({ error: "Select a valid event." }, { status: 400 })
    if (!participantName || participantName.length > 160) {
      return NextResponse.json({ error: "Enter a participant name up to 160 characters." }, { status: 400 })
    }
    if (participantEmail.length > 320 || !EMAIL_PATTERN.test(participantEmail)) {
      return NextResponse.json({ error: "Enter a valid participant email address." }, { status: 400 })
    }
    if (!/^[+0-9 ()-]{5,32}$/.test(participantPhone)) {
      return NextResponse.json({ error: "Enter a valid participant phone number." }, { status: 400 })
    }
    if (academicCourseId && !isUuid(academicCourseId)) {
      return NextResponse.json({ error: "Select a valid academic course." }, { status: 400 })
    }
    if (academicCourseId) {
      const { data: course, error: courseError } = await supabaseAdmin
        .from("academic_courses")
        .select("id,is_active")
        .eq("id", academicCourseId)
        .maybeSingle()
      if (courseError) return databaseErrorResponse(courseError, "admin event registration create")
      if (!course || !course.is_active) {
        return NextResponse.json({ error: "Select an active academic course." }, { status: 400 })
      }
    }

    const { data, error } = await supabaseAdmin
      .from("event_registrations")
      .insert({
        event_id: eventId,
        participant_name: participantName,
        participant_email: participantEmail,
        participant_phone: participantPhone,
        academic_course_id: academicCourseId || null,
        status: "registered",
      })
      .select("id")
      .single()

    if (error) return databaseErrorResponse(error, "admin event registration create")
    return noStoreJson({ id: data.id }, 201)
  })
}

export async function PATCH(request: Request) {
  return withEventAdmin(request, "admin event registration update", async () => {
    const parsed = await readJsonObject(request)
    if (!parsed.ok) return parsed.response

    const id = bodyText(parsed.body, "id")
    const status = bodyText(parsed.body, "status")
    if (!isUuid(id)) return NextResponse.json({ error: "Choose a valid registration." }, { status: 400 })
    if (!REGISTRATION_STATUSES.has(status)) {
      return NextResponse.json({ error: "Choose a valid registration status." }, { status: 400 })
    }

    const { data, error } = await supabaseAdmin
      .from("event_registrations")
      .update({ status })
      .eq("id", id)
      .select("id,status")
      .maybeSingle()

    if (error) return databaseErrorResponse(error, "admin event registration update")
    if (!data) return NextResponse.json({ error: "Registration not found." }, { status: 404 })
    return noStoreJson({ item: data })
  })
}
