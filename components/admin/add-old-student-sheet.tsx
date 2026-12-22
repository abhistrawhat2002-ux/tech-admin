"use client"

import { useEffect, useState } from "react"
import { Loader2, UserPlus } from "lucide-react"
import { FormSheet, FormField, SHEET_INPUT_CLASS } from "@/components/admin/form-sheet"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { supabase } from "@/lib/supabase"
import { useToast } from "@/components/ui/sonner"

interface AddOldStudentSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onSuccess: () => void
}

interface CourseOption {
  slug: string
  name: string
  short_name: string | null
}

const NO_COURSE_VALUE = "__no_course__"

export function AddOldStudentSheet({
  open,
  onOpenChange,
  onSuccess,
}: AddOldStudentSheetProps) {
  const { toast } = useToast()
  const [studentId, setStudentId] = useState("")
  const [fullName, setFullName] = useState("")
  const [phone, setPhone] = useState("")
  const [password, setPassword] = useState("")
  const [fatherName, setFatherName] = useState("")
  const [fatherPhone, setFatherPhone] = useState("")
  const [courseSlug, setCourseSlug] = useState("")
  const [enrollmentDate, setEnrollmentDate] = useState("")
  const [startDate, setStartDate] = useState("")
  const [endDate, setEndDate] = useState("")
  const [certificateIssuedDate, setCertificateIssuedDate] = useState("")
  const [status, setStatus] = useState<"Active" | "Inactive">("Active")
  const [courses, setCourses] = useState<CourseOption[]>([])
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    async function fetchOptions() {
      setCatalogLoading(true)
      try {
        const courseRes = await supabase
          .from("courses")
          .select("slug, name, short_name")
          .order("name")
        if (courseRes.error) throw courseRes.error
        setCourses(courseRes.data ?? [])
      } catch (error) {
        console.error("[admin old student] course load failed:", error)
        toast("Unable to load courses. Please close and try again.", { variant: "destructive" })
      } finally {
        setCatalogLoading(false)
      }
    }
    void fetchOptions()
  }, [open, toast])

  function clearForm() {
    setStudentId("")
    setFullName("")
    setPhone("")
    setPassword("")
    setFatherName("")
    setFatherPhone("")
    setCourseSlug("")
    setEnrollmentDate("")
    setStartDate("")
    setEndDate("")
    setCertificateIssuedDate("")
    setStatus("Active")
    setErrorMessage(null)
  }

  async function handleSubmit() {
    if (saving) return

    const studentName = fullName.trim()
    const customStudentId = studentId.trim()
    const studentPhone = phone.trim().replace(/\D/g, "")
    const guardianName = fatherName.trim()
    const guardianPhone = fatherPhone.trim().replace(/\D/g, "")
    const loginPassword = password.trim()
    const regDate = enrollmentDate.trim()
    const courseStartDate = startDate.trim()
    const courseEndDate = endDate.trim()
    const issuedDate = certificateIssuedDate.trim()

    if (!studentName) {
      setErrorMessage("Enter the student's full name.")
      return
    }
    if (customStudentId && !/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(customStudentId)) {
      setErrorMessage("Use 1–64 letters, numbers, dots, underscores, or hyphens for the student ID.")
      return
    }
    if (!guardianName) {
      setErrorMessage("Enter the father / guardian name.")
      return
    }
    if (!/^\d{10}$/.test(studentPhone)) {
      setErrorMessage("Enter a valid 10-digit student phone number.")
      return
    }
    if (loginPassword && loginPassword.length < 6) {
      setErrorMessage("The login password must be at least 6 characters.")
      return
    }
    if (guardianPhone && !/^\d{10}$/.test(guardianPhone)) {
      setErrorMessage("Enter a valid 10-digit father / guardian phone number.")
      return
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(regDate)) {
      setErrorMessage("Enter a valid enrollment date.")
      return
    }
    if (courseStartDate && !/^\d{4}-\d{2}-\d{2}$/.test(courseStartDate)) {
      setErrorMessage("Enter a valid start date.")
      return
    }
    if (courseEndDate && !/^\d{4}-\d{2}-\d{2}$/.test(courseEndDate)) {
      setErrorMessage("Enter a valid end date.")
      return
    }
    if (courseStartDate && courseEndDate && courseStartDate > courseEndDate) {
      setErrorMessage("The end date cannot be earlier than the start date.")
      return
    }
    if (issuedDate && !/^\d{4}-\d{2}-\d{2}$/.test(issuedDate)) {
      setErrorMessage("Enter a valid certificate issued date.")
      return
    }

    setSaving(true)
    setErrorMessage(null)

    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      const token = sessionData.session?.access_token
      if (!token) {
        setErrorMessage("Your admin session has expired. Please sign in again.")
        return
      }

      const response = await fetch("/api/admin/students/old-students", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({
          id: customStudentId || undefined,
          fullName: studentName,
          phone: studentPhone,
          password: loginPassword || undefined,
          fatherName: guardianName,
          fatherPhone: guardianPhone || undefined,
          courseSlug: courseSlug || undefined,
          enrollmentDate: regDate,
          startDate: courseStartDate || undefined,
          endDate: courseEndDate || undefined,
          certificateIssuedDate: issuedDate || undefined,
          status,
        }),
      })
      const result = await response.json() as { error?: string; student?: { id: string; name: string; phone: string } }
      if (!response.ok) {
        setErrorMessage(result.error ?? "Failed to add old student.")
        return
      }

      toast(`Old student record added${result.student ? ` (${result.student.id})` : ""}.`, {
        variant: "success",
      })
      clearForm()
      onOpenChange(false)
      onSuccess()
    } catch (error) {
      console.error("[admin old student] add failed:", error)
      setErrorMessage(
        error instanceof Error ? `Failed to add old student: ${error.message}` : "Failed to add old student. Please try again."
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <FormSheet
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && saving) return
          onOpenChange(nextOpen)
        }}
        title="Add Old Student"
        icon={UserPlus}
        submitLabel={saving ? "Adding..." : "Add Old Student"}
        submitDisabled={saving || catalogLoading}
        cancelDisabled={saving}
        onSubmit={handleSubmit}
        contentClassName="w-full data-[side=right]:sm:max-w-xl"
      >
        <FormField label="Student ID (optional)" htmlFor="studentId">
          <Input
            id="studentId"
            placeholder="Leave blank to generate automatically"
            className={SHEET_INPUT_CLASS}
            value={studentId}
            maxLength={64}
            onChange={(e) => setStudentId(e.target.value)}
          />
        </FormField>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="Full Name *" htmlFor="fullName">
            <Input
              id="fullName"
              placeholder="Enter full name"
              className={SHEET_INPUT_CLASS}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
          </FormField>
          <FormField label="Phone *" htmlFor="phone">
            <Input
              id="phone"
              type="tel"
              inputMode="numeric"
              maxLength={10}
              placeholder="10-digit phone number"
              className={SHEET_INPUT_CLASS}
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
            />
          </FormField>
        </div>

        <FormField label="Login Password (optional)" htmlFor="password">
          <Input
            id="password"
            type="password"
            autoComplete="new-password"
            placeholder="Defaults to the 10-digit phone number"
            className={SHEET_INPUT_CLASS}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="Start Date" htmlFor="startDate">
            <Input
              id="startDate"
              type="date"
              className={SHEET_INPUT_CLASS}
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </FormField>
          <FormField label="End Date" htmlFor="endDate">
            <Input
              id="endDate"
              type="date"
              className={SHEET_INPUT_CLASS}
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </FormField>
        </div>

        <FormField label="Certificate Issued Date" htmlFor="certificateIssuedDate">
          <Input
            id="certificateIssuedDate"
            type="date"
            className={SHEET_INPUT_CLASS}
            value={certificateIssuedDate}
            onChange={(e) => setCertificateIssuedDate(e.target.value)}
          />
        </FormField>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="Father / Guardian Name *" htmlFor="fatherName">
            <Input
              id="fatherName"
              placeholder="Enter guardian name"
              className={SHEET_INPUT_CLASS}
              value={fatherName}
              onChange={(e) => setFatherName(e.target.value)}
            />
          </FormField>
          <FormField label="Father / Guardian Phone" htmlFor="fatherPhone">
            <Input
              id="fatherPhone"
              type="tel"
              inputMode="numeric"
              maxLength={10}
              placeholder="10-digit phone number (optional)"
              className={SHEET_INPUT_CLASS}
              value={fatherPhone}
              onChange={(e) => setFatherPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="Course (optional)" htmlFor="courseSlug">
            <Select
              value={courseSlug || NO_COURSE_VALUE}
              onValueChange={(value) =>
                setCourseSlug(value && value !== NO_COURSE_VALUE ? value : "")
              }
              disabled={catalogLoading || courses.length === 0}
            >
              <SelectTrigger id="courseSlug" aria-label="Course">
                <SelectValue placeholder="No course" />
                {catalogLoading && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden="true" />}
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_COURSE_VALUE}>No course</SelectItem>
                {courses.map((course) => (
                  <SelectItem key={course.slug} value={course.slug}>
                    {course.short_name || course.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </FormField>
          <FormField label="Enrollment Date *" htmlFor="enrollmentDate">
            <Input
              id="enrollmentDate"
              type="date"
              className={SHEET_INPUT_CLASS}
              value={enrollmentDate}
              onChange={(e) => setEnrollmentDate(e.target.value)}
              required
            />
          </FormField>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <FormField label="Status" htmlFor="status">
            <Select
              value={status}
              onValueChange={(value) => setStatus(value as "Active" | "Inactive")}
            >
              <SelectTrigger id="status" aria-label="Student status">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="Active">Active</SelectItem>
                <SelectItem value="Inactive">Inactive</SelectItem>
              </SelectContent>
            </Select>
          </FormField>
        </div>

        <div className="flex gap-2 pt-2">
          <Button type="button" variant="outline" className="flex-1" onClick={clearForm} disabled={saving}>
            Clear form
          </Button>
        </div>
      </FormSheet>

      <Dialog open={errorMessage !== null} onOpenChange={(nextOpen) => { if (!nextOpen) setErrorMessage(null) }}>
        <DialogContent role="alertdialog" className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Unable to add old student</DialogTitle>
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
