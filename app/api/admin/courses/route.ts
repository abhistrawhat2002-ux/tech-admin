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
import type { AcademicCourse } from "@/lib/event-management"

export async function GET(request: Request) {
  return withEventAdmin(request, "admin academic courses", async () => {
    const { data, error } = await supabaseAdmin
      .from("academic_courses")
      .select("id,name,code,is_active")
      .order("name", { ascending: true })

    if (error) return databaseErrorResponse(error, "admin academic courses")
    const items: AcademicCourse[] = (data ?? []).map((course) => ({
      id: course.id,
      name: course.name,
      code: course.code,
      isActive: course.is_active,
    }))
    return noStoreJson({ items })
  })
}

export async function POST(request: Request) {
  return withEventAdmin(request, "admin academic courses", async () => {
    const parsed = await readJsonObject(request)
    if (!parsed.ok) return parsed.response

    const name = bodyText(parsed.body, "name")
    const code = bodyText(parsed.body, "code")
    if (!name || name.length > 120 || code.length > 32) {
      return NextResponse.json({ error: "Enter a course name up to 120 characters and a code up to 32 characters." }, { status: 400 })
    }

    const { data, error } = await supabaseAdmin
      .from("academic_courses")
      .insert({ name, code: code || null })
      .select("id,name,code,is_active")
      .single()

    if (error) return databaseErrorResponse(error, "admin academic courses")
    return noStoreJson({
      item: {
        id: data.id,
        name: data.name,
        code: data.code,
        isActive: data.is_active,
      } satisfies AcademicCourse,
    }, 201)
  })
}

export async function PATCH(request: Request) {
  return withEventAdmin(request, "admin academic courses", async () => {
    const parsed = await readJsonObject(request)
    if (!parsed.ok) return parsed.response

    const id = bodyText(parsed.body, "id")
    const name = bodyText(parsed.body, "name")
    const code = bodyText(parsed.body, "code")
    const isActive = parsed.body.isActive
    if (!isUuid(id)) return NextResponse.json({ error: "Choose a valid course." }, { status: 400 })
    if (!name || name.length > 120 || code.length > 32 || typeof isActive !== "boolean") {
      return NextResponse.json({ error: "Enter a valid course name, code, and active status." }, { status: 400 })
    }

    const { data, error } = await supabaseAdmin
      .from("academic_courses")
      .update({ name, code: code || null, is_active: isActive })
      .eq("id", id)
      .select("id,name,code,is_active")
      .maybeSingle()

    if (error) return databaseErrorResponse(error, "admin academic courses")
    if (!data) return NextResponse.json({ error: "Course not found." }, { status: 404 })

    const item: AcademicCourse = {
      id: data.id,
      name: data.name,
      code: data.code,
      isActive: data.is_active,
    }
    return noStoreJson({ item })
  })
}
