import { NextResponse } from "next/server"
import { databaseErrorResponse, noStoreJson, parsePage, withEventAdmin } from "@/lib/event-admin-api"
import { supabaseAdmin } from "@/lib/supabase-admin"
import type { AdminUser, AdminUserPage } from "@/lib/user-management"

const PAGE_SIZE = 25

type ProfileRow = {
  user_id: string
  full_name: string
}

type RegistrationRow = {
  auth_user_id: string
}

export async function GET(request: Request) {
  return withEventAdmin(request, "admin users", async () => {
    const page = parsePage(new URL(request.url).searchParams)
    if (page === null) {
      return NextResponse.json({ error: "Invalid users page." }, { status: 400 })
    }

    const { data, error } = await supabaseAdmin.auth.admin.listUsers({
      page,
      perPage: PAGE_SIZE,
    })
    if (error) {
      console.error("[admin users] account lookup failed:", error.message)
      return noStoreJson({ error: "Users could not be loaded right now." }, 500)
    }

    const userIds = data.users.map((user) => user.id)
    if (userIds.length === 0) {
      const emptyPage: AdminUserPage = { items: [], page, pageSize: PAGE_SIZE, hasMore: false }
      return noStoreJson(emptyPage)
    }

    const adminsResult = await supabaseAdmin
      .from("admins")
      .select("user_id")
      .in("user_id", userIds)
    if (adminsResult.error) {
      return databaseErrorResponse(adminsResult.error, "admin users")
    }

    const adminIds = new Set(
      (adminsResult.data ?? []).map((admin) => admin.user_id),
    )
    const users = data.users.filter((user) => !adminIds.has(user.id))
    if (users.length === 0) {
      const emptyPage: AdminUserPage = {
        items: [],
        page,
        pageSize: PAGE_SIZE,
        hasMore: data.users.length === PAGE_SIZE,
      }
      return noStoreJson(emptyPage)
    }

    const visibleUserIds = users.map((user) => user.id)
    const [profilesResult, registrationsResult] = await Promise.all([
      supabaseAdmin
        .from("event_participant_profiles")
        .select("user_id,full_name")
        .in("user_id", visibleUserIds),
      supabaseAdmin
        .from("event_registrations")
        .select("auth_user_id")
        .in("auth_user_id", visibleUserIds),
    ])

    if (profilesResult.error) {
      return databaseErrorResponse(profilesResult.error, "admin users")
    }
    if (registrationsResult.error) {
      return databaseErrorResponse(registrationsResult.error, "admin users")
    }

    const profileNames = new Map(
      ((profilesResult.data ?? []) as ProfileRow[]).map((profile) => [
        profile.user_id,
        profile.full_name,
      ]),
    )
    const registrationCounts = new Map<string, number>()
    for (const registration of (registrationsResult.data ?? []) as RegistrationRow[]) {
      registrationCounts.set(
        registration.auth_user_id,
        (registrationCounts.get(registration.auth_user_id) ?? 0) + 1,
      )
    }

    const items: AdminUser[] = users.map((user) => {
      const metadataName = user.user_metadata.full_name
      const fullName = profileNames.get(user.id) ??
        (typeof metadataName === "string" ? metadataName.trim() : "")

      return {
        id: user.id,
        email: user.email ?? null,
        fullName,
        createdAt: user.created_at,
        eventCount: registrationCounts.get(user.id) ?? 0,
      }
    })
    const result: AdminUserPage = {
      items,
      page,
      pageSize: PAGE_SIZE,
      hasMore: data.users.length === PAGE_SIZE,
    }

    return noStoreJson(result)
  })
}
