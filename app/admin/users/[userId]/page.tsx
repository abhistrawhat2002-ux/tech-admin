"use client"

import Link from "next/link"
import { useParams } from "next/navigation"
import { AdminPageHeader, EmptyState, StatusBadge } from "@/components/admin/event-admin-ui"
import { LoadingIndicator } from "@/components/ui/loading-indicator"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { useAdminApi } from "@/lib/admin-api-client"
import type { AdminUserDetails } from "@/lib/user-management"

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

export default function UserDetailsPage() {
  const { userId } = useParams<{ userId: string }>()
  const { data, loading, error } = useAdminApi<AdminUserDetails>(
    `/api/admin/users/${userId}`,
  )

  if (loading) {
    return <LoadingIndicator label="Loading user details..." className="justify-center py-8" />
  }

  if (error || !data) {
    return (
      <div className="space-y-6">
        <Link href="/admin/users">
          <Button variant="outline">Back to users</Button>
        </Link>
        <p role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">
          {error ?? "User details could not be loaded."}
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title={data.fullName || "User details"}
        description={data.email ?? "No email address"}
        action={<Link href="/admin/users"><Button variant="outline">Back to users</Button></Link>}
      />
      <Card>
        <CardContent className="grid gap-4 pt-6 sm:grid-cols-2">
          <div>
            <p className="text-xs text-muted-foreground">Account created</p>
            <p className="mt-1 font-medium">{formatDate(data.createdAt)}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Year of study</p>
            <p className="mt-1 font-medium">{data.profile.yearOfStudy ?? "Not provided"}</p>
          </div>
          <div>
            <p className="text-xs text-muted-foreground">Phone</p>
            <p className="mt-1 font-medium">{data.profile.phone ?? "Not provided"}</p>
          </div>
        </CardContent>
      </Card>
      <section className="space-y-4" aria-labelledby="user-events-heading">
        <div>
          <h2 id="user-events-heading" className="text-lg font-semibold">Event registrations</h2>
          <p className="text-sm text-muted-foreground">
            {data.registrations.length} registrations for this account.
          </p>
        </div>
        {data.registrations.length === 0 ? (
          <EmptyState>This account has no event registrations.</EmptyState>
        ) : (
          <div className="grid gap-4">
            {data.registrations.map((registration) => (
              <Card key={registration.id}>
                <CardContent className="space-y-4 pt-6">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="text-xs text-muted-foreground">{registration.departmentName}</p>
                      <h3 className="mt-1 text-lg font-semibold">{registration.eventTitle}</h3>
                    </div>
                    <StatusBadge status={registration.status} />
                  </div>
                  <dl className="grid gap-3 text-sm sm:grid-cols-2">
                    <div>
                      <dt className="text-muted-foreground">Participant</dt>
                      <dd className="font-medium">{registration.participantName}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Registered</dt>
                      <dd className="font-medium">{formatDate(registration.registeredAt)}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Event date and venue</dt>
                      <dd className="font-medium">
                        {registration.eventDate ? formatDate(registration.eventDate) : "Date unavailable"}
                        {registration.venue ? ` · ${registration.venue}` : ""}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Course</dt>
                      <dd className="font-medium">{registration.academicCourse ?? "Not provided"}</dd>
                    </div>
                  </dl>
                  <Link
                    href={`/admin/events/${registration.eventId}/edit`}
                    className="inline-flex min-h-10 items-center rounded-md border px-4 font-medium transition-colors hover:bg-muted"
                  >
                    Open event details
                  </Link>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
