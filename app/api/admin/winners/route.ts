import { NextResponse } from "next/server"
import {
  bodyText,
  databaseErrorResponse,
  isUuid,
  noStoreJson,
  readJsonObject,
  withEventAdmin,
} from "@/lib/event-admin-api"
import { supabaseAdmin } from "@/lib/supabase-admin"
import type { EventWinner, WinnerStatus } from "@/lib/event-management"

type Relation<T> = T | T[] | null
type WinnerRow = {
  id: string
  event_id: string
  registration_id: string
  position: number
  award_title: string | null
  status: WinnerStatus
  events: Relation<{ title: string; event_date: string }>
  event_registrations: Relation<{ participant_name: string; participant_email: string }>
}

function one<T>(value: Relation<T> | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

function toWinner(row: WinnerRow): EventWinner {
  const event = one(row.events)
  const registration = one(row.event_registrations)
  return {
    id: row.id,
    eventId: row.event_id,
    eventTitle: event?.title ?? "Event unavailable",
    eventDate: event?.event_date ?? "",
    registrationId: row.registration_id,
    participantName: registration?.participant_name ?? "Participant unavailable",
    participantEmail: registration?.participant_email ?? "",
    position: row.position,
    awardTitle: row.award_title,
    status: row.status,
  }
}

export async function GET(request: Request) {
  return withEventAdmin(request, "admin event winners", async () => {
    const { data, error } = await supabaseAdmin
      .from("event_winners")
      .select("id,event_id,registration_id,position,award_title,status,events(title,event_date),event_registrations(participant_name,participant_email)")
      .order("event_id", { ascending: true })
      .order("position", { ascending: true })

    if (error) return databaseErrorResponse(error, "admin event winners")
    return noStoreJson({ items: ((data ?? []) as WinnerRow[]).map(toWinner) })
  })
}

export async function POST(request: Request) {
  return withEventAdmin(request, "admin event winner create", async () => {
    const parsed = await readJsonObject(request)
    if (!parsed.ok) return parsed.response

    const eventId = bodyText(parsed.body, "eventId")
    const registrationId = bodyText(parsed.body, "registrationId")
    const awardTitle = bodyText(parsed.body, "awardTitle")
    const position = typeof parsed.body.position === "number" ? parsed.body.position : Number.NaN
    if (!isUuid(eventId) || !isUuid(registrationId)) {
      return NextResponse.json({ error: "Select a valid event and participant." }, { status: 400 })
    }
    if (!Number.isInteger(position) || position < 1 || position > 1000) {
      return NextResponse.json({ error: "Enter a winner position from 1 to 1000." }, { status: 400 })
    }
    if (awardTitle.length > 120) {
      return NextResponse.json({ error: "Award title must be 120 characters or fewer." }, { status: 400 })
    }

    const { data, error } = await supabaseAdmin
      .from("event_winners")
      .insert({
        event_id: eventId,
        registration_id: registrationId,
        position,
        award_title: awardTitle || null,
        status: "draft",
      })
      .select("id")
      .single()

    if (error) return databaseErrorResponse(error, "admin event winner create")
    return noStoreJson({ id: data.id }, 201)
  })
}

export async function PATCH(request: Request) {
  return withEventAdmin(request, "admin event winner update", async () => {
    const parsed = await readJsonObject(request)
    if (!parsed.ok) return parsed.response

    const id = bodyText(parsed.body, "id")
    const status = bodyText(parsed.body, "status")
    if (!isUuid(id)) return NextResponse.json({ error: "Choose a valid winner." }, { status: 400 })
    if (status !== "draft" && status !== "published") {
      return NextResponse.json({ error: "Choose a valid winner status." }, { status: 400 })
    }

    const { data, error } = await supabaseAdmin
      .from("event_winners")
      .update({ status })
      .eq("id", id)
      .select("id,status")
      .maybeSingle()

    if (error) return databaseErrorResponse(error, "admin event winner update")
    if (!data) return NextResponse.json({ error: "Winner not found." }, { status: 404 })
    return noStoreJson({ item: data })
  })
}
