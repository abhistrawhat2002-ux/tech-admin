import { localDate } from "@/lib/local-date"

/**
 * Return the earliest due date that is more than three calendar months old.
 * Dates are compared as YYYY-MM-DD values to avoid UTC/local-time shifts.
 */
export function installmentOverdueCutoff(referenceDate: Date = new Date()): string {
  const year = referenceDate.getFullYear()
  const month = referenceDate.getMonth()
  const day = referenceDate.getDate()
  const cutoffMonth = month - 3
  const cutoffYear = year + Math.floor(cutoffMonth / 12)
  const normalizedMonth = ((cutoffMonth % 12) + 12) % 12
  const cutoffDay = Math.min(day, new Date(cutoffYear, normalizedMonth + 1, 0).getDate())

  return localDate(new Date(cutoffYear, normalizedMonth, cutoffDay))
}

export function isInstallmentOverdue(dueDate: string, referenceDate: Date = new Date()): boolean {
  const date = dueDate.slice(0, 10)
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && date < installmentOverdueCutoff(referenceDate)
}

export function installmentDisplayStatus(
  status: "Paid" | "Pending" | "Partial",
  remainingBalance: number,
  dueDate: string,
  referenceDate: Date = new Date()
): "Paid" | "Pending" | "Partial" | "Overdue" {
  if (remainingBalance <= 0) return status
  if (isInstallmentOverdue(dueDate, referenceDate)) return "Overdue"
  return "Pending"
}
