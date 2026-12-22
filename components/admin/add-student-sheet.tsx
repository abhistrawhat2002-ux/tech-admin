"use client"

import { useEffect, useState } from "react"
import { BookOpen, Check, ChevronDown, Search, UserPlus } from "lucide-react"
import { FormSheet, FormField, SHEET_INPUT_CLASS, SHEET_NATIVE_SELECT_CLASS } from "@/components/admin/form-sheet"
import { PasswordVisibilityToggle } from "@/components/auth/password-visibility-toggle"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { LoadingIndicator } from "@/components/ui/loading-indicator"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { supabase } from "@/lib/supabase"
import { useToast } from "@/components/ui/sonner"
import { parsePaymentAmount } from "@/lib/amount-split"

interface AddStudentSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSuccess: () => void
}

export function AddStudentSheet({ open, onOpenChange, onSuccess }: AddStudentSheetProps) {
  const { toast } = useToast()
  const [fullName, setFullName] = useState("")
  const [email, setEmail] = useState("")
  const [enrollmentDate, setEnrollmentDate] = useState("")
  const [phone, setPhone] = useState("")
  const [fatherName, setFatherName] = useState("")
  const [fatherPhone, setFatherPhone] = useState("")
  const [course, setCourse] = useState("")
  const [courseDialogOpen, setCourseDialogOpen] = useState(false)
  const [courseSearch, setCourseSearch] = useState("")
  const [baseCourseFee, setBaseCourseFee] = useState(0)
  const [discountType, setDiscountType] = useState<"fixed" | "percentage">("fixed")
  const [discountValue, setDiscountValue] = useState("")
  const [amountPaidNow, setAmountPaidNow] = useState("")
  const [paymentMethod, setPaymentMethod] = useState("cash")
  const [paymentReference, setPaymentReference] = useState("")
  const [password, setPassword] = useState("")
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [courses, setCourses] = useState<{ slug: string; name: string; duration: string; fee_numeric: number }[]>([])
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [catalogError, setCatalogError] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return

    async function fetchOptions() {
      setCatalogLoading(true)
      setCatalogError(false)
      try {
        const { data, error } = await supabase.from("courses").select("slug, name, duration, fee_numeric").eq("status", "active").order("name")
        if (error) {
          console.error("[admin student registration] course list failed:", error.message)
          setCatalogError(true)
          setErrorMessage("Unable to load active courses. Please close registration and try again.")
          return
        }
        setCourses(data ?? [])
      } catch (error) {
        console.error("[admin student registration] course list failed:", error)
        setCatalogError(true)
        setErrorMessage("Unable to load active courses. Please close registration and try again.")
      } finally {
        setCatalogLoading(false)
      }
    }

    fetchOptions()
  }, [open, toast])

  function clearForm() {
    setFullName("")
    setEmail("")
    setEnrollmentDate("")
    setPhone("")
    setFatherName("")
    setFatherPhone("")
    setCourse("")
    setBaseCourseFee(0)
    setDiscountType("fixed")
    setDiscountValue("")
    setAmountPaidNow("")
    setPaymentMethod("cash")
    setPaymentReference("")
    setPassword("")
    setPasswordVisible(false)
    setCourseSearch("")
  }

  async function handleSubmit() {
    if (saving) return

    const studentName = fullName.trim()
    const studentEmail = email.trim()
    const registrationDate = enrollmentDate.trim()
    const studentPhone = phone.trim()
    const guardianName = fatherName.trim()
    const guardianPhone = fatherPhone.trim()
    const loginPassword = password.trim()

    if (!studentName || !studentPhone || !guardianName || !course) {
      setErrorMessage("Enter the student's name and phone, guardian's name, and course.")
      return
    }
    if (!registrationDate) {
      setErrorMessage("Enter the student's registration date.")
      return
    }
    if (studentEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(studentEmail)) {
      setErrorMessage("Enter a valid email address.")
      return
    }
    if (!/^\d{10}$/.test(studentPhone)) {
      setErrorMessage("Enter a valid 10-digit student phone number.")
      return
    }
    if (guardianPhone && !/^\d{10}$/.test(guardianPhone)) {
      setErrorMessage("Enter a valid 10-digit guardian phone number.")
      return
    }
    if (loginPassword && loginPassword.length < 6) {
      setErrorMessage("The login password must be at least 6 characters.")
      return
    }
    if (!Number.isFinite(baseCourseFee) || baseCourseFee <= 0) {
      setErrorMessage("The selected course must have a valid listed fee.")
      return
    }
    const discount = discountValue.trim() === "" ? 0 : Number(discountValue)
    if (!Number.isFinite(discount) || discount < 0) {
      setErrorMessage("Enter a valid discount.")
      return
    }
    if (discountType === "percentage" && discount > 100) {
      setErrorMessage("The discount percentage cannot be more than 100%.")
      return
    }
    const discountAmount = discountType === "fixed"
      ? Math.round((discount + Number.EPSILON) * 100) / 100
      : Math.round((baseCourseFee * discount + Number.EPSILON) * 100) / 100
    const fee = Math.round((baseCourseFee - discountAmount + Number.EPSILON) * 100) / 100
    if (discountAmount >= baseCourseFee) {
      setErrorMessage("The discount must be less than the course fee.")
      return
    }

    // Registration creates one schedule line for the full fee. Any opening
    // payment is recorded against that line as Installment 1.
    const parsedPayment = parsePaymentAmount(amountPaidNow.trim() || null)
    const amountPaid = parsedPayment.amount ?? 0
    if (parsedPayment.error) {
      setErrorMessage(parsedPayment.error)
      return
    }
    if (amountPaid > fee) {
      setErrorMessage(`The payment cannot be more than the ₹${fee.toLocaleString("en-IN")} fee.`)
      return
    }

    setSaving(true)

    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      const token = sessionData.session?.access_token
      if (!token) {
        setErrorMessage("Your admin session has expired. Please sign in again.")
        return
      }

      const response = await fetch("/api/admin/students/register", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          fullName: studentName,
          email: studentEmail,
          phone: studentPhone,
          enrollmentDate: registrationDate,
          fatherName: guardianName,
          fatherPhone: guardianPhone,
          courseSlug: course,
          discountType,
          discountValue: discount,
          paymentAmount: amountPaid > 0 ? amountPaid : null,
          paymentMethod,
          paymentReference,
          password: loginPassword,
        }),
      })
      const result = await response.json() as { error?: string; studentId?: string }
      if (!response.ok) {
        setErrorMessage(result.error ?? "Failed to add student.")
        return
      }

      toast(
        `Student account created${result.studentId ? ` (${result.studentId})` : ""}${amountPaid > 0 ? ". Opening payment is awaiting verification." : "."}`,
        { variant: "success" }
      )
      clearForm()
      onOpenChange(false)
      onSuccess()
    } catch (error) {
      console.error("[admin student registration] request failed:", error)
      setErrorMessage(
        error instanceof Error
          ? `Failed to add student: ${error.message}`
          : "Failed to add student. Please try again."
      )
    } finally {
      setSaving(false)
    }
  }

  const normalizedCourseSearch = courseSearch.trim().toLocaleLowerCase()
  const filteredCourses = courses.filter((item) =>
    item.name.toLocaleLowerCase().includes(normalizedCourseSearch) ||
    item.slug.toLocaleLowerCase().includes(normalizedCourseSearch)
  )

  const selectedCourse = courses.find((item) => item.slug === course)
  const totalCourseFee = selectedCourse
    ? Math.max(0, Math.round((
      baseCourseFee -
      (discountType === "fixed"
        ? Math.round((Number(discountValue || 0) + Number.EPSILON) * 100) / 100
        : baseCourseFee * Number(discountValue || 0) / 100) +
      Number.EPSILON
    ) * 100) / 100)
    : 0
  const displayedDiscount = Math.max(0, baseCourseFee - totalCourseFee)
  const paidValue = Number(amountPaidNow.trim()) || 0
  const remainingBalance = Math.max(totalCourseFee - paidValue, 0)
  const paidOverFee = paidValue > totalCourseFee + 0.005 && totalCourseFee > 0

  return (
    <>
      <FormSheet
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && saving) return
          onOpenChange(nextOpen)
        }}
        title="Register Student"
        icon={UserPlus}
        submitLabel={saving ? "Registering..." : "Register Student"}
        submitDisabled={saving || catalogLoading || courses.length === 0}
        cancelDisabled={saving}
        onSubmit={handleSubmit}
        contentClassName="w-full data-[side=right]:sm:max-w-xl"
      >
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label="Full Name" htmlFor="fullName">
          <Input id="fullName" placeholder="Enter full name" className={SHEET_INPUT_CLASS} value={fullName} onChange={(e) => setFullName(e.target.value)} />
        </FormField>
        <FormField label="Email (optional)" htmlFor="email">
          <Input id="email" type="email" placeholder="Enter email" className={SHEET_INPUT_CLASS} value={email} onChange={(e) => setEmail(e.target.value)} />
        </FormField>
      </div>
      <FormField label="Registration date" htmlFor="registrationDate">
        <Input
          id="registrationDate"
          type="date"
          className={SHEET_INPUT_CLASS}
          value={enrollmentDate}
          onChange={(event) => setEnrollmentDate(event.target.value)}
          required
        />
      </FormField>
      {catalogError && (
        <p role="alert" className="text-sm text-destructive">
          Unable to load active courses. Close and reopen registration to try again.
        </p>
      )}
      {!catalogLoading && !catalogError && courses.length === 0 && (
        <p role="status" className="text-sm text-muted-foreground">
          There are no active courses to register this student for.
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label="Phone (student login)" htmlFor="phone">
          <Input id="phone" type="tel" inputMode="numeric" maxLength={10} placeholder="10-digit phone number" className={SHEET_INPUT_CLASS} value={phone} onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} />
        </FormField>
        <FormField label="Login Password" htmlFor="password">
          {/* The administrator hands this password to the student, so they have to
              be able to read back what they typed before saving it. */}
          <div className="relative">
            <Input
              id="password"
              type={passwordVisible ? "text" : "password"}
              autoComplete="new-password"
              placeholder="Leave blank to use the phone number"
              className={`${SHEET_INPUT_CLASS} pr-11`}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <PasswordVisibilityToggle
              visible={passwordVisible}
              label="password"
              onToggle={() => setPasswordVisible((visible) => !visible)}
            />
          </div>
        </FormField>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label="Father / Guardian Name" htmlFor="fatherName">
          <Input id="fatherName" placeholder="Enter name" className={SHEET_INPUT_CLASS} value={fatherName} onChange={(e) => setFatherName(e.target.value)} />
        </FormField>
        <FormField label="Father / Guardian Phone (optional)" htmlFor="fatherPhone">
          <Input id="fatherPhone" type="tel" inputMode="numeric" maxLength={10} placeholder="10-digit phone number (optional)" className={SHEET_INPUT_CLASS} value={fatherPhone} onChange={(e) => setFatherPhone(e.target.value.replace(/\D/g, "").slice(0, 10))} />
        </FormField>
      </div>

      <FormField label="Course">
        <Button
          type="button"
          variant="outline"
          aria-haspopup="dialog"
          onClick={() => setCourseDialogOpen(true)}
          disabled={catalogLoading || catalogError || courses.length === 0}
          className="h-12 w-full justify-between px-3 font-normal"
        >
          <span className="flex min-w-0 items-center gap-2 truncate text-left">
            <BookOpen className="size-4 shrink-0 text-muted-foreground" />
            <span className="truncate">{courses.find((item) => item.slug === course)?.name ?? "Choose a course"}</span>
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground" />
        </Button>
      </FormField>

      <Dialog open={courseDialogOpen} onOpenChange={setCourseDialogOpen}>
        <DialogContent className="max-h-[85dvh] gap-4 overflow-hidden sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Select a course</DialogTitle>
            <DialogDescription>Available active courses</DialogDescription>
          </DialogHeader>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              autoFocus
              value={courseSearch}
              onChange={(event) => setCourseSearch(event.target.value)}
              placeholder="Search courses..."
              aria-label="Search courses"
              className="pl-10"
            />
          </div>
          <div className="min-h-0 max-h-[55dvh] space-y-1 overflow-y-auto pr-1">
            {catalogLoading ? (
              <LoadingIndicator label="Loading courses..." className="justify-center px-3 py-8" />
            ) : filteredCourses.length === 0 ? (
              <p className="px-3 py-8 text-center text-sm text-muted-foreground">No courses match that search.</p>
            ) : (
              filteredCourses.map((item) => (
                <button
                  key={item.slug}
                  type="button"
                  aria-pressed={course === item.slug}
                  onClick={() => {
                    setCourse(item.slug)
                    setBaseCourseFee(Number(item.fee_numeric ?? 0))
                    setDiscountValue("")
                    setAmountPaidNow("")
                    setPaymentMethod("cash")
                    setPaymentReference("")
                    setCourseSearch("")
                    setCourseDialogOpen(false)
                  }}
                  className="flex min-h-16 w-full items-center justify-between gap-3 rounded-lg border border-transparent px-3 py-2.5 text-left transition-colors hover:bg-muted aria-pressed:border-primary/30 aria-pressed:bg-primary/5"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{item.name}</span>
                    <span className="mt-1 block truncate text-xs text-muted-foreground">{item.slug} · {item.duration}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2 text-sm font-semibold">
                    ₹{Number(item.fee_numeric ?? 0).toLocaleString("en-IN")}
                    {course === item.slug && <Check className="size-4 text-primary" />}
                  </span>
                </button>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label="Discount type" htmlFor="discountType">
          <Select
            value={discountType}
            onValueChange={(value) => {
              if (value === "fixed" || value === "percentage") setDiscountType(value)
            }}
          >
            <SelectTrigger id="discountType" aria-label="Discount type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="fixed">Fixed amount (₹)</SelectItem>
              <SelectItem value="percentage">Percentage (%)</SelectItem>
            </SelectContent>
          </Select>
        </FormField>
        <FormField label="Discount" htmlFor="discountValue">
          <Input
            id="discountValue"
            type="number"
            inputMode="decimal"
            min="0"
            step="0.01"
            max={discountType === "percentage" ? "100" : undefined}
            placeholder="0"
            className={SHEET_INPUT_CLASS}
            value={discountValue}
            onChange={(event) => setDiscountValue(event.target.value)}
          />
        </FormField>
      </div>

      <div className="rounded-xl border border-primary/20 bg-primary/5 p-4">
        <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
          <span>Course fee: ₹{baseCourseFee.toLocaleString("en-IN")}</span>
          <span>Balance due: ₹{remainingBalance.toLocaleString("en-IN")}</span>
        </div>
        <p className="mt-2 text-sm text-muted-foreground">
          Discount: −₹{displayedDiscount.toLocaleString("en-IN")}
        </p>
        <div className="mt-2 text-3xl font-bold tracking-tight text-primary sm:text-4xl">
          ₹{totalCourseFee.toLocaleString("en-IN")}
        </div>
        <p className="text-xs text-muted-foreground">Final course fee</p>
      </div>

      <p className="text-xs text-muted-foreground">
        The course fee is scheduled as one line: Installment 1. Any amount received now is
        submitted for verification, and the remaining balance stays due.
      </p>

      <FormField label="Amount received now (Installment 1)" htmlFor="amountPaidNow">
        <div className="flex gap-2">
          <Input
            id="amountPaidNow"
            type="number"
            inputMode="numeric"
            min="1"
            step="1"
            max={totalCourseFee || undefined}
            placeholder="0"
            aria-invalid={paidOverFee}
            className={paidOverFee ? `${SHEET_INPUT_CLASS} border-destructive` : SHEET_INPUT_CLASS}
            value={amountPaidNow}
            onChange={(e) => setAmountPaidNow(e.target.value)}
          />
          {totalCourseFee > 0 && (
            <Button
              type="button"
              variant="outline"
              className="shrink-0"
              onClick={() => setAmountPaidNow(String(totalCourseFee))}
              disabled={totalCourseFee === paidValue}
            >
              Full fee
            </Button>
          )}
        </div>
      </FormField>

      <p className="-mt-2 text-xs text-muted-foreground">
        Any figure up to the fee, or leave it blank if nothing is being handed over yet.
        {remainingBalance > 0 && ` ₹${remainingBalance.toLocaleString("en-IN")} will still be owing.`}
      </p>

      {paidOverFee && (
        <p className="text-xs font-medium text-destructive">
          That is more than the ₹{totalCourseFee.toLocaleString("en-IN")} fee.
        </p>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <FormField label="Payment Method">
          <select
            value={paymentMethod}
            onChange={(e) => setPaymentMethod(e.target.value)}
            className={SHEET_NATIVE_SELECT_CLASS}
          >
            <option value="cash">Cash</option>
            <option value="upi">UPI</option>
            <option value="bank">Bank</option>
          </select>
        </FormField>

        <FormField label="Reference / Note" htmlFor="paymentReference">
          <Input
            id="paymentReference"
            placeholder="Optional receipt or note"
            className={SHEET_INPUT_CLASS}
            value={paymentReference}
            onChange={(e) => setPaymentReference(e.target.value)}
          />
        </FormField>
      </div>

      <div className="flex gap-2 pt-2">
        <Button type="button" variant="outline" className="flex-1" onClick={clearForm} disabled={saving}>
          Clear form
        </Button>
      </div>
      </FormSheet>

      <Dialog
        open={errorMessage !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) setErrorMessage(null)
        }}
      >
        <DialogContent role="alertdialog" className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Unable to register student</DialogTitle>
            <DialogDescription>{errorMessage}</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button type="button" onClick={() => setErrorMessage(null)}>
              OK
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
