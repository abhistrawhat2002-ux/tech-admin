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
import { isValidDateOnly } from "@/lib/date-only"
import type { EventPayment, EventPaymentStatus, PagedResult } from "@/lib/event-management"

const PAGE_SIZE = 25
const EXPORT_BATCH_SIZE = 1000
const EXPORT_LIMIT = 50_000
const PAYMENT_STATUSES = new Set<string>(["pending", "success", "failed", "expired", "not_required"])

type Relation<T> = T | T[] | null
type PaymentRow = {
  id: string
  registration_id: string
  amount: number
  status: EventPaymentStatus
  transaction_id: string | null
  created_at: string
  verified_at: string | null
  event_registrations: Relation<{
    id: string
    event_id: string
    participant_name: string
    participant_email: string
    events: Relation<{
      title: string
      department_id: string
      departments: Relation<{ name: string }>
    }>
  }>
}

function one<T>(value: Relation<T> | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

function toPayment(row: PaymentRow): EventPayment {
  const registration = one(row.event_registrations)
  const event = one(registration?.events)
  const department = one(event?.departments)
  return {
    id: row.id,
    registrationId: row.registration_id,
    eventId: registration?.event_id ?? "",
    participantName: registration?.participant_name ?? "Participant unavailable",
    participantEmail: registration?.participant_email ?? "",
    eventTitle: event?.title ?? "Event unavailable",
    departmentName: department?.name ?? "Department unavailable",
    amount: Number(row.amount),
    status: row.status,
    transactionId: row.transaction_id,
    date: row.created_at,
    verifiedAt: row.verified_at,
  }
}

function csvCell(value: string | number | null) {
  const text = value === null ? "" : String(value)
  return `"${text.replace(/"/g, '""')}"`
}

export async function GET(request: Request) {
  return withEventAdmin(request, "admin event payments", async () => {
    const params = new URL(request.url).searchParams
    const exportCsv = params.get("format") === "csv"
    const page = parsePage(params)
    if (!exportCsv && page === null) {
      return NextResponse.json({ error: "Invalid payments page." }, { status: 400 })
    }

    const status = params.get("status") ?? "all"
    const eventId = params.get("eventId") ?? "all"
    const departmentId = params.get("departmentId") ?? "all"
    const fromDate = params.get("fromDate") ?? ""
    const toDate = params.get("toDate") ?? ""
    if (status !== "all" && !PAYMENT_STATUSES.has(status)) {
      return NextResponse.json({ error: "Choose a valid payment status." }, { status: 400 })
    }
    if (eventId !== "all" && !isUuid(eventId)) {
      return NextResponse.json({ error: "Choose a valid event." }, { status: 400 })
    }
    if (departmentId !== "all" && !isUuid(departmentId)) {
      return NextResponse.json({ error: "Choose a valid department." }, { status: 400 })
    }
    if ((fromDate && !isValidDateOnly(fromDate)) || (toDate && !isValidDateOnly(toDate))) {
      return NextResponse.json({ error: "Enter valid payment date filters." }, { status: 400 })
    }
    if (fromDate && toDate && fromDate > toDate) {
      return NextResponse.json({ error: "The start date must be on or before the end date." }, { status: 400 })
    }

    const search = sanitizeSearchTerm(params.get("search") ?? "")
    const buildQuery = () => {
      let query = supabaseAdmin
        .from("event_payments")
        .select(
          "id,registration_id,amount,status,transaction_id,created_at,verified_at,event_registrations!inner(id,event_id,participant_name,participant_email,events!inner(title,department_id,departments(name)))",
          { count: "exact" }
        )
        .order("created_at", { ascending: false })
        .order("id", { ascending: false })

      if (status !== "all") query = query.eq("status", status)
      if (eventId !== "all") query = query.eq("event_registrations.event_id", eventId)
      if (departmentId !== "all") query = query.eq("event_registrations.events.department_id", departmentId)
      if (fromDate) query = query.gte("created_at", `${fromDate}T00:00:00.000Z`)
      if (toDate) query = query.lte("created_at", `${toDate}T23:59:59.999Z`)
      if (search) {
        query = query.or(
          `transaction_id.ilike.%${search}%,event_registrations.participant_name.ilike.%${search}%,event_registrations.participant_email.ilike.%${search}%`
        )
      }
      return query
    }

    if (exportCsv) {
      const { data: firstBatch, error, count } = await buildQuery().range(0, EXPORT_BATCH_SIZE - 1)
      if (error) return databaseErrorResponse(error, "admin event payment export")
      if ((count ?? 0) > EXPORT_LIMIT) {
        return NextResponse.json(
          { error: "This export exceeds 50,000 rows. Narrow the filters and try again." },
          { status: 413 }
        )
      }

      const rows = [...((firstBatch ?? []) as PaymentRow[])]
      for (let offset = EXPORT_BATCH_SIZE; offset < (count ?? 0); offset += EXPORT_BATCH_SIZE) {
        const { data, error: batchError } = await buildQuery().range(offset, offset + EXPORT_BATCH_SIZE - 1)
        if (batchError) return databaseErrorResponse(batchError, "admin event payment export")
        rows.push(...((data ?? []) as PaymentRow[]))
      }

      const records = rows.map(toPayment)
      const csv = [
        ["Participant", "Event", "Department", "Amount", "Status", "Transaction ID", "Date"].map(csvCell).join(","),
        ...records.map((payment) => [
          payment.participantName,
          payment.eventTitle,
          payment.departmentName,
          payment.amount.toFixed(2),
          payment.status,
          payment.transactionId,
          payment.date,
        ].map(csvCell).join(",")),
      ].join("\r\n")

      return new Response(`\uFEFF${csv}`, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": 'attachment; filename="event-payments.csv"',
          "Cache-Control": "private, no-store",
        },
      })
    }

    const requestedPage = page ?? 1
    const { data, error, count } = await buildQuery()
      .range((requestedPage - 1) * PAGE_SIZE, requestedPage * PAGE_SIZE - 1)
    if (error) return databaseErrorResponse(error, "admin event payments")

    const total = count ?? 0
    const result: PagedResult<EventPayment> = {
      items: ((data ?? []) as PaymentRow[]).map(toPayment),
      page: requestedPage,
      pageSize: PAGE_SIZE,
      total,
      totalPages: Math.max(1, Math.ceil(total / PAGE_SIZE)),
    }
    return noStoreJson(result)
  })
}

export async function PATCH(request: Request) {
  return withEventAdmin(request, "admin event payment review", async (userId) => {
    const parsed = await readJsonObject(request)
    if (!parsed.ok) return parsed.response

    const id = bodyText(parsed.body, "id")
    const status = bodyText(parsed.body, "status")
    const transactionId = bodyText(parsed.body, "transactionId")
    if (!isUuid(id)) return NextResponse.json({ error: "Choose a valid payment." }, { status: 400 })
    if (!["pending", "success", "failed", "expired"].includes(status)) {
      return NextResponse.json({ error: "Choose a valid review status." }, { status: 400 })
    }
    if (transactionId.length > 120) {
      return NextResponse.json({ error: "Transaction ID must be 120 characters or fewer." }, { status: 400 })
    }
    if (status === "success" && transactionId.length < 4) {
      return NextResponse.json({ error: "Enter the transaction reference before verifying payment." }, { status: 400 })
    }

    const { data, error } = await supabaseAdmin
      .from("event_payments")
      .update({
        status,
        transaction_id: transactionId || null,
        verified_by: status === "success" ? userId : null,
        verified_at: status === "success" ? new Date().toISOString() : null,
      })
      .eq("id", id)
      .select("id,status,transaction_id,verified_at")
      .maybeSingle()

    if (error) return databaseErrorResponse(error, "admin event payment review")
    if (!data) return NextResponse.json({ error: "Payment not found." }, { status: 404 })
    return noStoreJson({ item: data })
  })
}
