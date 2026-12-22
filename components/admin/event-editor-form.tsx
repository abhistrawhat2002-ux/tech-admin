"use client"

import Link from "next/link"
import { useRouter } from "next/navigation"
import { useEffect, useState, type FormEvent } from "react"
import { ArrowLeft, Plus, Trash2 } from "lucide-react"
import { AdminPageHeader } from "@/components/admin/event-admin-ui"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { LoadingIndicator } from "@/components/ui/loading-indicator"
import { adminApiFetch, useAdminApi } from "@/lib/admin-api-client"
import type {
  AdminEvent,
  Department,
  EventDisplayDetails,
  EventInfoIconName,
  EventInfoSection,
  EventStatus,
  TeamFormat,
} from "@/lib/event-management"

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

type EventDetailResponse = { item: AdminEvent }
type DepartmentResponse = { items: Department[] }

const blankDetails: EventDisplayDetails = {
  focus: "",
  bring: "",
  overviewTitle: "",
  overview: "",
  sections: [],
}

const blankEvent: EventFields = {
  title: "",
  category: "General",
  departmentId: "",
  description: "",
  fee: 0,
  eventDate: "",
  venue: "",
  capacity: 100,
  registrationDeadline: "",
  teamFormat: "individual",
  displayDetails: blankDetails,
}

const eventInfoIcons: { value: EventInfoIconName; label: string }[] = [
  { value: "info", label: "General information" },
  { value: "calendar", label: "Important dates" },
  { value: "document", label: "Documents and submissions" },
  { value: "presentation", label: "Presentations" },
  { value: "code", label: "Coding" },
  { value: "debug", label: "Debugging" },
  { value: "terminal", label: "Technical setup" },
  { value: "trophy", label: "Awards" },
  { value: "brain", label: "Quiz or knowledge" },
  { value: "timer", label: "Timed rounds" },
  { value: "shield", label: "Rules and safety" },
  { value: "target", label: "Goals" },
  { value: "idea", label: "Ideas" },
  { value: "checklist", label: "Checklist" },
  { value: "people", label: "Teams" },
]

function toIndiaDateTimeInput(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date)
  const part = (type: string) => parts.find((item) => item.type === type)?.value ?? ""
  return `${part("year")}-${part("month")}-${part("day")}T${part("hour")}:${part("minute")}`
}

function toIndiaIsoDateTime(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) {
    throw new Error("Choose a valid registration deadline.")
  }
  const date = new Date(`${value}:00+05:30`)
  if (Number.isNaN(date.getTime())) {
    throw new Error("Choose a valid registration deadline.")
  }
  return date.toISOString()
}

function suggestedDeadline(eventDate: string) {
  if (!eventDate) return ""
  const date = new Date(`${eventDate}T00:00:00.000Z`)
  if (Number.isNaN(date.getTime())) return ""
  date.setUTCDate(date.getUTCDate() - 1)
  return `${date.toISOString().slice(0, 10)}T23:59`
}

function sectionDraft(section?: EventInfoSection): EventInfoSection {
  return section ?? {
    icon: "info",
    label: "EVENT DETAILS",
    title: "",
    description: "",
    items: [],
  }
}

export function EventEditorForm({ eventId }: { eventId?: string }) {
  const router = useRouter()
  const { data: departmentData, loading: departmentsLoading, error: departmentsError } =
    useAdminApi<DepartmentResponse>("/api/admin/departments")
  const [fields, setFields] = useState<EventFields>(blankEvent)
  const [eventStatus, setEventStatus] = useState<EventStatus>("draft")
  const [loadingEvent, setLoadingEvent] = useState(Boolean(eventId))
  const [eventError, setEventError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const editing = Boolean(eventId)

  useEffect(() => {
    if (!eventId) return
    let active = true
    adminApiFetch<EventDetailResponse>(`/api/admin/events/${eventId}`)
      .then(({ item }) => {
        if (!active) return
        setFields({
          title: item.title,
          category: item.category,
          departmentId: item.departmentId,
          description: item.description,
          fee: item.fee,
          eventDate: item.eventDate,
          venue: item.venue,
          capacity: item.capacity,
          registrationDeadline: toIndiaDateTimeInput(item.registrationDeadline),
          teamFormat: item.teamFormat,
          displayDetails: item.displayDetails ?? {
            ...blankDetails,
            overviewTitle: `About ${item.title}`,
            overview: item.description,
            focus: item.category,
            bring: `${item.eventDate} · ${item.venue}`,
          },
        })
        setEventStatus(item.status)
        setEventError(null)
      })
      .catch((error: unknown) => {
        if (active) setEventError(error instanceof Error ? error.message : "Could not load the event.")
      })
      .finally(() => {
        if (active) setLoadingEvent(false)
      })

    return () => {
      active = false
    }
  }, [eventId])

  function setField<Key extends keyof EventFields>(key: Key, value: EventFields[Key]) {
    setFields((current) => ({ ...current, [key]: value }))
  }

  function setDetailField<Key extends keyof EventDisplayDetails>(
    key: Key,
    value: EventDisplayDetails[Key],
  ) {
    setFields((current) => ({
      ...current,
      displayDetails: { ...current.displayDetails, [key]: value },
    }))
  }

  function updateSection(index: number, section: EventInfoSection) {
    setFields((current) => ({
      ...current,
      displayDetails: {
        ...current.displayDetails,
        sections: current.displayDetails.sections.map((item, itemIndex) =>
          itemIndex === index ? section : item,
        ),
      },
    }))
  }

  async function saveEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setSaveError(null)
    try {
      const submitter =
        event.nativeEvent instanceof SubmitEvent ? event.nativeEvent.submitter : null
      const shouldPublish =
        submitter instanceof HTMLButtonElement && submitter.value === "published"
      const registrationDeadline = toIndiaIsoDateTime(fields.registrationDeadline)
      const eventDayEnd = Date.parse(`${fields.eventDate}T23:59:59+05:30`)
      if (Date.parse(registrationDeadline) > eventDayEnd) {
        throw new Error("The registration deadline must be on or before the event date (IST).")
      }
      if (shouldPublish && Date.parse(registrationDeadline) <= Date.now()) {
        throw new Error("Set a future registration deadline before publishing.")
      }
      const payload = { ...fields, registrationDeadline }
      if (eventId) {
        await adminApiFetch(`/api/admin/events/${eventId}`, {
          method: "PATCH",
          body: JSON.stringify({
            ...payload,
            ...(shouldPublish ? { status: "published" } : {}),
          }),
        })
      } else {
        await adminApiFetch("/api/admin/events", {
          method: "POST",
          body: JSON.stringify({
            ...payload,
            status: shouldPublish ? "published" : "draft",
          }),
        })
      }
      router.push("/admin/events")
      router.refresh()
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : "Could not save the event.")
    } finally {
      setSaving(false)
    }
  }

  if (loadingEvent || departmentsLoading) {
    return <LoadingIndicator label="Loading event form..." className="justify-center py-10" />
  }

  if (eventError) {
    return (
      <div className="space-y-5">
        <AdminPageHeader title="Event unavailable" description={eventError} />
        <Link href="/admin/events"><Button variant="outline">Return to events</Button></Link>
      </div>
    )
  }

  return (
    <div className="space-y-7">
      <Link href="/admin/events" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="size-4" /> Back to events
      </Link>
      <AdminPageHeader
        title={editing ? "Edit event" : "Create event"}
        description="Add the information participants need to discover the event and register."
      />
      {departmentsError && <p role="alert" className="text-sm text-destructive">{departmentsError}</p>}
      {saveError && <p role="alert" className="text-sm text-destructive">{saveError}</p>}

      <form onSubmit={saveEvent} className="space-y-10">
        <section className="space-y-5 border-b border-border pb-8">
          <div>
            <h2 className="text-lg font-semibold">Event card</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              This information appears on the event listing and at the top of its details page.
            </p>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="event-title">Event name</Label>
              <Input id="event-title" value={fields.title} onChange={(event) => setField("title", event.target.value)} required maxLength={200} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="event-category">Category</Label>
              <Input id="event-category" value={fields.category} onChange={(event) => setField("category", event.target.value)} required maxLength={80} placeholder="General" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="event-department">Department</Label>
              <select id="event-department" value={fields.departmentId} onChange={(event) => setField("departmentId", event.target.value)} required className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                <option value="" disabled>Select a department</option>
                {(departmentData?.items ?? []).map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
              </select>
              {(departmentData?.items.length ?? 0) === 0 && <Link href="/admin/departments" className="text-xs text-primary hover:underline">Add a department first</Link>}
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="event-description">Short description</Label>
              <textarea
                id="event-description"
                value={fields.description}
                onChange={(event) => setField("description", event.target.value)}
                rows={3}
                maxLength={5000}
                required
                placeholder="A short introduction shown on the event card."
                className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </div>
          </div>
        </section>

        <section className="space-y-5 border-b border-border pb-8">
          <div>
            <h2 className="text-lg font-semibold">Schedule and venue</h2>
            <p className="mt-1 text-sm text-muted-foreground">The event date and location are shown on the card and details page.</p>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="event-date">Event date</Label>
              <Input
                id="event-date"
                type="date"
                value={fields.eventDate}
                onChange={(event) => {
                  const eventDate = event.target.value
                  setFields((current) => ({
                    ...current,
                    eventDate,
                    registrationDeadline:
                      current.registrationDeadline || suggestedDeadline(eventDate),
                  }))
                }}
                required
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="event-venue">Venue</Label>
              <Input id="event-venue" value={fields.venue} onChange={(event) => setField("venue", event.target.value)} required maxLength={200} placeholder="Building and room" />
            </div>
          </div>
        </section>

        <section className="space-y-5 border-b border-border pb-8">
          <div>
            <h2 className="text-lg font-semibold">Registration</h2>
            <p className="mt-1 text-sm text-muted-foreground">Set the fee, team size, capacity, and closing time.</p>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="event-fee">Registration fee (₹)</Label>
              <Input id="event-fee" type="number" min="0" max="1000000" step="0.01" value={fields.fee} onChange={(event) => setField("fee", Number(event.target.value))} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="event-team-format">Registration format</Label>
              <select id="event-team-format" value={fields.teamFormat} onChange={(event) => setField("teamFormat", event.target.value as TeamFormat)} required className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                <option value="individual">Individual</option>
                <option value="up-to-two">Individual or team of 2</option>
                <option value="exactly-two">Team of exactly 2</option>
                <option value="two-or-three">Team of 2 or 3</option>
                <option value="demo-team">Individual or team of up to 3</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="event-capacity">Registration capacity</Label>
              <Input id="event-capacity" type="number" min="1" max="1000000" step="1" value={fields.capacity} onChange={(event) => setField("capacity", Number(event.target.value))} required />
              <p className="text-xs text-muted-foreground">Counts registrations; a team uses one place.</p>
            </div>
            <div className="space-y-2">
              <Label htmlFor="registration-deadline">Registration deadline (IST)</Label>
              <Input
                id="registration-deadline"
                type="datetime-local"
                value={fields.registrationDeadline}
                onChange={(event) => setField("registrationDeadline", event.target.value)}
                required
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-muted-foreground">Saved in India Standard Time (UTC+05:30).</p>
                <button
                  type="button"
                  disabled={!fields.eventDate}
                  onClick={() => setField("registrationDeadline", suggestedDeadline(fields.eventDate))}
                  className="text-xs font-medium text-primary hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Use 11:59 PM the day before
                </button>
              </div>
            </div>
          </div>
        </section>

        <section className="space-y-5 border-b border-border pb-8">
          <div>
            <h2 className="text-lg font-semibold">Event details page</h2>
            <p className="mt-1 text-sm text-muted-foreground">Optional content for the full event page and its quick facts.</p>
          </div>
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="event-focus">What participants will do</Label>
              <Input id="event-focus" value={fields.displayDetails.focus} onChange={(event) => setDetailField("focus", event.target.value)} maxLength={300} placeholder="e.g. Solve coding challenges in teams" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="event-bring">What to bring or prepare</Label>
              <Input id="event-bring" value={fields.displayDetails.bring} onChange={(event) => setDetailField("bring", event.target.value)} maxLength={300} placeholder="e.g. Laptop and college ID" />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="event-overview-title">Overview heading</Label>
              <Input id="event-overview-title" value={fields.displayDetails.overviewTitle} onChange={(event) => setDetailField("overviewTitle", event.target.value)} maxLength={160} placeholder="About the event" />
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label htmlFor="event-overview">Overview</Label>
              <textarea
                id="event-overview"
                value={fields.displayDetails.overview}
                onChange={(event) => setDetailField("overview", event.target.value)}
                rows={5}
                maxLength={3000}
                placeholder="Explain what the event is about."
                className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
              />
            </div>
          </div>

          <div className="space-y-5 border-t border-border pt-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <h3 className="font-semibold">Rules, rounds, and other details</h3>
                <p className="mt-1 text-sm text-muted-foreground">Add up to 8 sections. Put each bullet on a new line.</p>
              </div>
              <Button
                type="button"
                variant="outline"
                disabled={fields.displayDetails.sections.length >= 8}
                onClick={() => setDetailField("sections", [
                  ...fields.displayDetails.sections,
                  sectionDraft(),
                ])}
              >
                <Plus className="size-4" /> Add section
              </Button>
            </div>
            {fields.displayDetails.sections.length === 0 && (
              <p className="text-sm text-muted-foreground">No extra details added. You can publish the event without these sections.</p>
            )}
            {fields.displayDetails.sections.map((section, index) => (
              <div key={index} className="space-y-4 border-t border-border pt-5">
                <div className="flex items-center justify-between gap-3">
                  <h4 className="text-sm font-semibold">Section {index + 1}</h4>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Remove section ${index + 1}`}
                    onClick={() => setDetailField(
                      "sections",
                      fields.displayDetails.sections.filter((_, itemIndex) => itemIndex !== index),
                    )}
                  >
                    <Trash2 className="size-4" /> Remove
                  </Button>
                </div>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor={`section-label-${index}`}>Small label</Label>
                    <Input id={`section-label-${index}`} value={section.label} onChange={(event) => updateSection(index, { ...section, label: event.target.value })} maxLength={80} required />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor={`section-icon-${index}`}>Icon style</Label>
                    <select id={`section-icon-${index}`} value={section.icon} onChange={(event) => updateSection(index, { ...section, icon: event.target.value as EventInfoIconName })} className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                      {eventInfoIcons.map((icon) => <option key={icon.value} value={icon.value}>{icon.label}</option>)}
                    </select>
                  </div>
                  <div className="space-y-2 sm:col-span-2">
                    <Label htmlFor={`section-title-${index}`}>Section heading</Label>
                    <Input id={`section-title-${index}`} value={section.title} onChange={(event) => updateSection(index, { ...section, title: event.target.value })} maxLength={160} required placeholder="e.g. How the contest works" />
                  </div>
                  <div className="space-y-2 sm:col-span-2">
                    <Label htmlFor={`section-description-${index}`}>Short introduction <span className="text-muted-foreground">(optional)</span></Label>
                    <textarea
                      id={`section-description-${index}`}
                      value={section.description ?? ""}
                      onChange={(event) => updateSection(index, { ...section, description: event.target.value })}
                      rows={2}
                      maxLength={1000}
                      className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    />
                  </div>
                  <div className="space-y-2 sm:col-span-2">
                    <Label htmlFor={`section-items-${index}`}>Details (one per line)</Label>
                    <textarea
                      id={`section-items-${index}`}
                      value={section.items.join("\n")}
                      onChange={(event) => updateSection(index, {
                        ...section,
                        items: event.target.value.split(/\r?\n/).map((item) => item.trim()).filter(Boolean),
                      })}
                      rows={4}
                      maxLength={6000}
                      placeholder={"Registration opens at 9:00 AM\nBring your college ID"}
                      className="w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:ring-3 focus-visible:ring-ring/50"
                    />
                  </div>
                </div>
              </div>
            ))}
          </div>
        </section>

        <div className="flex flex-col-reverse gap-3 border-t border-border pt-5 sm:flex-row sm:justify-end">
          <Link href="/admin/events"><Button type="button" variant="outline" className="w-full sm:w-auto">Cancel</Button></Link>
          <Button type="submit" disabled={saving || !departmentData?.items.length} className="w-full sm:w-auto">
            {saving ? "Saving..." : editing ? "Save changes" : "Save draft"}
          </Button>
          {(!editing || eventStatus === "draft") && (
            <Button
              type="submit"
              name="status"
              value="published"
              disabled={saving || !departmentData?.items.length}
              className="w-full sm:w-auto"
            >
              {saving ? "Publishing..." : "Publish event"}
            </Button>
          )}
        </div>
      </form>
    </div>
  )
}
