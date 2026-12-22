"use client"

import { useState } from "react"
import Link from "next/link"
import { ArrowLeft, Plus, UserPlus } from "lucide-react"
import { OldStudentsTable } from "@/components/admin/old-students-table"
import { AddOldStudentSheet } from "@/components/admin/add-old-student-sheet"
import { Button } from "@/components/ui/button"

export default function OldStudentsPage() {
  const [addOpen, setAddOpen] = useState(false)

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <Link
            href="/admin/student"
            className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
            Back to Students
          </Link>
          <h1 className="text-3xl font-bold tracking-tight">Old Students</h1>
          <p className="text-muted-foreground">
            Reference-only records for verifying old student details. No fee or certificate
            records are created, but each record can have a login for the student to view their profile.
          </p>
        </div>
        <Button
          onClick={() => setAddOpen(true)}
          className="w-full sm:w-auto"
        >
          <UserPlus className="mr-2 size-4" />
          Add Old Student
        </Button>
      </div>

      <OldStudentsTable />

      <AddOldStudentSheet
        open={addOpen}
        onOpenChange={setAddOpen}
        onSuccess={() => {
          // Old students table will refetch via its own cache invalidation on reload
        }}
      />
    </div>
  )
}
