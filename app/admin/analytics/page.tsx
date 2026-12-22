"use client"

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { AdminPageHeader } from "@/components/admin/event-admin-ui"
import Link from "next/link"
import { Button } from "@/components/ui/button"

export default function AnalyticsPage() {
  return (
    <div className="space-y-6">
      <AdminPageHeader title="Analytics" description="Review event registrations and payment performance." />
      <Card>
        <CardHeader>
          <CardTitle>Database analytics are not available yet</CardTitle>
          <CardDescription>
            Analytics need database-side aggregates so totals and breakdowns remain accurate without loading all records into the browser.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-3">
          <Link href="/admin/registrations"><Button variant="outline">View registrations</Button></Link>
          <Link href="/admin/payments"><Button variant="outline">View payments</Button></Link>
        </CardContent>
      </Card>
    </div>
  )
}
