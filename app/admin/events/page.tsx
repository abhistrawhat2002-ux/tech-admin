"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { CalendarDays, MapPin, Plus, UsersRound } from "lucide-react"
import { AdminPageHeader, StatusBadge } from "@/components/admin/event-admin-ui"
import { LoadingIndicator } from "@/components/ui/loading-indicator"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { adminApiFetch, useAdminApi } from "@/lib/admin-api-client"
import type { AdminEvent, EventStatus, PagedResult, TeamFormat } from "@/lib/event-management"

const statusLabel: Record<EventStatus, string> = {
  draft: "Draft",
  published: "Published",
  closed: "Closed",
  completed: "Completed",
}

const teamFormatLabel: Record<TeamFormat, string> = {
  individual: "Individual",
  "up-to-two": "Individual or team of 2",
  "exactly-two": "Team of 2",
  "two-or-three": "Team of 2 or 3",
  "demo-team": "Individual or team of up to 3",
}

function displayDate(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

export default function EventsPage() {
  const [search, setSearch] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [status, setStatus] = useState("all")
  const [page, setPage] = useState(1)
  const [actionError, setActionError] = useState<string | null>(null)
  const [savingId, setSavingId] = useState("")
  const [confirmation, setConfirmation] = useState<{
    event: AdminEvent
    status: "closed" | "completed"
  } | null>(null)

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setDebouncedSearch(search.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timeout)
  }, [search])

  const params = new URLSearchParams({ page: String(page), status })
  if (debouncedSearch) params.set("search", debouncedSearch)
  const { data, loading, error, refresh } = useAdminApi<PagedResult<AdminEvent>>(`/api/admin/events?${params}`)
  const events = data?.items ?? []

  async function changeStatus(event: AdminEvent, nextStatus: EventStatus): Promise<boolean> {
    setSavingId(event.id)
    setActionError(null)
    try {
      await adminApiFetch(`/api/admin/events/${event.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: nextStatus }),
      })
      refresh()
      return true
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not update the event.")
      return false
    } finally {
      setSavingId("")
    }
  }

  function requestStatusChange(event: AdminEvent, nextStatus: EventStatus) {
    if (nextStatus === "closed" || nextStatus === "completed") {
      setActionError(null)
      setConfirmation({ event, status: nextStatus })
      return
    }
    void changeStatus(event, nextStatus)
  }

  async function confirmStatusChange() {
    if (!confirmation || savingId) return
    const confirmed = await changeStatus(confirmation.event, confirmation.status)
    if (confirmed) setConfirmation(null)
  }

  function nextAction(event: AdminEvent): { status: EventStatus; label: string } | null {
    if (event.status === "draft") return { status: "published", label: "Publish" }
    if (event.status === "published") return { status: "closed", label: "Close registration" }
    if (event.status === "closed") return { status: "completed", label: "Mark completed" }
    return null
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Events"
        description="Create, edit, publish, and close college events."
        action={<Link href="/admin/events/new"><Button className="gap-2"><Plus className="size-4" /> Create event</Button></Link>}
      />
      <div className="flex flex-col gap-3 sm:flex-row">
        <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search event titles" aria-label="Search events" className="sm:flex-1" />
        <select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1) }} aria-label="Filter by status" className="h-10 rounded-lg border border-input bg-background px-3 text-sm sm:w-48">
          <option value="all">All statuses</option>
          <option value="draft">Draft</option>
          <option value="published">Published</option>
          <option value="closed">Closed</option>
          <option value="completed">Completed</option>
        </select>
      </div>
      {actionError && <p role="alert" className="text-sm text-destructive">{actionError}</p>}
      {error && (
        <div role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">
          {error} <Button variant="link" className="h-auto p-0" onClick={refresh}>Retry</Button>
        </div>
      )}
      {loading && <LoadingIndicator label="Loading events..." />}
      {!loading && !error && events.length === 0 && (
        <div className="rounded-xl border border-dashed px-5 py-10 text-center text-sm text-muted-foreground">
          No matching events. Create an event to get started.
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {events.map((event) => {
          const action = nextAction(event)
          return (
            <Card key={event.id} className="gap-0">
              <div className="h-1.5 bg-primary" />
              <CardContent className="space-y-4 pt-4">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-primary">{event.category}</p>
                    <h2 className="mt-1 text-lg font-semibold">{event.title}</h2>
                  </div>
                  <StatusBadge status={statusLabel[event.status]} />
                </div>
                <p className="line-clamp-3 min-h-10 text-sm text-muted-foreground">{event.description}</p>
                <div className="space-y-2 border-t pt-3 text-xs text-muted-foreground">
                  <p className="flex items-center gap-2"><CalendarDays className="size-4" />{displayDate(event.eventDate)} · {event.departmentName}</p>
                  <p className="flex items-center gap-2"><MapPin className="size-4" />{event.venue}</p>
                  <p>Registration format: {teamFormatLabel[event.teamFormat]}</p>
                  <div className="flex items-center justify-between pt-1">
                    <span className="flex items-center gap-1"><UsersRound className="size-4" />{event.registrationCount} / {event.capacity} registered</span>
                    <span className="font-semibold text-foreground">₹{event.fee.toLocaleString("en-IN")}</span>
                  </div>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  <Link href={`/admin/events/${event.id}/edit`}><Button variant="outline" className="w-full">Edit details</Button></Link>
                  {action && (
                    <Button disabled={savingId === event.id} variant={event.status === "published" ? "outline" : "default"} onClick={() => requestStatusChange(event, action.status)}>
                      {savingId === event.id ? "Saving..." : action.label}
                    </Button>
                  )}
                </div>
              </CardContent>
            </Card>
          )
        })}
      </div>
      {data && data.totalPages > 1 && (
        <div className="flex items-center justify-between text-sm">
          <p className="text-muted-foreground">Page {data.page} of {data.totalPages} · {data.total} events</p>
          <div className="flex gap-2">
            <Button variant="outline" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</Button>
            <Button variant="outline" disabled={page >= data.totalPages} onClick={() => setPage((value) => value + 1)}>Next</Button>
          </div>
        </div>
      )}
      <Dialog
        open={confirmation !== null}
        onOpenChange={(open) => {
          if (!open && !savingId) {
            setConfirmation(null)
            setActionError(null)
          }
        }}
      >
        {confirmation && (
          <DialogContent role="alertdialog" showCloseButton={false} className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>
                {confirmation.status === "closed"
                  ? `Close registration for ${confirmation.event.title}?`
                  : `Mark ${confirmation.event.title} as completed?`}
              </DialogTitle>
              <DialogDescription>
                {confirmation.status === "closed"
                  ? "New participants will no longer be able to register. Existing registrations and payment records will be preserved."
                  : "Confirm that this event or competition has finished and its results are final. Marking it completed is permanent; its status cannot be changed afterward."}
              </DialogDescription>
            </DialogHeader>
            {actionError && <p role="alert" className="text-sm text-destructive">{actionError}</p>}
            <DialogFooter>
              <Button
                variant="outline"
                disabled={savingId === confirmation.event.id}
                onClick={() => {
                  setConfirmation(null)
                  setActionError(null)
                }}
              >
                Cancel
              </Button>
              <Button
                variant="destructive"
                disabled={savingId === confirmation.event.id}
                onClick={() => void confirmStatusChange()}
              >
                {savingId === confirmation.event.id
                  ? "Saving..."
                  : confirmation.status === "closed"
                    ? "Close registration"
                    : "Mark completed"}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  )
}
