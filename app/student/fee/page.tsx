"use client"

import { useState, useEffect } from "react"
import { Card, CardContent } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { AlertTriangle, Award, BookOpen, CheckCircle2, Clock, CreditCard, Loader2, Plus, ShieldQuestion, XCircle } from "lucide-react"
import Link from "next/link"
import { supabase } from "@/lib/supabase"
import { useToast } from "@/components/ui/sonner"
import { AWAITING_VERIFICATION, PAYMENT_REJECTED } from "@/lib/payment-status"
import { UpiPayBlock } from "@/components/student/upi-pay-block"
import { parsePaymentAmount } from "@/lib/amount-split"
import { getInstallmentPaymentTotals, getRemainingInstallmentBalance } from "@/lib/payment-balances"
import { PaymentReceiptButton } from "@/components/shared/payment-receipt-button"
import { LoadingIndicator } from "@/components/ui/loading-indicator"
import { PrintButton } from "@/components/shared/print-button"
import { buildStudentStatement } from "@/lib/fee-print"
import { installmentDisplayStatus } from "@/lib/installment-overdue"
import type { PrintReport } from "@/lib/print-report"

interface Installment {
  id: string
  statementSerial: number
  feeId: string
  courseSlug: string | null
  courseName: string
  label: string
  amount: number
  paidAmount: number
  balance: number
  remainingBalance: number
  pendingClaimAmount: number
  payableBalance: number
  dueDate: string
  paidDate: string | null
  status: "Paid" | "Pending" | "Partial"
  /** True while a payment claim for it sits with the institute, unreviewed. */
  awaitingVerification: boolean
}

/**
 * One row per enrolled course. A student asks "how much is left on the course I
 * am doing", and the answer is paid against pending — not a total across every
 * course they have ever enrolled in, which is what this page used to lead with
 * and what made a student with two courses unable to tell which one to pay.
 */
interface CourseBalance {
  /** The fees row id — what a payment is claimed against. */
  feeId: string
  slug: string
  name: string
  originalFee: number
  discountAmount: number
  totalFee: number
  paid: number
  pending: number
  /**
   * What the student can still pay right now. Less than `pending`, because a
   * claim already with the institute is spoken for and paying it again is how a
   * student ends up out of pocket twice.
   */
  payable: number
}

interface FeeData {
  course: string
  courseSlugs: string[]
  certifiableCourseSlugs: string[]
  courses: CourseBalance[]
  totalFee: number
  paid: number
  pending: number
  installments: Installment[]
}

interface AvailableCourse {
  slug: string
  name: string
  fee: number
}

/** One row per enrolled course — register_student() writes one fees row each. */
interface FeeRow {
  id: string
  course_slug: string | null
  original_fee: number
  discount_amount: number
  total_fee: number
  paid_amount: number
  pending_amount: number
}

interface PaymentTransaction {
  id: string
  amount: number
  payment_date: string
  method: string
  status: string
  description: string | null
  course_slug: string | null
  installment_id: string | null
  created_at: string
}

const fallbackFeeDetails: FeeData = {
  course: "Course",
  courseSlugs: [],
  certifiableCourseSlugs: [],
  courses: [],
  totalFee: 0,
  paid: 0,
  pending: 0,
  installments: [],
}

export default function StudentFee() {
  const { toast } = useToast()
  const [loading, setLoading] = useState(true)
  const [isOldStudent, setIsOldStudent] = useState(false)
  const [feeDetails, setFeeDetails] = useState<FeeData>(fallbackFeeDetails)
  const [refreshKey, setRefreshKey] = useState(0)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [studentId, setStudentId] = useState<string | null>(null)
  const [studentName, setStudentName] = useState("")
  const [studentPhone, setStudentPhone] = useState<string | null>(null)
  const [transactions, setTransactions] = useState<PaymentTransaction[]>([])
  const [transactionsLoading, setTransactionsLoading] = useState(true)
  const [transactionsError, setTransactionsError] = useState<string | null>(null)
  const [awaitingVerification, setAwaitingVerification] = useState<{
    count: number
    amount: number
  } | null>(null)
  /**
   * Claims the institute refused. Kept as raw rows rather than resolved labels
   * because this fetch deliberately runs before the schedule is loaded, so a
   * student who has no fee rows yet still learns a claim of theirs was turned
   * down instead of finding a balance that moved for no visible reason.
   */
  const [rejectedClaims, setRejectedClaims] = useState<{
    amount: number
    installmentId: string | null
  }[]>([])

  const [payOpen, setPayOpen] = useState(false)
  const [method, setMethod] = useState("upi")
  const [reference, setReference] = useState("")
  /**
   * Which course the student is paying towards, and how much.
   *
   * One course and one figure, because that is what "I am paying ₹2,000 of my
   * ₹5,000 fee" means. There is deliberately no per-installment selection and no
   * per-installment box: the student is not asked to decide how their own money
   * divides, and the two parallel lists of boxes were the same payment being
   * described two ways on one screen. Whatever they type is exactly what gets
   * claimed, and the schedule below says when the rest falls due.
   */
  const [payCourseId, setPayCourseId] = useState("")
  const [payAmount, setPayAmount] = useState("")
  const [paid, setPaid] = useState(false)
  const [paying, setPaying] = useState(false)
  const [enrollOpen, setEnrollOpen] = useState(false)
  const [availableCourses, setAvailableCourses] = useState<AvailableCourse[]>([])
  const [selectedCourseSlug, setSelectedCourseSlug] = useState("")
  const [enrollPaymentAmount, setEnrollPaymentAmount] = useState("")
  const [enrollPaymentMethod, setEnrollPaymentMethod] = useState("upi")
  const [enrollPaymentReference, setEnrollPaymentReference] = useState("")
  const [loadingCourses, setLoadingCourses] = useState(false)
  const [enrolling, setEnrolling] = useState(false)

  useEffect(() => {
    const fetchFeeData = async () => {
      setLoading(true)
      setLoadError(null)
      setTransactionsLoading(true)
      setTransactionsError(null)

      const { data: { user } } = await supabase.auth.getUser()
      if (!user) {
        setLoading(false)
        setTransactionsLoading(false)
        return
      }

      const { data: student, error: studentError } = await supabase
        .from("students")
        .select("id, course_slug, full_name, branch_id, phone")
        .eq("user_id", user.id)
        .maybeSingle()

      const { data: oldStudent, error: oldStudentError } = !student && !studentError
        ? await supabase
            .from("old_students")
            .select("id, full_name")
            .eq("user_id", user.id)
            .maybeSingle()
        : { data: null, error: null }

      if (studentError || oldStudentError || (!student && !oldStudent)) {
        console.error("[fee] student lookup failed:", {
          student: studentError?.message,
          oldStudent: oldStudentError?.message,
        })
        setLoadError(
          studentError?.message ??
            oldStudentError?.message ??
            "No student record is linked to this account."
        )
        setLoading(false)
        setTransactionsLoading(false)
        return
      }

      if (oldStudent) {
        setIsOldStudent(true)
        setStudentName(oldStudent.full_name)
        setLoading(false)
        setTransactionsLoading(false)
        return
      }

      if (!student) {
        setLoadError("No student record is linked to this account.")
        setLoading(false)
        setTransactionsLoading(false)
        return
      }

      setStudentId(student.id)
      setStudentName(student.full_name)
      setStudentPhone(student.phone)

      const { data: paymentRows, error: paymentsError } = await supabase
        .from("payments")
        .select("id, amount, payment_date, method, status, description, course_slug, installment_id, created_at")
        .eq("student_id", student.id)
        .order("created_at", { ascending: false })

      if (paymentsError) {
        console.error("[fee] transaction history lookup failed:", paymentsError.message)
        setTransactionsError("We couldn't load your transaction history. Please refresh the page.")
      } else {
        setTransactions((paymentRows ?? []) as PaymentTransaction[])
      }
      setTransactionsLoading(false)

      // Every enrolled course has its own fees row, so this is a list. It used to
      // be read with .single(), which fails outright the moment a student enrols
      // in two courses — the form allows six — and left the page showing zeros
      // with a "Pay now" button that did nothing, because the single id it had
      // held was never set.
      const { data: feeRowsResult, error: feesError } = await supabase
        .from("fees")
        .select("id, course_slug, original_fee, discount_amount, total_fee, paid_amount, pending_amount")
        .eq("student_id", student.id)

      if (feesError) {
        console.error("[fee] fees lookup failed:", feesError.message)
        setLoadError("We couldn't load your fee details. Please refresh the page.")
        setLoading(false)
        return
      }

      const rows = (feeRowsResult ?? []) as FeeRow[]

      // Read claims before the early return so the displayed balance can exclude
      // money already awaiting review, even when this student has no fee rows.
      const { data: pendingPayments } = await supabase
        .from("payments")
        .select("amount, installment_id")
        .eq("student_id", student.id)
        .eq("status", AWAITING_VERIFICATION)
      const pendingClaimTotal = (pendingPayments ?? []).reduce(
        (sum, payment) => sum + Number(payment.amount),
        0
      )

      // Assigned unconditionally. Guarding on length left the banner in place
      // after the last claim was reconciled, telling the student money was with
      // the institute when it had already been credited or refused.
      setAwaitingVerification(
        pendingPayments && pendingPayments.length > 0
          ? {
              count: pendingPayments.length,
              amount: pendingPayments.reduce(
                (sum: number, p: { amount: number }) => sum + Number(p.amount),
                0
              ),
            }
          : null
      )

      // A refused claim is not a settled balance and not a claim in flight — the
      // installment is payable again, and the student needs to be told that is
      // why the amount came back.
      const { data: rejectedPayments } = await supabase
        .from("payments")
        .select("amount, installment_id")
        .eq("student_id", student.id)
        .eq("status", PAYMENT_REJECTED)

      setRejectedClaims(
        (rejectedPayments ?? []).map((p: { amount: number; installment_id: string | null }) => ({
          amount: Number(p.amount),
          installmentId: p.installment_id ?? null,
        }))
      )

      if (rows.length === 0) { setLoading(false); return }

      const feeIds = rows.map((r) => r.id)

      // Course names are needed before anything is grouped, since every balance
      // on this page is reported against the course it belongs to.
      const slugs = [...new Set(rows.map((r) => r.course_slug).filter((s): s is string => Boolean(s)))]

      let namesBySlug: Record<string, string> = {}
      if (slugs.length > 0) {
        const { data: courseRows, error: courseError } = await supabase
          .from("courses")
          .select("slug, name")
          .in("slug", slugs)

        if (courseError) {
          console.error("[fee] course lookup failed:", courseError.message)
        } else if (courseRows && courseRows.length > 0) {
          namesBySlug = Object.fromEntries(
            courseRows.map((c) => [c.slug as string, c.name as string])
          )
        }
      }

      const feeById = new Map(rows.map((r) => [r.id, r]))
      const nameFor = (slug: string | null) => (slug ? namesBySlug[slug] ?? slug : "Course")

      const [installmentsRes] = await Promise.all([
        supabase.from("fee_installments").select("*").in("fee_id", feeIds),
      ])

      if (installmentsRes.error) {
        console.error("[fee] schedule lookup failed:", installmentsRes.error.message)
      }

      // Which installments already have an unreviewed claim against them. Without
      // this the student could pay the same installment twice: the second claim
      // would be filed, and verifying both would credit the fee row twice.
      const claimedIds = new Set(
        (pendingPayments ?? [])
          .map((payment) => payment.installment_id)
          .filter((id): id is string => Boolean(id))
      )

      const { data: settledPayments, error: settledPaymentsError } = await supabase
        .from("payments")
        .select("installment_id, amount, payment_date, created_at")
        .eq("student_id", student.id)
        .eq("status", "Paid")
        .not("installment_id", "is", null)
        .order("created_at", { ascending: false })

      if (settledPaymentsError) {
        console.error("[fee] settled payment lookup failed:", settledPaymentsError.message)
        setLoadError("We couldn't load your payment balances. Please refresh the page.")
        setLoading(false)
        return
      }

      const paidByInstallment: Record<string, number> = {}
      const lastPaidDateByInstallment: Record<string, string> = {}
      for (const payment of settledPayments ?? []) {
        if (!payment.installment_id) continue
        paidByInstallment[payment.installment_id] =
          (paidByInstallment[payment.installment_id] ?? 0) + Number(payment.amount)
        if (!lastPaidDateByInstallment[payment.installment_id]) {
          lastPaidDateByInstallment[payment.installment_id] = payment.payment_date
        }
      }
      const pendingByInstallment = getInstallmentPaymentTotals(
        (pendingPayments ?? []).map((payment) => ({
          installment_id: payment.installment_id,
          amount: Number(payment.amount),
          status: AWAITING_VERIFICATION,
        }))
      )

      // One row per installment, kept as itself. These used to be merged by the
      // number at the end of their label, so "Installment 1" of two different
      // courses became one line with the sum of both — a student enrolled in
      // two courses was shown a single figure that belonged to neither, and a
      // payment against it could not be traced back to a course at all.
      const installments: Installment[] = (installmentsRes.data ?? [])
        .map((i) => {
          const amount = Number(i.amount)
          const ledgerPaid = paidByInstallment[i.id] ?? 0
          const paidAmount = Math.min(amount, i.status === "Paid" ? Math.max(ledgerPaid, amount) : ledgerPaid)
          const balance = Math.max(0, Number((amount - paidAmount).toFixed(2)))
          const pendingClaimAmount = Math.min(balance, pendingByInstallment.get(i.id as string)?.pending ?? 0)
          const remainingBalance = getRemainingInstallmentBalance(amount, {
            paid: paidAmount,
            pending: pendingClaimAmount,
          })
          const awaitingVerification = claimedIds.has(i.id as string)
          const feeRow = feeById.get(i.fee_id as string)

          return {
            id: i.id as string,
            statementSerial: i.statement_serial as number,
            feeId: i.fee_id as string,
            courseSlug: (feeRow?.course_slug ?? null) as string | null,
            courseName: nameFor((feeRow?.course_slug ?? null) as string | null),
            label: i.label,
            amount,
            paidAmount,
            balance,
            remainingBalance,
            pendingClaimAmount,
            payableBalance: balance > 0 && !awaitingVerification ? balance : 0,
            dueDate: i.due_date,
            paidDate: lastPaidDateByInstallment[i.id as string] ?? i.paid_date,
            status: balance === 0 ? "Paid" as const : paidAmount > 0 ? "Partial" as const : "Pending" as const,
            awaitingVerification,
          }
        })
        .sort(
          (a, b) =>
            a.courseName.localeCompare(b.courseName) ||
            a.dueDate.localeCompare(b.dueDate) ||
            a.label.localeCompare(b.label)
        )

      const totalFee = rows.reduce((sum, r) => sum + Number(r.total_fee), 0)
      const totalPaid = rows.reduce((sum, r) => sum + Number(r.paid_amount), 0)
      const totalPending = rows.reduce((sum, r) => sum + Number(r.pending_amount), 0)

      // payable is worked out per course from its own installments, so a course
      // with a claim already in flight shows less owing than its raw pending
      // figure suggests. Reading pending_amount alone would invite a second claim
      // for money the institute is already holding.
      const payableByFee = new Map<string, number>()
      for (const installment of installments) {
        payableByFee.set(
          installment.feeId,
          Number(((payableByFee.get(installment.feeId) ?? 0) + installment.payableBalance).toFixed(2))
        )
      }

      const courses: CourseBalance[] = rows
        .map((fee) => ({
          feeId: fee.id,
          slug: fee.course_slug as string,
          name: nameFor(fee.course_slug),
          originalFee: Number(fee.original_fee ?? fee.total_fee),
          discountAmount: Number(fee.discount_amount ?? 0),
          totalFee: Number(fee.total_fee),
          paid: Number(fee.paid_amount),
          pending: Math.max(
            0,
            Number((
              Number(fee.pending_amount) -
              installments
                .filter((installment) => installment.feeId === fee.id)
                .reduce((sum, installment) => sum + installment.pendingClaimAmount, 0)
            ).toFixed(2))
          ),
          payable: payableByFee.get(fee.id) ?? Number(fee.pending_amount),
        }))
        .sort((a, b) => a.name.localeCompare(b.name))

      const schedulesByFee = new Map<string, string[]>()
      for (const installment of installmentsRes.data ?? []) {
        const statuses = schedulesByFee.get(installment.fee_id) ?? []
        statuses.push(installment.status)
        schedulesByFee.set(installment.fee_id, statuses)
      }
      const certifiableCourseSlugs = rows
        .filter((fee) => {
          if (!fee.course_slug || Number(fee.pending_amount) > 0) return false
          const statuses = schedulesByFee.get(fee.id) ?? []
          return statuses.length > 0 && statuses.every((status) => status === "Paid")
        })
        .map((fee) => fee.course_slug as string)

      const courseName = courses.map((c) => c.name).join(", ") || "Course"

      setFeeDetails({
        course: courseName,
        courseSlugs: slugs,
        certifiableCourseSlugs,
        courses,
        totalFee,
        paid: totalPaid,
        pending: Math.max(0, Number((totalPending - pendingClaimTotal).toFixed(2))),
        installments,
      })

      setLoading(false)
    }

    fetchFeeData()
  }, [refreshKey])

  async function openEnrollmentDialog() {
    setEnrollOpen(true)
    setLoadingCourses(true)
    setSelectedCourseSlug("")
    setEnrollPaymentAmount("")
    setEnrollPaymentMethod("upi")
    setEnrollPaymentReference("")

    const { data, error } = await supabase
      .from("courses")
      .select("slug, name, fee_numeric")
      .eq("status", "active")
      .order("name")

    if (error) {
      console.error("[fee] available course lookup failed:", error.message)
      toast("We couldn't load available courses. Please try again.", { variant: "destructive" })
      setAvailableCourses([])
    } else {
      const enrolled = new Set(feeDetails.courseSlugs)
      setAvailableCourses(
        (data ?? [])
          .filter((course) => !enrolled.has(course.slug))
          .map((course) => ({ slug: course.slug, name: course.name, fee: Number(course.fee_numeric) || 0 }))
      )
    }

    setLoadingCourses(false)
  }

  async function handleAddCourse() {
    if (enrolling || !selectedCourseSlug) return

    const course = availableCourses.find((item) => item.slug === selectedCourseSlug)
    const payment = parsePaymentAmount(enrollPaymentAmount.trim() || null)

    if (payment.error) {
      toast(payment.error, { variant: "destructive" })
      return
    }

    if (payment.amount !== null && course && payment.amount > course.fee) {
      toast(`The amount cannot exceed the course fee of ₹${course.fee.toLocaleString("en-IN")}.`, {
        variant: "destructive",
      })
      return
    }

    setEnrolling(true)

    try {
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token

      if (!token) {
        toast("Your session has expired. Please sign in again.", { variant: "destructive" })
        return
      }

      const response = await fetch("/api/student/enroll-course", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          courseSlug: selectedCourseSlug,
          paymentAmount: payment.amount,
          paymentMethod: enrollPaymentMethod,
          paymentReference: enrollPaymentReference.trim(),
        }),
      })
      const result = (await response.json()) as {
        error?: string
        totalFee?: number
        paymentClaimedAmount?: number | null
      }

      if (!response.ok) {
        toast(result.error ?? "We couldn't add that course.", { variant: "destructive" })
        return
      }

      const courseName = course?.name
      const claimedAmount = Number(result.paymentClaimedAmount ?? 0)
      const remainingAmount = Math.max(0, Number((Number(result.totalFee ?? course?.fee ?? 0) - claimedAmount).toFixed(2)))
      toast(
        claimedAmount > 0
          ? `${courseName ?? "Course"} added. ₹${claimedAmount.toLocaleString("en-IN")} submitted for verification; ₹${remainingAmount.toLocaleString("en-IN")} remains due.`
          : `${courseName ?? "Course"} added. The full fee remains due.`,
        { variant: "success", duration: 6000 }
      )
      setEnrollOpen(false)
      setSelectedCourseSlug("")
      setEnrollPaymentAmount("")
      setEnrollPaymentReference("")
      setRefreshKey((key) => key + 1)
    } catch {
      toast("We couldn't add that course. Please try again.", { variant: "destructive" })
    } finally {
      setEnrolling(false)
    }
  }

  /**
   * Courses with something left to pay, largest balance first so the biggest
   * bill is the one a student lands on.
   */
  const payableCourses = feeDetails.courses.filter((course) => course.payable > 0)

  /**
   * Refused claims, resolved to installment names. The payment rows only carry
   * the installment id, and the schedule is the sole place that turns it back
   * into something a student recognises — so the lookup lives here, after
   * `feeDetails` is filled, rather than in the fetch.
   *
   * Counted by distinct installment rather than by payment row: someone whose
   * claim was refused twice for the same installment still owes it once.
   */
  const rejectedLabels = [
    ...new Set(
      rejectedClaims
        .map((c) => c.installmentId)
        .filter((id): id is string => Boolean(id))
        .map((id) => feeDetails.installments.find((i) => i.id === id)?.label)
        .filter((label): label is string => Boolean(label))
    ),
  ]
  const rejectedTotal = rejectedClaims.reduce((sum, c) => sum + c.amount, 0)

  const payingCourse = payableCourses.find((course) => course.feeId === payCourseId) ?? null

  // An emptied box means nothing is being claimed, not "the whole balance". The
  // field arrives pre-filled, so a blank can only come from clearing it — and
  // quietly reading that as "pay it all" would be the worst possible guess.
  const payTotal = Number((payAmount.trim() === "" ? 0 : Number(payAmount) || 0).toFixed(2))

  /**
   * The one thing worth refusing before a request is made: a figure larger than
   * what is actually owing. Paying more is not a bigger payment, it is a second
   * claim for money already claimed.
   */
  const payProblem =
    !payingCourse
      ? "Choose a course to pay towards."
      : payAmount.trim() === ""
        ? null
        : !Number.isFinite(Number(payAmount)) || Number(payAmount) <= 0
          ? "Enter an amount greater than zero."
          : !Number.isInteger(Number(payAmount))
            ? "The payment amount must be a whole number of rupees."
          : Number(payAmount) > payingCourse.payable + 0.005
            ? `${payingCourse.name} still owes ₹${payingCourse.payable.toLocaleString("en-IN")}. Enter a figure up to that.`
            : null

  /** Opens the dialog with the course pre-chosen and the box showing what is owed. */
  function openPayDialog(courseId?: string) {
    const target = courseId ?? payableCourses[0]?.feeId ?? ""
    setPayCourseId(target)
    const course = payableCourses.find((item) => item.feeId === target)
    setPayAmount(course ? String(course.payable) : "")
    setReference("")
    setMethod("upi")
    setPayOpen(true)
  }

  function changePayCourse(nextFeeId: string) {
    setPayCourseId(nextFeeId)
    const course = payableCourses.find((item) => item.feeId === nextFeeId)
    // Re-offered as what is owed on the newly chosen course, not carried over: a
    // figure from a different course is not a figure this student meant.
    setPayAmount(course ? String(course.payable) : "")
  }

  async function handlePay() {
    if (paying || !studentId) return

    if (!payingCourse || payProblem || payTotal <= 0) {
      if (payProblem) toast(payProblem, { variant: "warning" })
      else if (payTotal <= 0) toast("Enter an amount greater than zero.", { variant: "warning" })
      return
    }

    setPaying(true)

    try {
      // The endpoint verifies the session server-side and reads the fee balance
      // from the database, so nothing about what is owed is trusted from here.
      const { data: sessionData } = await supabase.auth.getSession()
      const token = sessionData.session?.access_token

      if (!token) {
        toast("Your session has expired. Please sign in again.", { variant: "destructive" })
        setPaying(false)
        return
      }

      // One figure, sent exactly as typed. Which schedule line it lands on is
      // settled server-side, oldest first, so the student never has to divide
      // their own payment across the fee.
      const res = await fetch("/api/installments/submit", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          feeId: payingCourse.feeId,
          amount: payTotal,
          method,
          reference,
        }),
      })

      const json = (await res.json()) as { error?: string; count?: number; amount?: number }

      if (!res.ok) {
        toast(json.error ?? "We couldn't record your payment. Nothing was charged.", {
          variant: "destructive",
        })
        setPaying(false)
        return
      }

      // The claim is filed, not settled. Say so plainly — the balance only moves
      // once the institute verifies the reference.
      toast(
        `₹${(json.amount ?? payTotal).toLocaleString("en-IN")} claimed for ${payingCourse.name}. Awaiting verification.`,
        { variant: "success", duration: 6000 }
      )

      setReference("")
      setPayAmount("")
      setPaid(true)
      setRefreshKey((key) => key + 1)
      setTimeout(() => {
        setPayOpen(false)
        setTimeout(() => {
          setPaid(false)
          setPaying(false)
        }, 300)
      }, 1800)
    } catch {
      setPaying(false)
      toast("We couldn't record your payment. Nothing was charged — please try again.", {
        variant: "destructive",
      })
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:px-8 lg:py-10">
        <div className="flex items-center justify-center py-20">
          <div className="size-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      </div>
    )
  }

  if (loadError) {
    return (
      <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:px-8 lg:py-10">
        <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-6 text-sm text-destructive">
          {loadError}
        </div>
      </div>
    )
  }

  if (isOldStudent) {
    return (
      <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:px-8 lg:py-10">
        <div>
          <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold">Fee Details</h1>
          <p className="text-sm text-muted-foreground">{studentName}</p>
        </div>
        <Card>
          <CardContent className="p-6 text-center sm:p-8">
            <div className="mx-auto mb-3 flex size-11 items-center justify-center rounded-full bg-muted">
              <CreditCard className="size-5 text-muted-foreground" />
            </div>
            <p className="font-semibold">No fee records for old students</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Old student profiles are reference-only and do not have fee or payment records.
            </p>
          </CardContent>
        </Card>
      </div>
    )
  }

  /**
   * The student's own copy of the fee, on one sheet.
   *
   * Built from `feeDetails` — the rows already rendered above the button — so the
   * printout is exactly what is on screen. This is the same statement the counter
   * can print from the admin side, which is the point: one template, so a student
   * and the institute are never looking at two different descriptions of the same
   * balance.
   */
  function buildStatement(): PrintReport {
    return buildStudentStatement({
      title: "Fee Statement",
      subtitle: "Installment schedule and payment progress",
      studentName: studentName || "Student",
      studentId,
      installments: feeDetails.installments.map((inst) => ({
        course: inst.courseName,
        label: inst.label,
        dueDate: inst.dueDate,
        paidDate: inst.paidDate,
        amount: inst.amount,
        paidAmount: inst.paidAmount,
        awaitingAmount: inst.pendingClaimAmount,
        balance: inst.remainingBalance,
        status: inst.status,
      })),
    })
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6 lg:px-8 lg:py-10">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-xl sm:text-2xl lg:text-3xl font-bold">Fee Details</h1>
          <p className="text-sm lg:text-base text-muted-foreground">{feeDetails.course}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" className="gap-1.5" onClick={openEnrollmentDialog}>
            <Plus className="size-4" />
            Add Course
          </Button>
          {feeDetails.certifiableCourseSlugs.length > 0 && (
            <Link href="/student/certificates" className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-background px-3 py-2 text-sm font-medium hover:bg-muted transition-colors">
              <Award className="size-4" />
              <span>Request Certificate</span>
            </Link>
          )}
          <Button
            size="sm"
            className="gap-1.5 px-3 py-2 text-sm h-auto"
            onClick={() => openPayDialog()}
            disabled={payableCourses.length === 0}
          >
            <CreditCard className="size-4" />
            Pay Now
          </Button>
          <Dialog open={payOpen} onOpenChange={setPayOpen}>
            <DialogContent className="w-[calc(100%-1rem)] max-w-[calc(100%-1rem)] max-h-[85dvh] overflow-y-auto sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Make a Payment</DialogTitle>
                <DialogDescription>
                  Pay any amount you like towards your fee. Whatever is left stays owing, and you can
                  come back and pay the rest whenever you can.
                </DialogDescription>
              </DialogHeader>
              {paid ? (
                <div className="py-8 text-center space-y-3">
                  <div className="size-16 mx-auto rounded-full bg-emerald-100 flex items-center justify-center">
                    <CheckCircle2 className="size-8 text-emerald-600" />
                  </div>
                  <p className="font-semibold text-emerald-600">Payment submitted!</p>
                  <p className="text-sm text-muted-foreground">
                    Our team will verify your reference and your balance will update.
                  </p>
                </div>
              ) : payableCourses.length === 0 ? (
                <div className="py-8 text-center text-sm text-muted-foreground">
                  {feeDetails.courses.length === 0
                    ? "You have no fee to pay yet."
                    : "Nothing is payable right now — everything is either paid or already awaiting verification."}
                </div>
              ) : (
                <div className="space-y-4 pt-2">
                  {/* Opening a pay dialog with a course named needs that course
                      selected, otherwise the amount shown would belong to a
                      different course than the one the button came from. */}
                  {payOpen && !payingCourse && payableCourses[0] && (
                    <div className="rounded-lg bg-muted/40 p-3 text-xs text-muted-foreground">
                      Choose a course to pay towards.
                    </div>
                  )}
                  {/* Only worth a chooser when there is a choice to make. */}
                  {payableCourses.length > 1 ? (
                    <div className="space-y-2">
                      <Label htmlFor="pay-course">Course</Label>
                      <select
                        id="pay-course"
                        value={payCourseId}
                        onChange={(event) => changePayCourse(event.target.value)}
                        className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                      >
                        {payableCourses.map((course) => (
                          <option key={course.feeId} value={course.feeId}>
                            {course.name} — ₹{course.payable.toLocaleString("en-IN")} owing
                          </option>
                        ))}
                      </select>
                    </div>
                  ) : payingCourse && (
                    <p className="text-sm font-medium">{payingCourse.name}</p>
                  )}

                  <div className="space-y-2">
                    <Label htmlFor="pay-amount">Amount</Label>
                    <div className="flex gap-2">
                      <Input
                        id="pay-amount"
                        type="number"
                        inputMode="numeric"
                        min="1"
                        max={payingCourse?.payable}
                        step="1"
                        value={payAmount}
                        placeholder="0"
                        aria-label="Amount you are paying"
                        aria-invalid={Boolean(payProblem)}
                        onChange={(event) => setPayAmount(event.target.value)}
                        className={payProblem ? "h-10 border-destructive" : "h-10"}
                      />
                      {payingCourse && (
                        <Button
                          type="button"
                          variant="outline"
                          className="shrink-0"
                          onClick={() => setPayAmount(String(payingCourse.payable))}
                          disabled={Number(payAmount) === payingCourse.payable}
                        >
                          Pay it all
                        </Button>
                      )}
                    </div>
                    {payingCourse && !payProblem && (
                      <p className="text-xs text-muted-foreground">
                        Any figure up to ₹{payingCourse.payable.toLocaleString("en-IN")}.
                        {payTotal > 0 && (
                          <>
                            {" "}
                            ₹{(payingCourse.payable - payTotal).toLocaleString("en-IN")} will still be owing
                            afterwards.
                          </>
                        )}
                      </p>
                    )}
                    {payProblem && (
                      <p className="text-xs font-medium text-destructive">{payProblem}</p>
                    )}
                  </div>

                  <div className="space-y-2">
                    <Label htmlFor="pay-reference">
                      {method === "upi" ? "UTR number (optional)" : "Transaction reference (optional)"}
                    </Label>
                    <Input
                      id="pay-reference"
                      value={reference}
                      onChange={(e) => setReference(e.target.value)}
                      placeholder={method === "upi" ? "Enter your UTR number (optional)" : "Enter the transaction ID"}
                    />
                    <p className="text-xs text-muted-foreground">
                      {method === "upi"
                        ? "Enter the UTR shown in your UPI payment confirmation."
                        : "This helps us verify your payment faster."}
                    </p>
                  </div>

                  <div className="space-y-2">
                    <Label>Payment Method</Label>
                    <div className="space-y-2">
                      {[
                        { value: "upi", label: "UPI" },
                        { value: "cash", label: "Cash" },
                        { value: "bank", label: "Bank Transfer" },
                      ].map((opt) => (
                        <label key={opt.value} className="flex items-center gap-2 cursor-pointer">
                          <input
                            type="radio"
                            name="method"
                            value={opt.value}
                            checked={method === opt.value}
                            onChange={(e) => setMethod(e.target.value)}
                            className="accent-primary"
                          />
                          <span className="text-sm">{opt.label}</span>
                        </label>
                      ))}
                    </div>
                  </div>

                  {method === "upi" && (
                    <UpiPayBlock />
                  )}

                  <div className="space-y-2">
                    <Button
                      className="w-full gap-2"
                      onClick={handlePay}
                      disabled={
                        paying
                        || !payingCourse
                        || Boolean(payProblem)
                        || payTotal <= 0
                      }
                    >
                      {paying ? (
                        <>
                          <Loader2 className="size-4 animate-spin" />
                          Processing...
                        </>
                      ) : (
                        <>
                          <CreditCard className="size-4" />
                          Pay ₹{payTotal.toLocaleString("en-IN")}
                        </>
                      )}
                    </Button>
                  </div>
                </div>
              )}
            </DialogContent>
          </Dialog>
          <Dialog open={enrollOpen} onOpenChange={setEnrollOpen}>
            <DialogContent className="w-[calc(100%-1rem)] max-w-[calc(100%-1rem)] max-h-[85dvh] overflow-y-auto sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Enroll in another course</DialogTitle>
                <DialogDescription>
                  Add a course and optionally submit a custom payment amount for verification.
                </DialogDescription>
              </DialogHeader>

              {loadingCourses ? (
                <div className="flex items-center justify-center py-8">
                  <Loader2 className="size-6 animate-spin text-muted-foreground" />
                </div>
              ) : availableCourses.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  No additional active courses are available right now.
                </p>
              ) : (
                <div className="space-y-4">
                  <div className="space-y-2">
                    <Label htmlFor="additional-course">Course</Label>
                    <select
                      id="additional-course"
                      value={selectedCourseSlug}
                      onChange={(event) => setSelectedCourseSlug(event.target.value)}
                      className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                    >
                      <option value="">Choose a course</option>
                      {availableCourses.map((course) => (
                        <option key={course.slug} value={course.slug}>
                          {course.name} — ₹{course.fee.toLocaleString("en-IN")}
                        </option>
                      ))}
                    </select>
                  </div>

                  {selectedCourseSlug && (() => {
                    const course = availableCourses.find((item) => item.slug === selectedCourseSlug)
                    const parsedAmount = parsePaymentAmount(enrollPaymentAmount.trim() || null)
                    const paymentAmount = parsedAmount.amount ?? 0
                    const remainingAmount = Math.max(0, (course?.fee ?? 0) - paymentAmount)

                    return (
                      <>
                        <div className="space-y-2">
                          <Label htmlFor="enroll-payment-amount">Custom amount to pay</Label>
                          <Input
                            id="enroll-payment-amount"
                            type="number"
                            inputMode="numeric"
                            min="1"
                            max={course?.fee}
                            step="1"
                            value={enrollPaymentAmount}
                            onChange={(event) => setEnrollPaymentAmount(event.target.value)}
                            placeholder="Enter an amount or leave blank to pay later"
                          />
                          <p className="text-xs text-muted-foreground">
                            Enter one custom amount. You do not need to divide the fee into installments.
                          </p>
                        </div>

                        {paymentAmount > 0 && (
                          <>
                            <div className="space-y-2">
                              <Label>Payment method</Label>
                              <div className="flex flex-wrap gap-x-5 gap-y-2">
                                {[
                                  { value: "upi", label: "UPI" },
                                  { value: "cash", label: "Cash" },
                                  { value: "bank", label: "Bank Transfer" },
                                ].map((option) => (
                                  <label key={option.value} className="flex cursor-pointer items-center gap-2">
                                    <input
                                      type="radio"
                                      name="enroll-payment-method"
                                      value={option.value}
                                      checked={enrollPaymentMethod === option.value}
                                      onChange={(event) => setEnrollPaymentMethod(event.target.value)}
                                      className="accent-primary"
                                    />
                                    <span className="text-sm">{option.label}</span>
                                  </label>
                                ))}
                              </div>
                            </div>

                            <div className="space-y-2">
                              <Label htmlFor="enroll-payment-reference">
                                {enrollPaymentMethod === "upi" ? "UTR number (optional)" : "Transaction reference (optional)"}
                              </Label>
                              <Input
                                id="enroll-payment-reference"
                                value={enrollPaymentReference}
                                onChange={(event) => setEnrollPaymentReference(event.target.value)}
                                placeholder={enrollPaymentMethod === "upi" ? "Enter your UTR number (optional)" : "Enter the transaction ID"}
                              />
                            </div>

                            {enrollPaymentMethod === "upi" && (
                              <UpiPayBlock />
                            )}
                          </>
                        )}

                        <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-300">
                          <p className="font-semibold">
                            ₹{remainingAmount.toLocaleString("en-IN")} will remain due
                          </p>
                          <p className="mt-1 text-xs text-amber-800/80 dark:text-amber-300/80">
                            The unpaid balance will appear in the yellow pending-fee reminder. Any submitted amount stays pending until verified.
                          </p>
                        </div>
                      </>
                    )
                  })()}

                  <Button
                    className="w-full gap-2"
                    onClick={handleAddCourse}
                    disabled={
                      enrolling
                      || !selectedCourseSlug
                    }
                  >
                    {enrolling ? <Loader2 className="size-4 animate-spin" /> : <BookOpen className="size-4" />}
                    {enrolling
                      ? "Submitting..."
                      : enrollPaymentAmount.trim()
                        ? "Add Course & Submit Payment"
                        : "Add Course"}
                  </Button>
                </div>
              )}
            </DialogContent>
          </Dialog>
        </div>
      </div>

      {/* Verification */}
      {awaitingVerification && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <ShieldQuestion className="size-5 shrink-0 text-amber-600 dark:text-amber-400" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-amber-700 dark:text-amber-400">
                {awaitingVerification.count === 1 ? "Payment" : "Payments"} awaiting verification
              </p>
              <p className="mt-0.5 text-xs sm:text-sm text-muted-foreground">
                &nbsp;&#8377;{awaitingVerification.amount.toLocaleString("en-IN")} is awaiting review.
                The remaining balances below already exclude these claims. Please wait for them to
                clear before paying those amounts again.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* Refusal — sits above the balance because it explains why an amount the
          student thought was cleared is due again. Without it the installment
          silently becomes payable a second time and reads as a double charge. */}
      {rejectedClaims.length > 0 && (
        <div className="rounded-xl border border-destructive/40 bg-destructive/5 p-4 sm:p-5">
          <div className="flex items-start gap-3">
            <XCircle className="size-5 shrink-0 text-destructive" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold text-destructive">
                {rejectedClaims.length === 1
                  ? "Payment refused"
                  : `${rejectedClaims.length} payments refused`}
              </p>
              <p className="mt-0.5 text-xs sm:text-sm text-muted-foreground">
                &nbsp;&#8377;{rejectedTotal.toLocaleString("en-IN")} was not accepted, so no money
                was counted and it is due again. Nothing is owed twice — the installments below can
                be paid again with a reference our team can check.
              </p>
              {rejectedLabels.length > 0 && (
                <p className="mt-1 text-xs sm:text-sm font-medium">{rejectedLabels.join(", ")}</p>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Per-course balances. What a student asks for is "what is left on the
          course I am doing", and a single combined figure across every course
          cannot be paid against any one of them. */}
      <Card>
        <CardContent className="p-5 sm:p-6 lg:p-8">
          <h2 className="mb-4 text-base font-semibold lg:mb-6 lg:text-xl">Paid and pending, by course</h2>

          <div className="space-y-3">
            {feeDetails.courses.map((course) => (
              <div
                key={course.slug || course.name}
                className="rounded-xl border border-border p-4 lg:p-5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="text-sm font-medium lg:text-base">{course.name}</p>
                  <p className="text-xs text-muted-foreground lg:text-sm">
                    Fee ₹{course.totalFee.toLocaleString("en-IN")}
                  </p>
                </div>
                {course.discountAmount > 0 && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    Listed fee ₹{course.originalFee.toLocaleString("en-IN")} · Discount −₹{course.discountAmount.toLocaleString("en-IN")}
                  </p>
                )}

                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div className="rounded-lg bg-emerald-500/10 px-3 py-2.5">
                    <p className="text-xs text-muted-foreground">Paid</p>
                    <p className="text-lg font-bold text-emerald-600 lg:text-xl">
                      ₹{course.paid.toLocaleString("en-IN")}
                    </p>
                  </div>
                  <div className="rounded-lg bg-amber-500/10 px-3 py-2.5">
                    <p className="text-xs text-muted-foreground">Still due</p>
                    <p className="text-lg font-bold text-amber-600 lg:text-xl">
                      ₹{course.pending.toLocaleString("en-IN")}
                    </p>
                  </div>
                </div>

                {/* Its own Pay button, so a student with several courses never has
                    to work out which figure belongs to which before paying. */}
                {course.payable > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="mt-3 w-full gap-1.5"
                    onClick={() => openPayDialog(course.feeId)}
                  >
                    <CreditCard className="size-4" />
                    Pay ₹{course.payable.toLocaleString("en-IN")}
                  </Button>
                )}
              </div>
            ))}

            {feeDetails.courses.length === 0 && (
              <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                You are not enrolled in a course yet.
              </p>
            )}
          </div>

          {feeDetails.courses.length > 1 && (
            <div className="mt-4 space-y-2 border-t border-border pt-4">
              <div className="flex items-baseline justify-between text-sm lg:text-base">
                <span className="text-muted-foreground">Paid across all courses</span>
                <span className="font-semibold text-emerald-600">
                  ₹{feeDetails.paid.toLocaleString("en-IN")}
                </span>
              </div>
              <div className="flex items-baseline justify-between text-sm lg:text-base">
                <span className="text-muted-foreground">Still due across all courses</span>
                <span className="font-semibold text-amber-600">
                  ₹{feeDetails.pending.toLocaleString("en-IN")}
                </span>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Installments */}
      <Card>
        <CardContent className="p-5 sm:p-6 lg:p-8">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 lg:mb-6">
            <h2 className="text-base font-semibold lg:text-xl">Installment Schedule</h2>
            <PrintButton
              getReport={buildStatement}
              title="Print your full fee statement"
            />
          </div>
          <div className="space-y-3">
            {feeDetails.installments.map((inst) => {
              const displayStatus = installmentDisplayStatus(inst.status, inst.remainingBalance, inst.dueDate)
              const overdue = displayStatus === "Overdue"
              return (
              <div
                key={inst.id}
                className={`flex items-center justify-between rounded-xl border p-3 sm:p-4 lg:p-5 ${
                  inst.awaitingVerification ? "border-amber-500/40 bg-amber-500/5" : "border-border"
                }`}
              >
                <div className="flex min-w-0 flex-1 items-center gap-3 sm:gap-4">
                  {displayStatus === "Paid" ? (
                    <CheckCircle2 className="size-5 shrink-0 text-emerald-600 lg:size-6" />
                  ) : overdue ? (
                    <AlertTriangle className="size-5 shrink-0 text-red-600 lg:size-6" />
                  ) : inst.awaitingVerification ? (
                    <ShieldQuestion className="size-5 shrink-0 text-amber-600 lg:size-6" />
                  ) : (
                    <Clock className="size-5 shrink-0 text-amber-600 lg:size-6" />
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium lg:text-base">
                      {inst.courseName} · {inst.label}
                    </p>
                    <p className="truncate text-xs text-muted-foreground lg:text-sm">
                      Due: {inst.dueDate}{inst.paidDate ? ` · Last payment: ${inst.paidDate}` : ""}
                    </p>
                    {(inst.paidAmount > 0 || inst.pendingClaimAmount > 0) && (
                      <p className="mt-0.5 text-[11px] text-muted-foreground lg:text-xs">
                        {inst.paidAmount > 0 && `₹${inst.paidAmount.toLocaleString("en-IN")} paid`}
                        {inst.paidAmount > 0 && inst.pendingClaimAmount > 0 && " · "}
                        {inst.pendingClaimAmount > 0 &&
                          `₹${inst.pendingClaimAmount.toLocaleString("en-IN")} awaiting verification`}
                      </p>
                    )}
                    {inst.awaitingVerification && (
                      <p className="mt-0.5 text-[11px] font-medium text-amber-700 dark:text-amber-400 lg:text-xs">
                        Payment received — awaiting verification
                      </p>
                    )}
                    {!inst.awaitingVerification && overdue && (
                      <p className="mt-0.5 text-[11px] font-medium text-red-600 lg:text-xs">Overdue</p>
                    )}
                  </div>
                </div>
                <div className="ml-4 flex shrink-0 items-center gap-2 text-right">
                  <p className="text-sm font-bold lg:text-base">₹{inst.remainingBalance.toLocaleString("en-IN")}</p>
                  {inst.remainingBalance < inst.amount && (
                    <p className="text-[10px] text-muted-foreground">of ₹{inst.amount.toLocaleString("en-IN")}</p>
                  )}
                  <p className="text-[10px] text-muted-foreground">still due</p>
                  {inst.awaitingVerification ? (
                    <Badge
                      variant="secondary"
                      className="bg-amber-500/15 text-[10px] text-amber-600 lg:text-xs"
                    >
                      Awaiting verification
                    </Badge>
                  ) : overdue ? (
                    <Badge variant="destructive" className="text-[10px] lg:text-xs">Overdue</Badge>
                  ) : (
                    <Badge
                      variant="secondary"
                      className={`text-[10px] lg:text-xs ${
                        displayStatus === "Paid"
                            ? "bg-emerald-500/15 text-emerald-600"
                            : "bg-amber-500/15 text-amber-600"
                      }`}
                    >
                      {displayStatus}
                    </Badge>
                  )}
                  <PaymentReceiptButton
                    receipt={{
                      kind: "installment",
                      documentNumber: inst.id,
                      statementSerial: inst.statementSerial,
                      date: inst.dueDate,
                      status: inst.status,
                      studentName: studentName || "Student",
                      studentId: studentId || "—",
                      studentPhone,
                      course: inst.courseName,
                      installment: inst.label,
                      dueDate: inst.dueDate,
                      feeAmount: inst.amount,
                      paidToDate: inst.paidAmount,
                      paidToDateDate: inst.paidDate,
                      awaitingVerification: inst.pendingClaimAmount,
                      balanceDue: inst.remainingBalance,
                    }}
                  />
                </div>
              </div>
              )
            })}
            {feeDetails.installments.length === 0 && (
              <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
                No installment schedule yet. Contact the institute to set one up.
              </p>
            )}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="p-5 sm:p-6 lg:p-8">
          <div className="mb-4">
            <h2 className="text-base font-semibold lg:text-xl">Transaction History</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Payments and claims recorded on your account, newest first.
            </p>
          </div>
          {transactionsError ? (
            <p role="alert" className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
              {transactionsError}
            </p>
          ) : transactionsLoading ? (
            <LoadingIndicator label="Loading transactions..." className="justify-center py-6" />
          ) : transactions.length === 0 ? (
            <p className="rounded-xl border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              No transactions have been recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-border">
              {transactions.map((transaction) => (
                <div key={transaction.id} className="flex flex-wrap items-center justify-between gap-3 py-4 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium">
                      {transaction.description || transaction.course_slug || "Fee payment"}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      {new Intl.DateTimeFormat("en-IN", {
                        dateStyle: "medium",
                        timeStyle: "short",
                        timeZone: "Asia/Kolkata",
                      }).format(new Date(transaction.created_at || `${transaction.payment_date}T00:00:00`))}
                      {" · "}{transaction.method}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <span className="text-sm font-semibold">₹{Number(transaction.amount).toLocaleString("en-IN")}</span>
                    <Badge variant={transaction.status === "Paid" ? "default" : "secondary"}>
                      {transaction.status}
                    </Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
