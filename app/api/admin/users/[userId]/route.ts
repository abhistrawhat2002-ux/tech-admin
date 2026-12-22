import { NextResponse } from "next/server"
import { databaseErrorResponse, isUuid, noStoreJson, withEventAdmin } from "@/lib/event-admin-api"
import { supabaseAdmin } from "@/lib/supabase-admin"
import type { AdminUserDetails, AdminUserRegistration } from "@/lib/user-management"

type ProfileRow = {
  full_name: string
  year_of_study: string
  phone: string
}

type Relation<T> = T | T[] | null

type RegistrationRow = {
  id: string
  event_id: string
  participant_name: string
  participant_phone: string
  team_name: string | null
  fee_amount: number
  status: string
  registered_at: string
  events: Relation<{
    title: string
    event_date: string
    venue: string
    departments: Relation<{ name: string }>
  }>
  academic_courses: Relation<{ name: string }>
}

function one<T>(value: Relation<T> | undefined): T | null {
  if (Array.isArray(value)) return value[0] ?? null
  return value ?? null
}

export async function GET(
  request: Request,
  context: { params: Promise<{ userId: string }> },
) {
  return withEventAdmin(request, "admin user details", async () => {
    const { userId } = await context.params
    if (!isUuid(userId)) {
      return NextResponse.json({ error: "Choose a valid user." }, { status: 400 })
    }

    const { data: adminAccount, error: adminError } = await supabaseAdmin
      .from("admins")
      .select("user_id")
      .eq("user_id", userId)
      .maybeSingle()
    if (adminError) {
      return databaseErrorResponse(adminError, "admin user details")
    }
    if (adminAccount) {
      return NextResponse.json({ error: "User not found." }, { status: 404 })
    }

    const { data: userData, error: userError } =
      await supabaseAdmin.auth.admin.getUserById(userId)
    if (userError) {
      if (userError.status === 404) {
        return NextResponse.json({ error: "User not found." }, { status: 404 })
      }
      console.error("[admin user details] account lookup failed:", userError.message)
      return noStoreJson({ error: "User details could not be loaded right now." }, 500)
    }

    const [profileResult, registrationsResult] = await Promise.all([
      supabaseAdmin
        .from("event_participant_profiles")
        .select("full_name,year_of_study,phone")
        .eq("user_id", userId)
        .maybeSingle(),
      supabaseAdmin
        .from("event_registrations")
        .select(
          "id,event_id,participant_name,participant_phone,team_name,fee_amount,status,registered_at,events!inner(title,event_date,venue,departments(name)),academic_courses(name)",
        )
        .eq("auth_user_id", userId)
        .order("registered_at", { ascending: false }),
    ])

    if (profileResult.error) {
      return databaseErrorResponse(profileResult.error, "admin user details")
    }
    if (registrationsResult.error) {
      return databaseErrorResponse(registrationsResult.error, "admin user details")
    }

    const user = userData.user
    const profile = profileResult.data as ProfileRow | null
    const metadataName = user.user_metadata.full_name
    const registrations: AdminUserRegistration[] = (
      (registrationsResult.data ?? []) as RegistrationRow[]
    ).map((registration) => {
      const event = one(registration.events)
      const department = one(event?.departments)
      const course = one(registration.academic_courses)
      return {
        id: registration.id,
        eventId: registration.event_id,
        eventTitle: event?.title ?? "Event unavailable",
        departmentName: department?.name ?? "Department unavailable",
        eventDate: event?.event_date ?? "",
        venue: event?.venue ?? "",
        participantName: registration.participant_name,
        participantPhone: registration.participant_phone,
        teamName: registration.team_name,
        academicCourse: course?.name ?? null,
        feeAmount: Number(registration.fee_amount),
        status: registration.status,
        registeredAt: registration.registered_at,
      }
    })

    const result: AdminUserDetails = {
      id: user.id,
      email: user.email ?? null,
      fullName: profile?.full_name ??
        (typeof metadataName === "string" ? metadataName.trim() : ""),
      createdAt: user.created_at,
      profile: {
        yearOfStudy: profile?.year_of_study ?? null,
        phone: profile?.phone ?? null,
      },
      registrations,
    }

    return noStoreJson(result)
  })
}
