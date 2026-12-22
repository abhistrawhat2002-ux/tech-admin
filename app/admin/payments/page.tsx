"use client"

import { useEffect, useMemo, useState } from "react"
import { Check, Clock, Download, QrCode, RefreshCw, X } from "lucide-react"
import { QRCodeSVG } from "qrcode.react"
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
import { adminApiDownload, adminApiFetch, useAdminApi } from "@/lib/admin-api-client"
import { buildUpiUri, UPI_ID, UPI_PAYEE_NAME } from "@/lib/upi"
import type { AdminEvent, Department, EventPayment, PagedResult } from "@/lib/event-management"

type PaymentsResponse = PagedResult<EventPayment>
type EventsResponse = PagedResult<AdminEvent>
type DepartmentsResponse = { items: Department[] }
type PaymentReviewStatus = "pending" | "success" | "failed" | "expired"
type PaymentActionConfirmation = { payment: EventPayment; status: PaymentReviewStatus }
type PaymentActionFeedback = { title: string; message: string; isError: boolean }

function formatDate(value: string) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return "—"
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "2-digit", year: "numeric" })
}

function paymentActionLabel(status: PaymentReviewStatus) {
  if (status === "success") return "Mark reviewed"
  if (status === "failed") return "Mark failed"
  if (status === "expired") return "Expire payment"
  return "Reopen payment"
}

export default function PaymentsPage() {
  const [search, setSearch] = useState("")
  const [debouncedSearch, setDebouncedSearch] = useState("")
  const [status, setStatus] = useState("all")
  const [eventId, setEventId] = useState("all")
  const [departmentId, setDepartmentId] = useState("all")
  const [fromDate, setFromDate] = useState("")
  const [toDate, setToDate] = useState("")
  const [page, setPage] = useState(1)
  const [reviewingId, setReviewingId] = useState("")
  const [qrPaymentId, setQrPaymentId] = useState("")
  const [reviewPaymentId, setReviewPaymentId] = useState("")
  const [actionConfirmation, setActionConfirmation] = useState<PaymentActionConfirmation | null>(null)
  const [actionFeedback, setActionFeedback] = useState<PaymentActionFeedback | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  const eventOptions = useAdminApi<EventsResponse>("/api/admin/events?page=1")
  const departmentOptions = useAdminApi<DepartmentsResponse>("/api/admin/departments")
  useEffect(() => {
    const timeout = window.setTimeout(() => {
      setDebouncedSearch(search.trim())
      setPage(1)
    }, 300)
    return () => window.clearTimeout(timeout)
  }, [search])

  const params = new URLSearchParams({
    page: String(page),
    status,
    eventId,
    departmentId,
    fromDate,
    toDate,
  })
  if (debouncedSearch) params.set("search", debouncedSearch)
  const listUrl = `/api/admin/payments?${params}`
  const { data, loading, error, refresh } = useAdminApi<PaymentsResponse>(listUrl)
  const payments = data?.items ?? []
  const selectedQrPayment = payments.find((payment) => payment.id === qrPaymentId) ?? null
  const selectedReviewPayment = payments.find((payment) => payment.id === reviewPaymentId) ?? null
  const qrValue = useMemo(() => {
    if (!selectedQrPayment || !UPI_ID || !UPI_PAYEE_NAME) return null
    return buildUpiUri(selectedQrPayment.amount, `Event payment ${selectedQrPayment.registrationId}`)
  }, [selectedQrPayment])

  function requestPaymentUpdate(payment: EventPayment, statusValue: PaymentReviewStatus) {
    setReviewPaymentId("")
    setActionConfirmation({ payment, status: statusValue })
  }

  async function confirmPaymentUpdate() {
    if (!actionConfirmation) return

    const { payment, status: statusValue } = actionConfirmation
    setReviewingId(payment.id)
    setActionError(null)
    try {
      await adminApiFetch("/api/admin/payments", {
        method: "PATCH",
        body: JSON.stringify({
          id: payment.id,
          status: statusValue,
          transactionId: payment.transactionId ?? "",
        }),
      })
      setActionConfirmation(null)
      setReviewPaymentId("")
      if (status !== "all" && statusValue !== status && data?.items.length === 1 && page > 1) {
        setPage(page - 1)
      } else {
        refresh()
      }
      setActionFeedback({
        title: `${paymentActionLabel(statusValue)} complete`,
        message: `${payment.participantName}'s payment for ${payment.eventTitle} was ${statusValue === "success" ? "marked reviewed" : statusValue === "pending" ? "reopened for review" : `marked ${statusValue}`}.`,
        isError: false,
      })
    } catch (error) {
      setActionConfirmation(null)
      setActionFeedback({
        title: "Payment action failed",
        message: error instanceof Error ? error.message : "Could not update this payment.",
        isError: true,
      })
    } finally {
      setReviewingId("")
    }
  }

  async function exportCsv() {
    setExporting(true)
    setActionError(null)
    try {
      const exportParams = new URLSearchParams(params)
      exportParams.set("format", "csv")
      await adminApiDownload(`/api/admin/payments?${exportParams}`, "event-payments.csv")
    } catch (error) {
      setActionError(error instanceof Error ? error.message : "Could not export payment history.")
    } finally {
      setExporting(false)
    }
  }

  const upiConfigured = Boolean(UPI_ID && UPI_PAYEE_NAME)

  return (
    <div className="space-y-6">
      <AdminPageHeader
        title="Payments"
        description="Review UPI payment references manually. Scanning a QR does not confirm that funds arrived."
        action={<Button variant="outline" className="gap-2" onClick={exportCsv} disabled={exporting}><Download className="size-4" />{exporting ? "Exporting..." : "Export CSV"}</Button>}
      />
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Participant, email, or UPI reference" aria-label="Search payment history" />
        <select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1) }} aria-label="Filter payments by status" className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
          <option value="all">All payment statuses</option>
          <option value="pending">Pending</option>
          <option value="success">Success</option>
          <option value="failed">Failed</option>
          <option value="expired">Expired</option>
          <option value="not_required">No payment required</option>
        </select>
        <select value={eventId} onChange={(event) => { setEventId(event.target.value); setPage(1) }} aria-label="Filter payments by event" className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
          <option value="all">All events</option>
          {(eventOptions.data?.items ?? []).map((event) => <option key={event.id} value={event.id}>{event.title}</option>)}
        </select>
        <select value={departmentId} onChange={(event) => { setDepartmentId(event.target.value); setPage(1) }} aria-label="Filter payments by department" className="h-10 rounded-lg border border-input bg-background px-3 text-sm">
          <option value="all">All departments</option>
          {(departmentOptions.data?.items ?? []).map((department) => <option key={department.id} value={department.id}>{department.name}</option>)}
        </select>
        <Input type="date" value={fromDate} onChange={(event) => { setFromDate(event.target.value); setPage(1) }} aria-label="Payments from date" />
        <Input type="date" value={toDate} onChange={(event) => { setToDate(event.target.value); setPage(1) }} aria-label="Payments to date" />
      </div>
      {(eventOptions.loading || departmentOptions.loading) && (
        <LoadingIndicator label="Loading event and department filters..." />
      )}
      {(eventOptions.error || departmentOptions.error) && (
        <p role="alert" className="text-sm text-destructive">{eventOptions.error ?? departmentOptions.error}</p>
      )}
      {actionError && <p role="alert" className="text-sm text-destructive">{actionError}</p>}
      {selectedQrPayment && (
        <Card>
          <CardContent className="flex flex-col items-center gap-4 sm:flex-row">
            {qrValue ? <QRCodeSVG value={qrValue} size={176} level="M" includeMargin /> : (
              <div role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">
                UPI QR is not configured. Set NEXT_PUBLIC_UPI_ID and NEXT_PUBLIC_UPI_NAME, then rebuild.
              </div>
            )}
            <div className="space-y-2 text-center sm:text-left">
              <h2 className="font-semibold">UPI payment QR</h2>
              <p className="text-sm text-muted-foreground">{selectedQrPayment.eventTitle} · {selectedQrPayment.participantName}</p>
              <p className="text-lg font-bold">₹{selectedQrPayment.amount.toLocaleString("en-IN")}</p>
              {upiConfigured && <p className="text-xs text-muted-foreground">Pay to {UPI_PAYEE_NAME} ({UPI_ID}). Verify the transaction in your bank account before marking it successful.</p>}
              <Button variant="outline" size="sm" onClick={() => setQrPaymentId("")}>Close QR</Button>
            </div>
          </CardContent>
        </Card>
      )}
      {error && (
        <div role="alert" className="rounded-lg border border-destructive/30 p-4 text-sm text-destructive">
          {error} <Button variant="link" className="h-auto p-0" onClick={refresh}>Retry</Button>
        </div>
      )}
      <Card>
        <CardContent className="overflow-x-auto">
          {loading ? <LoadingIndicator label="Loading payments..." className="justify-center py-8" /> :
            payments.length === 0 ? <p className="py-8 text-center text-sm text-muted-foreground">No matching payment records.</p> : (
              <table className="w-full min-w-[940px] table-fixed text-left text-sm">
                <thead className="border-b text-xs text-muted-foreground">
                  <tr>
                    <th className="w-[14%] py-3 font-medium">Name</th>
                    <th className="w-[17%] py-3 font-medium">Email</th>
                    <th className="w-[17%] py-3 font-medium">Event</th>
                    <th className="w-[12%] py-3 font-medium">Department</th>
                    <th className="w-[8%] py-3 font-medium">Amount</th>
                    <th className="w-[13%] py-3 font-medium">UTR number</th>
                    <th className="w-[9%] py-3 font-medium">Date</th>
                    <th className="w-[10%] py-3 text-right font-medium">Review</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.map((payment) => (
                    <tr key={payment.id} className="border-b last:border-0">
                      <td className="truncate py-3 pr-2 font-medium" title={payment.participantName}>{payment.participantName}</td>
                      <td className="truncate py-3 pr-2 text-xs" title={payment.participantEmail}>{payment.participantEmail}</td>
                      <td className="truncate py-3 pr-2" title={payment.eventTitle}>{payment.eventTitle}</td>
                      <td className="truncate py-3 pr-2 text-xs text-muted-foreground" title={payment.departmentName}>{payment.departmentName}</td>
                      <td className="whitespace-nowrap py-3 font-medium">₹{payment.amount.toLocaleString("en-IN")}</td>
                      <td className="truncate py-3 pr-2 font-mono text-xs" title={payment.transactionId ?? undefined}>{payment.transactionId || "—"}</td>
                      <td className="whitespace-nowrap py-3 text-xs text-muted-foreground">{formatDate(payment.date)}</td>
                      <td className="py-3 text-right">
                        <div className="inline-flex items-center justify-end gap-1">
                          {payment.status === "pending" ? (
                            <>
                              <Button variant="ghost" size="icon" aria-label={`Show UPI QR for ${payment.participantName}`} onClick={() => setQrPaymentId(payment.id)}>
                                <QrCode className="size-4" />
                              </Button>
                              <Button size="sm" disabled={reviewingId === payment.id} onClick={() => setReviewPaymentId(payment.id)}>
                                Review
                              </Button>
                            </>
                          ) : payment.status === "failed" || payment.status === "expired" ? (
                            <Button size="sm" variant="outline" disabled={reviewingId === payment.id} onClick={() => requestPaymentUpdate(payment, "pending")}>
                              <RefreshCw className="size-4" /> Reopen
                            </Button>
                          ) : payment.status === "not_required" ? (
                            <span className="text-xs text-muted-foreground">No review needed</span>
                          ) : payment.status === "success" ? (
                            <span className="text-xs text-muted-foreground">Reviewed</span>
                          ) : null}
                        </div>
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
          <p className="text-muted-foreground">{data.total} payments · Page {data.page} of {data.totalPages}</p>
          <div className="flex gap-2">
            <Button variant="outline" disabled={loading || data.page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</Button>
            <Button variant="outline" disabled={loading || data.page >= data.totalPages} onClick={() => setPage((value) => value + 1)}>Next</Button>
          </div>
        </div>
      )}
      <Dialog
        open={selectedReviewPayment !== null}
        onOpenChange={(open) => {
          if (!open && !reviewingId) setReviewPaymentId("")
        }}
      >
        {selectedReviewPayment && (
          <DialogContent className="sm:max-w-lg">
            <DialogHeader>
              <DialogTitle>Review UPI payment</DialogTitle>
              <DialogDescription>
                Check the transfer in your bank account before marking it reviewed.
              </DialogDescription>
            </DialogHeader>
            <div className="grid gap-3 text-sm sm:grid-cols-2">
              <div>
                <p className="text-muted-foreground">Participant</p>
                <p className="font-medium">{selectedReviewPayment.participantName}</p>
                <p className="text-xs text-muted-foreground">{selectedReviewPayment.participantEmail}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Event</p>
                <p className="font-medium">{selectedReviewPayment.eventTitle}</p>
                <p className="text-xs text-muted-foreground">{selectedReviewPayment.departmentName}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Amount</p>
                <p className="font-medium">₹{selectedReviewPayment.amount.toLocaleString("en-IN")}</p>
              </div>
              <div>
                <p className="text-muted-foreground">Status</p>
                <StatusBadge status={selectedReviewPayment.status.replace("_", " ")} />
              </div>
              <div>
                <p className="text-muted-foreground">Submitted UPI reference</p>
                <p className="break-all font-medium">{selectedReviewPayment.transactionId || "Not provided"}</p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-muted-foreground">Submitted</p>
                <p className="font-medium">{formatDate(selectedReviewPayment.date)}</p>
              </div>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                disabled={reviewingId === selectedReviewPayment.id}
                onClick={() => requestPaymentUpdate(selectedReviewPayment, "expired")}
              >
                <Clock className="size-4" /> Expire
              </Button>
              <Button
                variant="destructive"
                disabled={reviewingId === selectedReviewPayment.id}
                onClick={() => requestPaymentUpdate(selectedReviewPayment, "failed")}
              >
                <X className="size-4" /> Mark failed
              </Button>
              <Button
                disabled={reviewingId === selectedReviewPayment.id || (selectedReviewPayment.transactionId ?? "").trim().length < 4}
                onClick={() => requestPaymentUpdate(selectedReviewPayment, "success")}
              >
                <Check className="size-4" /> Mark reviewed
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
      <Dialog
        open={actionConfirmation !== null}
        onOpenChange={(open) => {
          if (!open && !reviewingId) setActionConfirmation(null)
        }}
      >
        {actionConfirmation && (
          <DialogContent role="alertdialog" showCloseButton={false} className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{paymentActionLabel(actionConfirmation.status)}?</DialogTitle>
              <DialogDescription>
                {actionConfirmation.status === "success"
                  ? "Confirm that the payment has reached the organizer's account before marking it reviewed."
                  : actionConfirmation.status === "failed"
                    ? "Mark this payment as failed? This keeps the record available for later review."
                    : actionConfirmation.status === "expired"
                      ? "Mark this pending payment as expired?"
                      : "Reopen this payment so it can be reviewed again?"}
              </DialogDescription>
            </DialogHeader>
            <div className="rounded-lg bg-muted/50 p-3 text-sm">
              <p className="font-medium">{actionConfirmation.payment.participantName}</p>
              <p className="text-muted-foreground">
                {actionConfirmation.payment.eventTitle} · ₹{actionConfirmation.payment.amount.toLocaleString("en-IN")}
              </p>
            </div>
            <DialogFooter>
              <Button
                variant="outline"
                disabled={reviewingId === actionConfirmation.payment.id}
                onClick={() => setActionConfirmation(null)}
              >
                Cancel
              </Button>
              <Button
                variant={actionConfirmation.status === "failed" ? "destructive" : "default"}
                disabled={reviewingId === actionConfirmation.payment.id}
                onClick={() => void confirmPaymentUpdate()}
              >
                {reviewingId === actionConfirmation.payment.id
                  ? "Saving..."
                  : paymentActionLabel(actionConfirmation.status)}
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
      <Dialog
        open={actionFeedback !== null}
        onOpenChange={(open) => {
          if (!open) setActionFeedback(null)
        }}
      >
        {actionFeedback && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>{actionFeedback.title}</DialogTitle>
              <DialogDescription role={actionFeedback.isError ? "alert" : "status"}>
                {actionFeedback.message}
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Button onClick={() => setActionFeedback(null)}>Close</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </div>
  )
}
