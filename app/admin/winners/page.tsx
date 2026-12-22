"use client"

import { useState, type FormEvent } from "react"
import { Award, Plus, Trophy } from "lucide-react"
import { AdminPageHeader, StatusBadge } from "@/components/admin/event-admin-ui"
import { LoadingIndicator } from "@/components/ui/loading-indicator"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { adminApiFetch, useAdminApi } from "@/lib/admin-api-client"
import type {
  AdminEvent,
  EventRegistration,
  EventWinner,
  PagedResult,
} from "@/lib/event-management"

type EventsResponse = PagedResult<AdminEvent>
type RegistrationsResponse = PagedResult<EventRegistration>
type WinnersResponse = { items: EventWinner[] }

function formatDate(value: string) {
  return new Date(`${value}T12:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })
}

export default function WinnersPage() {
  const eventsData = useAdminApi<EventsResponse>("/api/admin/events?page=1")
  const { data: winnersData, loading, error, refresh } = useAdminApi<WinnersResponse>("/api/admin/winners")
  const [eventId, setEventId] = useState("")
  const [registrationId, setRegistrationId] = useState("")
  const [position, setPosition] = useState("1")
  const [awardTitle, setAwardTitle] = useState("")
  const [saving, setSaving] = useState(false)
  const [actionError, setActionError] = useState<string | null>(null)
  const events = eventsData.data?.items ?? []
  const defaultEventId = events.find((event) => event.status === "completed")?.id ?? events[0]?.id ?? ""
  const selectedEventId = eventId || defaultEventId
  const participantUrl = selectedEventId
    ? `/api/admin/registrations?page=1&eventId=${encodeURIComponent(selectedEventId)}&eligibleOnly=true`
    : "/api/admin/registrations?page=1&eventId=all&eligibleOnly=true"
  const participantsData = useAdminApi<RegistrationsResponse>(participantUrl)

  async function addWinner(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setActionError(null)
    try {
      await adminApiFetch("/api/admin/winners", {
        method: "POST",
        body: JSON.stringify({
          eventId: selectedEventId,
          registrationId,
          position: Number(position),
          awardTitle,
        }),
      })
      setRegistrationId("")
      setAwardTitle("")
      refresh()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not save the winner.")
    } finally {
      setSaving(false)
    }
  }

  async function publishWinner(winner: EventWinner) {
    setActionError(null)
    try {
      await adminApiFetch("/api/admin/winners", {
        method: "PATCH",
        body: JSON.stringify({ id: winner.id, status: "published" }),
      })
      refresh()
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not publish this winner.")
    }
  }

  const winners = winnersData?.items ?? []
  const participants = participantsData.data?.items ?? []

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Winners" description="Save winner selections as drafts and publish them after the event is complete." />
      <Card>
        <CardContent>
          <form className="grid gap-4 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_8rem_1fr_auto]" onSubmit={addWinner}>
            <div className="space-y-2">
              <Label htmlFor="winner-event">Event</Label>
              <select id="winner-event" value={selectedEventId} onChange={(event) => { setEventId(event.target.value); setRegistrationId("") }} required className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm">
                <option value="" disabled>Select event</option>
                {events.map((event) => <option key={event.id} value={event.id}>{event.title}</option>)}
              </select>
              {eventsData.loading && <LoadingIndicator label="Loading events..." />}
            </div>
            <div className="space-y-2">
              <Label htmlFor="winner-participant">Paid participant</Label>
              <select id="winner-participant" value={registrationId} onChange={(event) => setRegistrationId(event.target.value)} required className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm" disabled={participantsData.loading}>
                <option value="" disabled>{participantsData.loading ? "Loading..." : "Select participant"}</option>
                {participants.map((participant) => (
                  <option key={participant.id} value={participant.id}>{participant.participantName} · {participant.paymentStatus === "not_required" ? "No fee" : "Paid"}</option>
                ))}
              </select>
              {participantsData.loading && <LoadingIndicator label="Loading paid participants..." />}
            </div>
            <div className="space-y-2">
              <Label htmlFor="winner-position">Position</Label>
              <Input id="winner-position" type="number" min={1} max={1000} step={1} value={position} onChange={(event) => setPosition(event.target.value)} required />
            </div>
            <div className="space-y-2">
              <Label htmlFor="winner-award">Award title (optional)</Label>
              <Input id="winner-award" value={awardTitle} onChange={(event) => setAwardTitle(event.target.value)} maxLength={120} placeholder="People's Choice" />
            </div>
            <Button type="submit" className="gap-2" disabled={saving || !selectedEventId || !registrationId}>
              <Plus className="size-4" />{saving ? "Saving..." : "Save draft"}
            </Button>
          </form>
          {participantsData.error && <p role="alert" className="mt-3 text-sm text-destructive">{participantsData.error}</p>}
          {!participantsData.loading && selectedEventId && participants.length === 0 && <p className="mt-3 text-sm text-muted-foreground">No paid registrations are eligible for this event yet.</p>}
        </CardContent>
      </Card>
      {(actionError || error || eventsData.error) && (
        <p role="alert" className="text-sm text-destructive">{actionError ?? error ?? eventsData.error}</p>
      )}
      {loading && <LoadingIndicator label="Loading winners..." />}
      <div className="grid gap-4 md:grid-cols-2">
        {winners.map((winner) => (
          <Card key={winner.id}>
            <CardContent className="flex items-center gap-4">
              <span className="rounded-xl p-3 text-amber-600"><Trophy className="size-6" /></span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold">{winner.participantName}</p>
                <p className="text-sm text-primary">#{winner.position}{winner.awardTitle ? ` · ${winner.awardTitle}` : ""}</p>
                <p className="mt-1 truncate text-xs text-muted-foreground">{winner.eventTitle} · {formatDate(winner.eventDate)}</p>
              </div>
              <div className="flex flex-col items-end gap-2">
                <StatusBadge status={winner.status} />
                {winner.status === "draft" && (
                  <Button size="sm" variant="outline" onClick={() => publishWinner(winner)}>
                    <Award className="size-4" /> Publish
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
      {!loading && !error && winners.length === 0 && (
        <div className="rounded-xl border border-dashed px-5 py-10 text-center text-sm text-muted-foreground">No winner drafts yet.</div>
      )}
    </div>
  )
}
