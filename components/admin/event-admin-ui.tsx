import type { ReactNode } from "react"
import { Badge } from "@/components/ui/badge"

export function AdminPageHeader({
  title,
  description,
  action,
}: {
  title: string
  description: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div className="space-y-1">
        <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
        <p className="text-sm text-muted-foreground">{description}</p>
      </div>
      {action}
    </div>
  )
}

export function StatusBadge({ status }: { status: string }) {
  const normalized = status.toLowerCase()
  const variant =
    ["published", "verified", "paid", "completed", "success"].includes(normalized)
      ? "default"
      : ["rejected", "failed", "expired", "cancelled"].includes(normalized)
        ? "destructive"
        : normalized === "draft"
          ? "outline"
          : "secondary"

  return <Badge variant={variant}>{status}</Badge>
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed px-5 py-10 text-center text-sm text-muted-foreground">
      {children}
    </div>
  )
}

