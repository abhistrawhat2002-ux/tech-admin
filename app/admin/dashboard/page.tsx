"use client"

import Link from "next/link"
import { ArrowRight, CalendarDays, UsersRound } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { AdminPageHeader, StatusBadge } from "@/components/admin/event-admin-ui"
import { LoadingIndicator } from "@/components/ui/loading-indicator"
import { useAdminApi } from "@/lib/admin-api-client"
import type { AdminEvent, EventRegistration, PagedResult } from "@/lib/event-management"

function displayDate(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

export default function EventDashboardPage() {
  const eventsData = useAdminApi<PagedResult<AdminEvent>>("/api/admin/events?page=1")
  const registrationsData = useAdminApi<PagedResult<EventRegistration>>("/api/admin/registrations?page=1")
  const events = eventsData.data?.items ?? []
  const registrations = registrationsData.data?.items ?? []
  const hasError = Boolean(eventsData.error || registrationsData.error)

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Event overview"
        description="A live view of events and registrations managed in Supabase."
        action={
          <Link href="/admin/events">
            <Button className="gap-2">Manage events <ArrowRight className="size-4" /></Button>
          </Link>
        }
      />

      {hasError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 p-4 text-sm text-destructive">
          <span>{eventsData.error ?? registrationsData.error}</span>
          <Button variant="outline" size="sm" onClick={() => { eventsData.refresh(); registrationsData.refresh() }}>Retry</Button>
        </div>
      )}

      <section aria-label="Event metrics" className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardContent className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm text-muted-foreground">Events</p>
              <p className="mt-2 text-2xl font-bold">{eventsData.loading || eventsData.error ? "—" : (eventsData.data?.total ?? 0).toLocaleString()}</p>
              <p className="mt-1 text-xs text-muted-foreground">Across all statuses</p>
            </div>
            <span className="shrink-0 rounded-lg bg-muted p-2 text-muted-foreground"><CalendarDays className="size-4" /></span>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm text-muted-foreground">Registrations</p>
              <p className="mt-2 text-2xl font-bold">{registrationsData.loading || registrationsData.error ? "—" : (registrationsData.data?.total ?? 0).toLocaleString()}</p>
              <p className="mt-1 text-xs text-muted-foreground">Across all events</p>
            </div>
            <span className="shrink-0 rounded-lg bg-muted p-2 text-muted-foreground"><UsersRound className="size-4" /></span>
          </CardContent>
        </Card>
      </section>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Recent events</CardTitle>
              <CardDescription>Events currently stored in the database.</CardDescription>
            </div>
            <Link href="/admin/events"><Button variant="outline" size="sm">View all</Button></Link>
          </CardHeader>
          <CardContent className="space-y-3">
            {eventsData.error ? <p className="py-6 text-center text-sm text-muted-foreground">Events could not be loaded.</p> :
              eventsData.loading ? <LoadingIndicator label="Loading events..." /> :
                events.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No events have been created yet.</p> :
                events.slice(0, 5).map((event) => (
                  <div key={event.id} className="flex items-center justify-between gap-3 border-b border-border pb-3 last:border-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{event.title}</p>
                      <p className="mt-1 text-xs text-muted-foreground">{displayDate(event.eventDate)} · {event.venue}</p>
                    </div>
                    <StatusBadge status={event.status} />
                  </div>
                ))}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex-row items-center justify-between">
            <div>
              <CardTitle>Latest registrations</CardTitle>
              <CardDescription>Most recently submitted event registrations.</CardDescription>
            </div>
            <Link href="/admin/registrations"><Button variant="outline" size="sm">View all</Button></Link>
          </CardHeader>
          <CardContent className="overflow-x-auto">
            {registrationsData.error ? <p className="py-6 text-center text-sm text-muted-foreground">Registrations could not be loaded.</p> :
              registrationsData.loading ? <LoadingIndicator label="Loading registrations..." /> :
                registrations.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">No registrations have been submitted yet.</p> : (
                <table className="w-full min-w-[520px] text-left text-sm">
                  <thead className="border-b text-xs text-muted-foreground">
                    <tr><th className="pb-3 font-medium">Participant</th><th className="pb-3 font-medium">Event</th><th className="pb-3 font-medium">Registered</th><th className="pb-3 text-right font-medium">Payment</th></tr>
                  </thead>
                  <tbody>
                    {registrations.slice(0, 5).map((registration) => (
                      <tr key={registration.id} className="border-b last:border-0">
                        <td className="py-3"><p className="font-medium">{registration.participantName}</p><p className="text-xs text-muted-foreground">{registration.participantEmail}</p></td>
                        <td className="py-3 text-muted-foreground">{registration.eventTitle}</td>
                        <td className="py-3 text-muted-foreground">{displayDate(registration.registeredAt.slice(0, 10))}</td>
                        <td className="py-3 text-right"><StatusBadge status={registration.paymentStatus.replace("_", " ")} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
