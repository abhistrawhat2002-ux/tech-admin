"use client"

import { useRouter } from "next/navigation"
import { useState, type FormEvent } from "react"
import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { AdminPageHeader } from "@/components/admin/event-admin-ui"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { LoadingIndicator } from "@/components/ui/loading-indicator"
import { adminApiFetch, useAdminApi } from "@/lib/admin-api-client"
import type { AcademicCourse, AdminEvent, PagedResult } from "@/lib/event-management"

type EventsResponse = PagedResult<AdminEvent>
type CoursesResponse = { items: AcademicCourse[] }

export function EventRegistrationForm() {
  const router = useRouter()
  const { data: eventData, loading: eventsLoading, error: eventsError } =
    useAdminApi<EventsResponse>("/api/admin/events?page=1&status=published")
  const { data: courseData, loading: coursesLoading, error: coursesError } =
    useAdminApi<CoursesResponse>("/api/admin/courses")
  const [eventId, setEventId] = useState("")
  const [participantName, setParticipantName] = useState("")
  const [participantEmail, setParticipantEmail] = useState("")
  const [participantPhone, setParticipantPhone] = useState("")
  const [academicCourseId, setAcademicCourseId] = useState("")
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setError(null)
    try {
      await adminApiFetch("/api/admin/registrations", {
        method: "POST",
        body: JSON.stringify({
          eventId,
          participantName,
          participantEmail,
          participantPhone,
          academicCourseId: academicCourseId || undefined,
        }),
      })
      router.push("/admin/registrations")
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not add this participant.")
    } finally {
      setSaving(false)
    }
  }

  const formLoading = eventsLoading || coursesLoading

  return (
    <div className="space-y-6">
      <Link href="/admin/registrations" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Back to registrations
      </Link>
      <AdminPageHeader title="Add participant" description="Create a registration for a published event. The fee is read from the event record." />
      {(eventsError || coursesError) && <p role="alert" className="text-sm text-destructive">{eventsError ?? coursesError}</p>}
      <Card>
        <CardContent>
          {formLoading ? <LoadingIndicator label="Loading event and course options..." className="py-4" /> : (
            <form onSubmit={submit} className="grid gap-5 sm:grid-cols-2">
              <div className="space-y-2 sm:col-span-2">
                <Label htmlFor="registration-event">Event</Label>
                <select id="registration-event" value={eventId} onChange={(event) => setEventId(event.target.value)} required className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                  <option value="" disabled>Select a published event</option>
                  {(eventData?.items ?? []).map((event) => <option key={event.id} value={event.id}>{event.title} · ₹{event.fee.toLocaleString("en-IN")}</option>)}
                </select>
              </div>
              <div className="space-y-2">
                <Label htmlFor="participant-name">Participant name</Label>
                <Input id="participant-name" value={participantName} onChange={(event) => setParticipantName(event.target.value)} required maxLength={160} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="participant-email">Email</Label>
                <Input id="participant-email" type="email" value={participantEmail} onChange={(event) => setParticipantEmail(event.target.value)} required maxLength={320} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="participant-phone">Phone</Label>
                <Input id="participant-phone" type="tel" value={participantPhone} onChange={(event) => setParticipantPhone(event.target.value)} required minLength={5} maxLength={32} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="participant-course">Academic course (optional)</Label>
                <select id="participant-course" value={academicCourseId} onChange={(event) => setAcademicCourseId(event.target.value)} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                  <option value="">Not specified</option>
                  {(courseData?.items ?? []).filter((course) => course.isActive).map((course) => <option key={course.id} value={course.id}>{course.name}</option>)}
                </select>
              </div>
              {error && <p role="alert" className="sm:col-span-2 text-sm text-destructive">{error}</p>}
              {(eventData?.items.length ?? 0) === 0 && <p className="sm:col-span-2 text-sm text-muted-foreground">No published events are open for registration.</p>}
              <div className="flex justify-end gap-2 sm:col-span-2">
                <Link href="/admin/registrations"><Button type="button" variant="outline">Cancel</Button></Link>
                <Button type="submit" disabled={saving || !eventId}>{saving ? "Saving..." : "Create registration"}</Button>
              </div>
            </form>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
