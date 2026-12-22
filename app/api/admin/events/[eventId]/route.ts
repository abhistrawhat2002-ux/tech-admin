import { NextResponse } from "next/server"
import {
  defaultEventDisplayDetails,
  parseEventDisplayDetails,
} from "@/lib/event-details"
import {
  bodyText,
  databaseErrorResponse,
  isUuid,
  noStoreJson,
  readJsonObject,
  withEventAdmin,
} from "@/lib/event-admin-api"
import { supabaseAdmin } from "@/lib/supabase-admin"
import type {
  EventStatus,
  TeamFormat,
} from "@/lib/event-management"
import { isValidDateOnly } from "@/lib/date-only"

const STATUS_TRANSITIONS: Record<EventStatus, EventStatus[]> = {
  draft: ["published"],
  published: ["draft", "closed"],
  closed: ["published", "completed"],
  completed: [],
}

const EVENT_STATUSES = new Set<string>(["draft", "published", "closed", "completed"])
const TEAM_FORMATS = new Set<string>(["individual", "up-to-two", "exactly-two", "two-or-three", "demo-team"])

function isTeamFormat(value: string): value is TeamFormat {
  return TEAM_FORMATS.has(value)
}

function isEventStatus(value: string): value is EventStatus {
  return EVENT_STATUSES.has(value)
}

function parseUpdateFields(body: Record<string, unknown>) {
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
  const eventDayEnd = Date.parse(`${eventDate}T23:59:59+05:30`)

  if (
    !title || title.length > 200 ||
    !category || category.length > 80 ||
    !isUuid(departmentId) ||
    !isTeamFormat(teamFormat) ||
    description.length > 5000 ||
    !venue || venue.length > 200 ||
    !isValidDateOnly(eventDate) ||
    !/(?:Z|[+-]\d{2}:\d{2})$/i.test(deadlineInput) ||
    !Number.isFinite(deadlineTimestamp) ||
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
    department_id: departmentId,
    description,
    fee,
    event_date: eventDate,
    venue,
    capacity,
    registration_deadline: new Date(deadlineTimestamp).toISOString(),
    team_format: teamFormat,
    display_details: displayDetails,
  }
}

export async function GET(
  request: Request,
  context: { params: Promise<{ eventId: string }> }
) {
  return withEventAdmin(request, "admin event detail", async () => {
    const { eventId } = await context.params
    if (!isUuid(eventId)) return NextResponse.json({ error: "Choose a valid event." }, { status: 400 })

    const { data, error } = await supabaseAdmin
      .from("events")
      .select("id,title,category,department_id,description,fee,event_date,venue,capacity,registration_deadline,poster_url,team_format,display_details,status,departments(name)")
      .eq("id", eventId)
      .maybeSingle()

    if (error) return databaseErrorResponse(error, "admin event detail")
    if (!data) return NextResponse.json({ error: "Event not found." }, { status: 404 })
    const row = data as typeof data & { departments: { name: string } | null }
    return noStoreJson({
      item: {
        id: row.id,
        title: row.title,
        category: row.category,
        departmentId: row.department_id,
        departmentName: row.departments?.name ?? "",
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
        registrationCount: 0,
      },
    })
  })
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ eventId: string }> }
) {
  return withEventAdmin(request, "admin event update", async () => {
    const { eventId } = await context.params
    if (!isUuid(eventId)) return NextResponse.json({ error: "Choose a valid event." }, { status: 400 })

    const parsed = await readJsonObject(request)
    if (!parsed.ok) return parsed.response
    const body = parsed.body

    const { data: current, error: currentError } = await supabaseAdmin
      .from("events")
      .select("id,status,registration_deadline")
      .eq("id", eventId)
      .maybeSingle()
    if (currentError) return databaseErrorResponse(currentError, "admin event update")
    if (!current) return NextResponse.json({ error: "Event not found." }, { status: 404 })

    const update: Record<string, string | number | null> = {}
    const status = typeof body.status === "string" ? body.status : ""
    if (status) {
      if (!isEventStatus(status)) return NextResponse.json({ error: "Choose a valid event status." }, { status: 400 })
      if (!STATUS_TRANSITIONS[current.status as EventStatus].includes(status)) {
        return NextResponse.json({ error: `An event cannot move from ${current.status} to ${status}.` }, { status: 409 })
      }
      update.status = status
    }

    const hasEventFields = [
      "title", "category", "departmentId", "description", "fee",
      "eventDate", "venue", "capacity", "registrationDeadline", "teamFormat",
      "displayDetails",
    ].some((key) => key in body)
    if (hasEventFields) {
      const fields = parseUpdateFields(body)
      if (!fields) {
        return NextResponse.json({ error: "Enter valid event details, including a deadline no later than the event date in IST." }, { status: 400 })
      }
      const { data: department, error: departmentError } = await supabaseAdmin
        .from("departments")
        .select("id")
        .eq("id", fields.department_id)
        .maybeSingle()
      if (departmentError) return databaseErrorResponse(departmentError, "admin event update")
      if (!department) return NextResponse.json({ error: "Select an existing department." }, { status: 400 })
      Object.assign(update, fields)
    }

    if (status === "published") {
      const effectiveDeadline =
        typeof update.registration_deadline === "string"
          ? update.registration_deadline
          : current.registration_deadline
      if (Date.parse(effectiveDeadline) <= Date.now()) {
        return NextResponse.json({ error: "Set a future registration deadline before publishing." }, { status: 400 })
      }
    }

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: "No event changes were provided." }, { status: 400 })
    }

    const { data, error } = await supabaseAdmin
      .from("events")
      .update(update)
      .eq("id", eventId)
      .select("id,status")
      .single()
    if (error) return databaseErrorResponse(error, "admin event update")
    return noStoreJson({ item: data })
  })
}
