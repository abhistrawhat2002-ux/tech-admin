import { NextResponse } from "next/server"
import { isValidDateOnly } from "@/lib/date-only"
import {
  defaultEventDisplayDetails,
  parseEventDisplayDetails,
} from "@/lib/event-details"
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
  AdminEvent,
  EventDisplayDetails,
  EventStatus,
  PagedResult,
  TeamFormat,
} from "@/lib/event-management"

const PAGE_SIZE = 20
const EVENT_STATUSES: EventStatus[] = ["draft", "published", "closed", "completed"]
const TEAM_FORMATS: TeamFormat[] = ["individual", "up-to-two", "exactly-two", "two-or-three", "demo-team"]

type EventRow = {
  id: string
  title: string
  category: string
  department_id: string
  description: string
  fee: number
  event_date: string
  venue: string
  capacity: number
  registration_deadline: string
  poster_url: string | null
  team_format: TeamFormat
  display_details: EventDisplayDetails
  status: EventStatus
  departments: { name: string } | { name: string }[] | null
  event_registrations: { count: number }[]
}

type EventFields = {
  title: string
  category: string
  departmentId: string
  description: string
  fee: number
  eventDate: string
  venue: string
  capacity: number
  registrationDeadline: string
  teamFormat: TeamFormat
  displayDetails: EventDisplayDetails
}

function isTeamFormat(value: string): value is TeamFormat {
  return TEAM_FORMATS.includes(value as TeamFormat)
}

function isEventStatus(value: string): value is EventStatus {
  return EVENT_STATUSES.includes(value as EventStatus)
}

function parseEventFields(body: Record<string, unknown>): EventFields | null {
  const title = bodyText(body, "title")
  const category = bodyText(body, "category") || "General"
  const departmentId = bodyText(body, "departmentId")
  const description = bodyText(body, "description")
  const venue = bodyText(body, "venue")
  const eventDate = bodyText(body, "eventDate")
  const deadlineInput = bodyText(body, "registrationDeadline")
  const teamFormat = bodyText(body, "teamFormat") || "individual"
  const fee = typeof body.fee === "number" ? body.fee : Number.NaN
  const capacity = typeof body.capacity === "number" ? body.capacity : Number.NaN
  const displayDetails = parseEventDisplayDetails(body.displayDetails)
  const deadlineTimestamp = Date.parse(deadlineInput)
  const hasExplicitTimeZone = /(?:Z|[+-]\d{2}:\d{2})$/i.test(deadlineInput)
  const eventDayEnd = Date.parse(`${eventDate}T23:59:59+05:30`)

  if (
    !title || title.length > 200 ||
    !category || category.length > 80 ||
    !isUuid(departmentId) ||
    !isTeamFormat(teamFormat) ||
    description.length > 5000 ||
    !venue || venue.length > 200 ||
    !isValidDateOnly(eventDate) ||
    !Number.isFinite(deadlineTimestamp) || !hasExplicitTimeZone ||
    deadlineTimestamp > eventDayEnd ||
    !Number.isFinite(fee) || fee < 0 || fee > 1_000_000 ||
    !Number.isInteger(capacity) || capacity < 1 || capacity > 1_000_000 ||
    !displayDetails
  ) {
    return null
  }

  return {
    title,
    category,
    departmentId,
    description,
    fee,
    eventDate,
    venue,
    capacity,
    registrationDeadline: new Date(deadlineTimestamp).toISOString(),
    teamFormat,
    displayDetails,
  }
}

function toAdminEvent(row: EventRow): AdminEvent {
  const department = Array.isArray(row.departments) ? row.departments[0] : row.departments
  return {
    id: row.id,
    title: row.title,
    category: row.category,
    departmentId: row.department_id,
    departmentName: department?.name ?? "Department unavailable",
    description: row.description,
    fee: Number(row.fee),
    eventDate: row.event_date,
    venue: row.venue,
    capacity: row.capacity,
    registrationDeadline: row.registration_deadline,
    posterUrl: row.poster_url,
    teamFormat: row.team_format,
    displayDetails:
      parseEventDisplayDetails(row.display_details) ?? defaultEventDisplayDetails({
        title: row.title,
        category: row.category,
        description: row.description,
        eventDate: row.event_date,
        venue: row.venue,
      }),
    status: row.status,
    registrationCount: row.event_registrations[0]?.count ?? 0,
  }
}

export async function GET(request: Request) {
  return withEventAdmin(request, "admin events", async () => {
    const params = new URL(request.url).searchParams
    const page = parsePage(params)
    if (page === null) return NextResponse.json({ error: "Invalid events page." }, { status: 400 })

    const status = params.get("status") ?? "all"
    const departmentId = params.get("departmentId") ?? "all"
    if (status !== "all" && !isEventStatus(status)) {
      return NextResponse.json({ error: "Choose a valid event status." }, { status: 400 })
    }
    if (departmentId !== "all" && !isUuid(departmentId)) {
      return NextResponse.json({ error: "Choose a valid department." }, { status: 400 })
    }

    let query = supabaseAdmin
      .from("events")
      .select(
        "id,title,category,department_id,description,fee,event_date,venue,capacity,registration_deadline,poster_url,team_format,display_details,status,departments(name),event_registrations(count)",
        { count: "exact" }
      )
      .order("event_date", { ascending: false })
      .range((page - 1) * PAGE_SIZE, page * PAGE_SIZE - 1)

    if (status !== "all") query = query.eq("status", status)
    if (departmentId !== "all") query = query.eq("department_id", departmentId)

    const search = sanitizeSearchTerm(params.get("search") ?? "")
    if (search) query = query.ilike("title", `%${search}%`)

    const { data, error, count } = await query
    if (error) return databaseErrorResponse(error, "admin events")

    const total = count ?? 0
    const result: PagedResult<AdminEvent> = {
      items: ((data ?? []) as EventRow[]).map(toAdminEvent),
      page,
      pageSize: PAGE_SIZE,
      total,
      totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    }
    return noStoreJson(result)
  })
}

export async function POST(request: Request) {
  return withEventAdmin(request, "admin events", async () => {
    const parsed = await readJsonObject(request)
    if (!parsed.ok) return parsed.response

    const fields = parseEventFields(parsed.body)
    if (!fields) {
      return NextResponse.json({ error: "Enter valid event details, including a deadline no later than the event date in IST." }, { status: 400 })
    }
    const status = parsed.body.status === undefined ? "draft" : parsed.body.status
    if (status !== "draft" && status !== "published") {
      return NextResponse.json({ error: "New events can only be saved as drafts or published." }, { status: 400 })
    }
    if (status === "published" && Date.parse(fields.registrationDeadline) <= Date.now()) {
      return NextResponse.json({ error: "Set a future registration deadline before publishing." }, { status: 400 })
    }

    const { data: department, error: departmentError } = await supabaseAdmin
      .from("departments")
      .select("id")
      .eq("id", fields.departmentId)
      .maybeSingle()
    if (departmentError) return databaseErrorResponse(departmentError, "admin events")
    if (!department) return NextResponse.json({ error: "Select an existing department." }, { status: 400 })

    const { data, error } = await supabaseAdmin
      .from("events")
      .insert({
        title: fields.title,
        category: fields.category,
        department_id: fields.departmentId,
        description: fields.description,
        fee: fields.fee,
        event_date: fields.eventDate,
        venue: fields.venue,
        capacity: fields.capacity,
        registration_deadline: fields.registrationDeadline,
        team_format: fields.teamFormat,
        display_details: fields.displayDetails,
        status,
      })
      .select("id")
      .single()

    if (error) return databaseErrorResponse(error, "admin events")
    return noStoreJson({ id: data.id }, 201)
  })
}
