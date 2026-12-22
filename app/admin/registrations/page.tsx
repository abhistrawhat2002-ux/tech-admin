"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { Plus, Search } from "lucide-react"
import { AdminPageHeader, StatusBadge } from "@/components/admin/event-admin-ui"
import { LoadingIndicator } from "@/components/ui/loading-indicator"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { adminApiFetch, useAdminApi } from "@/lib/admin-api-client"
import type {
  AdminEvent,
  EventRegistration,
  PagedResult,
} from "@/lib/event-management"

type EventsResponse = PagedResult<AdminEvent>
type RegistrationsResponse = PagedResult<EventRegistration>

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
}

export default function RegistrationsPage() {
  const [search, setSearch] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [eventId, setEventId] = useState("all")
  const [status, setStatus] = useState("all")
  const [paymentStatus, setPaymentStatus] = useState("all")
  const [page, setPage] = useState(1)
  const [actionError, setActionError] = useState<string | null>(null)

  const eventOptions = useAdminApi<EventsResponse>("/api/admin/events?page=1")
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setDebouncedSearch(search.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timeout)
  }, [search])

  const params = new URLSearchParams({
    page: String(page),
    eventId,
    status,
    paymentStatus,
  })
  if (debouncedSearch) params.set("search", debouncedSearch)
  const { data, loading, error, refresh } = useAdminApi<RegistrationsResponse>(`/api/admin/registrations?${params}`)
  const registrations = data?.items ?? []

  async function setRegistrationStatus(registrationId: string, nextStatus: "registered" | "cancelled") {
    setActionError(null)
    try {
      await adminApiFetch("/api/admin/registrations", {
        method: "PATCH",
        body: JSON.stringify({ id: registrationId, status: nextStatus }),
      })
      refresh()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not update the registration.")
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Registrations"
        description="Search participants and review each event registration."
        action={<Link href="/admin/registrations/new"><Button className="gap-2"><Plus className="size-4" /> Add participant</Button></Link>}
      />
      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Name, email, or phone" aria-label="Search registrations" className="pl-9" />
        </div>
        <select value={eventId} onChange={(event) => { setEventId(event.target.value); setPage(1) }} aria-label="Filter by event" className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
          <option value="all">All events</option>
          {(eventOptions.data?.items ?? []).map((event) => <option key={event.id} value={event.id}>{event.title}</option>)}
        </select>
        <select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1) }} aria-label="Filter by registration status" className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
          <option value="all">All registration statuses</option>
          <option value="registered">Registered</option>
          <option value="cancelled">Cancelled</option>
        </select>
        <select value={paymentStatus} onChange={(event) => { setPaymentStatus(event.target.value); setPage(1) }} aria-label="Filter by payment status" className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
          <option value="all">All payment statuses</option>
          <option value="pending">Pending</option>
          <option value="success">Success</option>
          <option value="failed">Failed</option>
          <option value="expired">Expired</option>
          <option value="not_required">No payment required</option>
        </select>
      </div>
      {eventOptions.loading && <LoadingIndicator label="Loading event filters..." />}
      {actionError && <p role="alert" className="text-sm text-destructive">{actionError}</p>}
      {error && (
        <div role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">
          {error} <Button variant="link" className="h-auto p-0" onClick={refresh}>Retry</Button>
        </div>
      )}
      {eventOptions.error && <p role="alert" className="text-sm text-destructive">Event filters unavailable: {eventOptions.error}</p>}
      <Card>
        <CardContent className="overflow-x-auto">
          {loading ? <LoadingIndicator label="Loading registrations..." className="justify-center py-8" /> :
            registrations.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No matching registrations.</p> : (
              <table className="w-full min-w-[920px] text-left text-sm">
                <thead className="border-b text-xs text-muted-foreground">
                  <tr>
                    <th className="py-3 font-medium">Participant</th>
                    <th className="py-3 font-medium">Course</th>
                    <th className="py-3 font-medium">Event / department</th>
                    <th className="py-3 font-medium">Registered</th>
                    <th className="py-3 font-medium">Registration</th>
                    <th className="py-3 font-medium">Payment</th>
                    <th className="py-3 text-right font-medium">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {registrations.map((registration) => (
                    <tr key={registration.id} className="border-b last:border-0">
                      <td className="py-3">
                        <p className="font-medium">{registration.participantName}</p>
                        <p className="text-xs text-muted-foreground">{registration.participantEmail} · {registration.participantPhone}</p>
                        {(registration.teamName || registration.collegeName || registration.teamMembers.length > 0 || registration.organizerNotes) && (
                          <details className="mt-2 text-xs">
                            <summary className="cursor-pointer font-medium text-primary">Team details</summary>
                            <div className="mt-2 space-y-1 text-muted-foreground">
                              {registration.teamName && <p>Team: {registration.teamName}</p>}
                              {registration.collegeName && <p>College: {registration.collegeName}</p>}
                              {registration.leaderRollNumber && <p>Leader roll number: {registration.leaderRollNumber}</p>}
                              {registration.leaderDepartment && <p>Leader department: {registration.leaderDepartment}</p>}
                              {registration.leaderYear && <p>Leader year: {registration.leaderYear}</p>}
                              {registration.teamMembers.map((member, index) => (
                                <p key={`${member.rollNumber}-${index}`}>
                                  Member {index + 2}: {member.name} · {member.rollNumber} · {member.collegeName}
                                  {member.phone && ` · ${member.phone}`}
                                </p>
                              ))}
                              {registration.organizerNotes && <p>Notes: {registration.organizerNotes}</p>}
                            </div>
                          </details>
                        )}
                      </td>
                      <td className="py-3 text-muted-foreground">{registration.academicCourse ?? "—"}</td>
                      <td className="py-3">
                        <p>{registration.eventTitle}</p>
                        <p className="text-xs text-muted-foreground">{registration.departmentName}</p>
                      </td>
                      <td className="py-3 text-muted-foreground">{formatDate(registration.registeredAt)}</td>
                      <td className="py-3"><StatusBadge status={registration.status} /></td>
                      <td className="py-3"><StatusBadge status={registration.paymentStatus.replace("_", " ")} /></td>
                      <td className="py-3 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={registration.status === "cancelled"}
                          onClick={() => setRegistrationStatus(registration.id, "cancelled")}
                        >
                          Cancel
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
        </CardContent>
      </Card>
      {data && (
        <div className="flex items-center justify-between text-sm">
          <p className="text-muted-foreground">{data.total} registrations · Page {data.page} of {data.totalPages}</p>
          <div className="flex gap-2">
            <Button variant="outline" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</Button>
            <Button variant="outline" disabled={page >= data.totalPages} onClick={() => setPage((value) => value + 1)}>Next</Button>
          </div>
        </div>
      )}
    </div>
  )
}
