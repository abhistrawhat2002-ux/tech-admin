import "server-only"

import { NextResponse } from "next/server"
import {
  authenticateAdminRequest,
  isSupabaseAdminConfigured,
} from "@/lib/supabase-admin"

export type EventAdminAccess =
  | { ok: true; userId: string }
  | { ok: false; response: NextResponse }

export async function withEventAdmin(
  request: Request,
  context: string,
  handler: (userId: string) => Promise<Response>
): Promise<Response> {
  const access = await requireEventAdmin(request)
  if (!access.ok) return access.response

  try {
    return await handler(access.userId)
  } catch (error) {
    return reportUnexpectedError(error, context)
  }
}

export async function requireEventAdmin(request: Request): Promise<EventAdminAccess> {
  if (!isSupabaseAdminConfigured) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Event management is unavailable right now. Check the server Supabase configuration." },
        { status: 503 }
      ),
    }
  }

  const authorization = await authenticateAdminRequest(request)
  if (!authorization.ok) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: authorization.error },
        { status: authorization.status }
      ),
    }
  }

  return { ok: true, userId: authorization.userId }
}

export function jsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export async function readJsonObject(
  request: Request,
  maxBytes?: number
): Promise<{ ok: true; body: Record<string, unknown> } | { ok: false; response: NextResponse }> {
  const contentLength = Number(request.headers.get("content-length"))
  if (maxBytes !== undefined && Number.isFinite(contentLength) && contentLength > maxBytes) {
    return {
      ok: false,
      response: NextResponse.json({ error: "The request body is too large." }, { status: 413 }),
    }
  }

  let body: unknown
  try {
    const rawBody = await request.text()
    if (maxBytes !== undefined && new TextEncoder().encode(rawBody).byteLength > maxBytes) {
      return {
        ok: false,
        response: NextResponse.json({ error: "The request body is too large." }, { status: 413 }),
      }
    }
    body = JSON.parse(rawBody)
  } catch {
    return {
      ok: false,
      response: NextResponse.json({ error: "Malformed request body." }, { status: 400 }),
    }
  }

  if (!jsonObject(body)) {
    return {
      ok: false,
      response: NextResponse.json({ error: "Malformed request body." }, { status: 400 }),
    }
  }

  return { ok: true, body }
}

export function bodyText(body: Record<string, unknown>, key: string): string {
  return typeof body[key] === "string" ? body[key].trim() : ""
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
}

export function sanitizeSearchTerm(value: string): string {
  return value.trim().slice(0, 80).replace(/[^\p{L}\p{M}\p{N}\s@._+-]/gu, "")
}

export function parsePage(params: URLSearchParams): number | null {
  const rawPage = params.get("page") ?? "1"
  if (!/^\d+$/.test(rawPage)) return null
  const page = Number(rawPage)
  return Number.isSafeInteger(page) && page >= 1 && page <= 100_000 ? page : null
}

export function databaseErrorResponse(
  error: { code?: string | null; message?: string | null },
  context: string
) {
  const code = error.code ?? ""
  console.error(`[${context}] database request failed (${code || "no code"}):`, error.message ?? "unknown error")

  if (["42P01", "42703", "42883", "PGRST202", "PGRST204", "PGRST205"].includes(code)) {
    return NextResponse.json(
      { error: "Event data is not available yet. Apply the updated sql/supabase.sql schema." },
      { status: 503, headers: { "Cache-Control": "private, no-store" } }
    )
  }
  if (code === "23505") {
    return NextResponse.json(
      { error: "A matching record already exists." },
      { status: 409, headers: { "Cache-Control": "private, no-store" } }
    )
  }
  if (code === "42501") {
    return NextResponse.json(
      { error: "This action is not permitted." },
      { status: 403, headers: { "Cache-Control": "private, no-store" } }
    )
  }
  if (["22023", "23503", "23514"].includes(code)) {
    return NextResponse.json(
      { error: error.message || "The submitted values are not valid." },
      { status: 400, headers: { "Cache-Control": "private, no-store" } }
    )
  }
  return NextResponse.json(
    { error: "The event data request could not be completed." },
    { status: 500, headers: { "Cache-Control": "private, no-store" } }
  )
}

export function noStoreJson(body: unknown, status = 200) {
  return NextResponse.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  })
}

export function reportUnexpectedError(error: unknown, context: string) {
  console.error(`[${context}] unexpected request failure:`, error)
  return noStoreJson({ error: "The event data request could not be completed." }, 500)
}
