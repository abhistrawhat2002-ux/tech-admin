"use client"

import Link from "next/link"
import { useState } from "react"
import { ArrowUpRight } from "lucide-react"
import { AdminPageHeader, EmptyState } from "@/components/admin/event-admin-ui"
import { LoadingIndicator } from "@/components/ui/loading-indicator"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { useAdminApi } from "@/lib/admin-api-client"
import type { AdminUserPage } from "@/lib/user-management"

function formatDate(value: string) {
  return new Date(value).toLocaleDateString("en-IN", {
    day: "numeric",
    month: "short",
    year: "numeric",
  })
}

export default function UsersPage() {
  const [page, setPage] = useState(1)
  const { data, loading, error } = useAdminApi<AdminUserPage>(
    `/api/admin/users?page=${page}`,
  )
  const users = data?.items ?? []

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Users"
        description="Browse account users and review their event details."
      />
      {error && (
        <p role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">
          {error}
        </p>
      )}
      <Card>
        <CardContent className="overflow-x-auto">
          {loading ? (
            <LoadingIndicator label="Loading users..." className="justify-center py-8" />
          ) : error ? null : users.length === 0 ? (
            <EmptyState>No user accounts were found.</EmptyState>
          ) : (
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="border-b text-xs text-muted-foreground">
                <tr>
                  <th className="py-3 font-medium">User</th>
                  <th className="py-3 font-medium">Created</th>
                  <th className="py-3 font-medium">Event registrations</th>
                  <th className="py-3 text-right font-medium">Details</th>
                </tr>
              </thead>
              <tbody>
                {users.map((user) => {
                  const name = user.fullName.trim()
                  const initial = name.charAt(0) || user.email?.trim().charAt(0) || "?"

                  return (
                    <tr key={user.id} className="border-b last:border-0">
                      <td className="py-3">
                        <div className="flex items-center gap-3">
                          <span
                            aria-hidden="true"
                            className="grid size-10 shrink-0 place-items-center rounded-full bg-primary/10 text-sm font-semibold uppercase text-primary"
                          >
                            {initial}
                          </span>
                          <div>
                            <p className="font-medium">{name || "Unnamed account"}</p>
                            <p className="text-xs text-muted-foreground">{user.email ?? "No email address"}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 text-muted-foreground">{formatDate(user.createdAt)}</td>
                      <td className="py-3 text-muted-foreground">{user.eventCount}</td>
                      <td className="py-3 text-right">
                        <Link
                          href={`/admin/users/${user.id}`}
                          className="inline-flex min-h-9 items-center gap-2 rounded-md border px-3 font-medium transition-colors hover:bg-muted"
                          aria-label={`View details for ${name || user.email || "user"}`}
                        >
                          View details
                          <ArrowUpRight aria-hidden="true" className="size-4" />
                        </Link>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
      {data && (
        <div className="flex items-center justify-between text-sm">
          <p className="text-muted-foreground">Page {data.page}</p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              disabled={page <= 1 || loading}
              onClick={() => setPage((value) => value - 1)}
            >
              Previous
            </Button>
            <Button
              variant="outline"
              disabled={!data.hasMore || loading}
              onClick={() => setPage((value) => value + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      )}
    </div>
  )
}
