"use client"

import { useState, type FormEvent } from "react"
import { Building2, Pencil, Plus } from "lucide-react"
import { AdminPageHeader } from "@/components/admin/event-admin-ui"
import { LoadingIndicator } from "@/components/ui/loading-indicator"
import { Button } from "@/components/ui/button"
import { Card, CardContent } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { adminApiFetch, useAdminApi } from "@/lib/admin-api-client"
import type { Department } from "@/lib/event-management"

type DepartmentResponse = { items: Department[] }

export default function DepartmentsPage() {
  const { data, loading, error, refresh } = useAdminApi<DepartmentResponse>("/api/admin/departments")
  const [editingId, setEditingId] = useState("")
  const [name, setName] = useState("")
  const [coordinator, setCoordinator] = useState("")
  const [saving, setSaving] = useState(false)
  const [formError, setFormError] = useState<string | null>(null)
  const departments = data?.items ?? []

  function editDepartment(department: Department) {
    setEditingId(department.id)
    setName(department.name)
    setCoordinator(department.coordinator ?? "")
    setFormError(null)
  }

  function clearForm() {
    setEditingId("")
    setName("")
    setCoordinator("")
    setFormError(null)
  }

  async function submitDepartment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setSaving(true)
    setFormError(null)
    try {
      await adminApiFetch("/api/admin/departments", {
        method: editingId ? "PATCH" : "POST",
        body: JSON.stringify({ id: editingId || undefined, name, coordinator }),
      })
      clearForm()
      refresh()
    } catch (error) {
      setFormError(error instanceof Error ? error.message : "Could not save the department.")
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Departments" description="Manage event departments used for ownership and filtering." />
      <Card>
        <CardContent>
          <form className="grid gap-4 sm:grid-cols-[1fr_1fr_auto]" onSubmit={submitDepartment}>
            <div className="space-y-2">
              <Label htmlFor="department-name">Department name</Label>
              <Input id="department-name" value={name} onChange={(event) => setName(event.target.value)} required maxLength={120} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="department-coordinator">Coordinator (optional)</Label>
              <Input id="department-coordinator" value={coordinator} onChange={(event) => setCoordinator(event.target.value)} maxLength={120} />
            </div>
            <div className="flex gap-2 sm:items-end">
              <Button type="submit" disabled={saving} className="gap-2">
                {editingId ? <Pencil className="size-4" /> : <Plus className="size-4" />}
                {saving ? "Saving..." : editingId ? "Save changes" : "Add department"}
              </Button>
              {editingId && <Button type="button" variant="outline" onClick={clearForm}>Cancel</Button>}
            </div>
          </form>
          {formError && <p role="alert" className="mt-3 text-sm text-destructive">{formError}</p>}
        </CardContent>
      </Card>

      {error && (
        <div role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">
          {error} <Button variant="link" className="h-auto p-0" onClick={refresh}>Retry</Button>
        </div>
      )}
      {loading && <LoadingIndicator label="Loading departments..." />}
      {!loading && !error && departments.length === 0 && (
        <div className="rounded-xl border border-dashed px-5 py-10 text-center text-sm text-muted-foreground">
          No departments yet. Add one to organize events.
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {departments.map((department) => (
          <Card key={department.id}>
            <CardContent className="flex items-start gap-3">
              <span className="rounded-xl bg-primary/10 p-2.5 text-primary"><Building2 className="size-5" /></span>
              <div className="min-w-0 flex-1">
                <h2 className="font-semibold">{department.name}</h2>
                <p className="mt-1 text-sm text-muted-foreground">{department.coordinator || "No coordinator assigned"}</p>
                <p className="mt-3 text-xs text-muted-foreground">{department.eventCount} event{department.eventCount === 1 ? "" : "s"}</p>
              </div>
              <Button variant="ghost" size="icon" aria-label={`Edit ${department.name}`} onClick={() => editDepartment(department)}>
                <Pencil className="size-4" />
              </Button>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
