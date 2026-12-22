"use client"

import { useState, type FormEvent } from "react"
import { BookOpen, Pencil, Plus } from "lucide-react"
import { AdminPageHeader } from "@/components/admin/event-admin-ui"
import { LoadingIndicator } from "@/components/ui/loading-indicator"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { adminApiFetch, useAdminApi } from "@/lib/admin-api-client"
import type { AcademicCourse } from "@/lib/event-management"

type CoursesResponse = { items: AcademicCourse[] }

export default function CoursesPage() {
  const { data, loading, error, refresh } = useAdminApi<CoursesResponse>("/api/admin/courses")
  const [editingId, setEditingId] = useState("")
  const [name, setName] = useState("")
  const [code, setCode] = useState("")
  const [editingIsActive, setEditingIsActive] = useState(true)
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const courses = data?.items ?? []

  function editCourse(course: AcademicCourse) {
    setEditingId(course.id)
    setName(course.name)
    setCode(course.code ?? "")
    setEditingIsActive(course.isActive)
    setFormError(null)
  }

  function clearForm() {
    setEditingId("")
    setName("")
    setCode("")
    setEditingIsActive(true)
    setFormError(null)
  }

  async function submitCourse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setFormError(null)
    try {
      await adminApiFetch("/api/admin/courses", {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify({
          id: editingId || undefined,
          name,
          code,
          ...(editingId ? { isActive: editingIsActive } : {}),
        }),
      })
      clearForm()
      refresh()
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Could not save the course.")
    } finally {
      setSaving(false)
    }
  }

  async function setCourseActive(course: AcademicCourse, isActive: boolean) {
    setFormError(null)
    try {
      await adminApiFetch("/api/admin/courses", {
        method: "PATCH",
        body: JSON.stringify({ id: course.id, name: course.name, code: course.code ?? "", isActive }),
      })
      refresh()
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Could not update the course.")
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Courses" description="Active courses are offered on the public event registration form." />
      <Card>
        <CardContent>
          <form className="grid gap-4 sm:grid-cols-[1fr_1fr_auto]" onSubmit={submitCourse}>
            <div className="space-y-2">
              <Label htmlFor="course-name">Course name</Label>
              <Input id="course-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} placeholder="e.g. Computer Science" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="course-code">Course code (optional)</Label>
              <Input id="course-code" value={code} onChange={(event) => setCode(event.target.value)} maxLength={32} placeholder="e.g. CSE" />
            </div>
            <div className="flex gap-2 sm:items-end">
              <Button type="submit" disabled={saving} className="gap-2">
                {editingId ? <Pencil className="size-4" /> : <Plus className="size-4" />}
                {saving ? "Saving..." : editingId ? "Save changes" : "Add course"}
              </Button>
              {editingId && <Button type="button" variant="outline" onClick={clearForm}>Cancel</Button>}
            </div>
          </form>
          {formError && <p role="alert" className="mt-3 text-sm text-destructive">{formError}</p>}
        </CardContent>
      </Card>

      {error && (
        <div role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">
          {error} <Button variant="link" className="h-auto p-0" onClick={refresh}>Retry</Button>
        </div>
      )}
      {loading && <LoadingIndicator label="Loading courses..." />}
      {!loading && !error && courses.length === 0 && (
        <div className="rounded-xl border border-dashed px-5 py-10 text-center text-sm text-muted-foreground">
          No academic courses yet. Add one for participant records.
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {courses.map((course) => (
          <Card key={course.id}>
            <CardContent className="flex items-start gap-3">
              <span className="rounded-xl bg-primary/10 p-2.5 text-primary"><BookOpen className="size-5" /></span>
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold">{course.name}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{course.code || "No course code"}</p>
                <p className="mt-2 text-xs text-muted-foreground">{course.isActive ? "Active for registration" : "Inactive"}</p>
                <Button variant="link" className="h-auto px-0" onClick={() => editCourse(course)}>Edit</Button>
                <Button variant="link" className="h-auto px-2" onClick={() => setCourseActive(course, !course.isActive)}>
                  {course.isActive ? "Deactivate" : "Activate"}
                </Button>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
