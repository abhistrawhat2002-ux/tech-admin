"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { useRouter, usePathname } from "next/navigation"
import {
  ArrowLeft,
  Mail,
  Phone,
  MapPin,
  Calendar,
  BookOpen,
  UserCircle,
  Loader2,
  Trash2,
  Pencil,
  MoreVertical,
  CheckCircle2,
} from "lucide-react"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { supabase } from "@/lib/supabase"
import { useToast } from "@/components/ui/sonner"

const NO_COURSE_VALUE = "__no_course__"

interface OldStudentDetail {
  id: string
  name: string
  phone: string
  fatherName: string
  fatherPhone: string
  course: string
  courseSlug: string | null
  enrollmentDate: string | null
  startDate: string | null
  endDate: string | null
  certificateIssuedDate: string | null
  status: "Active" | "Inactive" | "Pending"
  createdAt: string
  updatedAt: string
}

function formatDate(value: string | null) {
  if (!value) return "—"
  const d = new Date(`${value}T00:00:00`)
  const day = String(d.getDate()).padStart(2, "0")
  const month = String(d.getMonth() + 1).padStart(2, "0")
  const year = d.getFullYear()
  return `${day}/${month}/${year}`
}

const statusVariant: Record<
  "Active" | "Inactive" | "Pending",
  "default" | "secondary" | "destructive" | "outline"
> = {
  Active: "default",
  Pending: "secondary",
  Inactive: "destructive",
}

export default function OldStudentDetailPage() {
  const router = useRouter()
  const pathname = usePathname()
  const { toast } = useToast()
  const [student, setStudent] = useState<OldStudentDetail | null>(null)
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [editOpen, setEditOpen] = useState(false)
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null)

  // Extract id from pathname: /admin/student/old-students/{id}
  const id = pathname.split("/").pop() ?? ""

  useEffect(() => {
    if (!id) return
    async function fetchStudent() {
      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) throw sessionError
        const token = sessionData.session?.access_token
        if (!token) {
          setNotFound(true)
          setLoading(false)
          return
        }

        const response = await fetch(`/api/admin/students/old-students/${id}`, {
          headers: { Authorization: `Bearer ${token}` },
        })
        if (response.status === 404) {
          setNotFound(true)
          setLoading(false)
          return
        }
        if (!response.ok) {
          const result = await response.json().catch(() => ({}))
          throw new Error(result.error ?? "Could not load old student details.")
        }
        const result = await response.json()
        setStudent(result)
      } catch (error) {
        console.error("[old student detail] fetch failed:", error)
        toast(error instanceof Error ? error.message : "Could not load old student details.", {
          variant: "destructive",
        })
        setNotFound(true)
      } finally {
        setLoading(false)
      }
    }
    fetchStudent()
  }, [id, toast])

  async function handleDelete() {
    if (deleting) return
    setDeleting(true)
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      const token = sessionData.session?.access_token
      if (!token) {
        toast("Your admin session has expired. Please sign in again.", { variant: "destructive" })
        return
      }

      const response = await fetch(`/api/admin/students/old-students/${id}`, {
        method: "DELETE",
        headers: { Authorization: `Bearer ${token}` },
      })

      if (!response.ok) {
        const result = await response.json().catch(() => ({}))
        toast(result.error ?? "Could not delete old student.", { variant: "destructive" })
        return
      }

      toast("Old student deleted successfully.", { variant: "success" })
      router.replace("/admin/student/old-students")
    } catch (error) {
      console.error("[old student detail] delete failed:", error)
      toast(error instanceof Error ? error.message : "Could not delete old student.", {
        variant: "destructive",
      })
    } finally {
      setDeleting(false)
    }
  }

  async function handleUpdate(updated: {
    id: string
    fullName: string
    phone: string
    fatherName: string
    fatherPhone: string
    courseSlug: string | null
    enrollmentDate: string
    startDate: string
    endDate: string
    certificateIssuedDate: string
    status: "Active" | "Inactive"
    password: string
  }) {
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      const token = sessionData.session?.access_token
      if (!token) {
        toast("Your admin session has expired. Please sign in again.", { variant: "destructive" })
        return
      }

      const response = await fetch(`/api/admin/students/old-students/${id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          id: updated.id,
          fullName: updated.fullName,
          phone: updated.phone,
          fatherName: updated.fatherName,
          fatherPhone: updated.fatherPhone,
          courseSlug: updated.courseSlug,
          enrollmentDate: updated.enrollmentDate,
          startDate: updated.startDate,
          endDate: updated.endDate,
          certificateIssuedDate: updated.certificateIssuedDate,
          status: updated.status,
          password: updated.password || undefined,
        }),
      })

      if (!response.ok) {
        const result = await response.json().catch(() => ({}))
        toast(result.error ?? "Could not update old student.", { variant: "destructive" })
        return
      }

      const result = await response.json() as { student?: { id: string } }
      if (!result.student?.id) throw new Error("The updated student ID was not returned.")

      toast("Old student updated successfully.", { variant: "success" })
      setEditOpen(false)
      setMenuOpen(false)
      if (result.student.id !== id) {
        router.replace(`/admin/student/old-students/${encodeURIComponent(result.student.id)}`)
        return
      }

      // Refetch current page
      await fetch(`/api/admin/students/old-students/${encodeURIComponent(result.student.id)}`, {
        headers: { Authorization: `Bearer ${token}` },
      }).then(async (res) => {
        if (res.ok) {
          const data = await res.json()
          setStudent(data)
        }
      })
    } catch (error) {
      console.error("[old student detail] update failed:", error)
      toast(error instanceof Error ? error.message : "Could not update old student.", {
        variant: "destructive",
      })
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-[400px]">
        <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
      </div>
    )
  }

  if (notFound || !student) {
    return (
      <div className="space-y-4">
        <Link href="/admin/student/old-students" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" />
          Back to Old Students
        </Link>
        <Card>
          <CardContent className="py-12 text-center">
            <p className="text-lg font-semibold">Old student not found</p>
            <p className="text-sm text-muted-foreground mt-1">No old student found with ID: {id}</p>
          </CardContent>
        </Card>
      </div>
    )
  }

  return (
    <>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="space-y-1">
            <Link
              href="/admin/student/old-students"
              className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
            >
              <ArrowLeft className="size-4" />
              Back to Old Students
            </Link>
            <h1 className="text-3xl font-bold tracking-tight">Old Student Details</h1>
            <p className="text-muted-foreground">
              Reference-only record for verifying old student details.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <div
              ref={setAnchorEl}
              onClick={(e) => {
                setMenuOpen(!menuOpen)
                e.stopPropagation()
              }}
              className="relative inline-block"
            >
              <Button variant="outline" size="icon" aria-label="More actions">
                <MoreVertical className="size-5" />
              </Button>
              <div
                className={`absolute right-0 mt-2 w-48 rounded-md border bg-popover p-1 text-popover-foreground shadow-lg ${
                  menuOpen ? "opacity-100" : "opacity-0 invisible transition-opacity duration-200"
                }`}
              >
                <div className="flex items-center gap-2 px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-accent-foreground cursor-pointer rounded-lg" onClick={() => { setMenuOpen(false); setEditOpen(true) }}>
                  <Pencil className="size-4 mr-2" />
                  Edit
                </div>
                <div className="flex items-center gap-2 px-3 py-2 text-sm font-medium text-destructive hover:bg-destructive/10 hover:text-destructive cursor-pointer rounded-lg" onClick={() => { setMenuOpen(false); setDeleteConfirmOpen(true) }}>
                  <Trash2 className="size-4 mr-2" />
                  Delete
                </div>
              </div>
            </div>
            <Button
              onClick={() => setEditOpen(true)}
              className="flex items-center gap-2"
            >
              <Pencil className="mr-2 size-4" />
              Edit Details
            </Button>
            <Button
              onClick={() => setDeleteConfirmOpen(true)}
              variant="destructive"
              disabled={deleting}
            >
              {deleting ? <Loader2 className="mr-2 size-4 animate-spin" /> : <Trash2 className="mr-2 size-4" />}
              {deleting ? "Deleting..." : "Delete"}
            </Button>
          </div>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Student Information</CardTitle>
            <CardDescription>Reference details for {student.name}</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-lg border bg-muted p-4">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1">Student ID</p>
              <p className="font-mono text-sm font-medium">{student.id}</p>
            </div>
            <div className="rounded-lg border bg-muted p-4">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1">Full Name</p>
              <p className="text-sm font-medium">{student.name}</p>
            </div>
            <div className="rounded-lg border bg-muted p-4">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1">Phone</p>
              <div className="flex items-center gap-1.5">
                <Phone className="size-4 text-muted-foreground" />
                <p className="text-sm">{student.phone || "Not provided"}</p>
              </div>
            </div>
            <div className="rounded-lg border bg-muted p-4 sm:col-span-2">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1">Father / Guardian Name</p>
              <p className="text-sm">{student.fatherName || "Not provided"}</p>
            </div>
            <div className="rounded-lg border bg-muted p-4 sm:col-span-2">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1">Father / Guardian Phone</p>
              <div className="flex items-center gap-1.5">
                <Phone className="size-4 text-muted-foreground" />
                <p className="text-sm">{student.fatherPhone || "Not provided"}</p>
              </div>
            </div>
            <div className="rounded-lg border bg-muted p-4">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1">Course</p>
              <p className="text-sm">{student.course || "No course on file"}</p>
            </div>
            <div className="rounded-lg border bg-muted p-4">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1">Enrollment Date</p>
              <p className="text-sm">{formatDate(student.enrollmentDate)}</p>
            </div>
            <div className="rounded-lg border bg-muted p-4">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1">Start Date</p>
              <p className="text-sm">{formatDate(student.startDate)}</p>
            </div>
            <div className="rounded-lg border bg-muted p-4">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1">End Date</p>
              <p className="text-sm">{formatDate(student.endDate)}</p>
            </div>
            <div className="rounded-lg border bg-muted p-4">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1">Certificate Issued Date</p>
              <p className="text-sm">{formatDate(student.certificateIssuedDate)}</p>
            </div>
            <div className="rounded-lg border bg-muted p-4">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1">Status</p>
              <Badge variant={statusVariant[student.status]}>{student.status}</Badge>
            </div>
            <div className="rounded-lg border bg-muted p-4">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1">Record Type</p>
              <Badge variant="outline">Old Student (Reference Only)</Badge>
            </div>
            <div className="rounded-lg border bg-muted p-4 sm:col-span-2">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1">Created At</p>
              <p className="text-sm">{formatDate(student.createdAt)}</p>
            </div>
            <div className="rounded-lg border bg-muted p-4 sm:col-span-2">
              <p className="text-[11px] text-muted-foreground uppercase tracking-wider mb-1">Last Updated</p>
              <p className="text-sm">{formatDate(student.updatedAt)}</p>
            </div>
          </CardContent>
          <CardFooter className="flex items-center justify-between">
            <span className="text-xs text-muted-foreground">
              Old student records have no fee or certificate records. They can have a login so the student can view their own profile.
            </span>
          </CardFooter>
        </Card>
      </div>

      {/* Edit Sheet */}
      <EditOldStudentSheet
        key={student.id}
        open={editOpen}
        onOpenChange={setEditOpen}
        student={student}
        onSuccess={handleUpdate}
      />
      <Dialog
        open={deleteConfirmOpen}
        onOpenChange={(open) => {
          if (!deleting) setDeleteConfirmOpen(open)
        }}
      >
        <DialogContent role="alertdialog" showCloseButton={false} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete old student?</DialogTitle>
            <DialogDescription>
              This will permanently delete {student.name}&apos;s reference record. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteConfirmOpen(false)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleDelete()}
              disabled={deleting}
            >
              {deleting && <Loader2 className="mr-2 size-4 animate-spin" />}
              {deleting ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

interface EditOldStudentSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  student: OldStudentDetail
  onSuccess: (updated: {
    id: string
    fullName: string
    phone: string
    fatherName: string
    fatherPhone: string
    courseSlug: string | null
    enrollmentDate: string
    startDate: string
    endDate: string
    certificateIssuedDate: string
    status: "Active" | "Inactive"
    password: string
  }) => void
}

function EditOldStudentSheet({
  open,
  onOpenChange,
  student,
  onSuccess,
}: EditOldStudentSheetProps) {
  const { toast } = useToast()
  const [studentId, setStudentId] = useState(student.id)
  const [fullName, setFullName] = useState(student.name)
  const [phone, setPhone] = useState(student.phone)
  const [password, setPassword] = useState("")
  const [fatherName, setFatherName] = useState(student.fatherName)
  const [fatherPhone, setFatherPhone] = useState(student.fatherPhone)
  const [courseSlug, setCourseSlug] = useState(student.courseSlug ?? "")
  const [enrollmentDate, setEnrollmentDate] = useState(student.enrollmentDate ?? "")
  const [startDate, setStartDate] = useState(student.startDate ?? "")
  const [endDate, setEndDate] = useState(student.endDate ?? "")
  const [certificateIssuedDate, setCertificateIssuedDate] = useState(student.certificateIssuedDate ?? "")
  const [status, setStatus] = useState(student.status)
  const [courses, setCourses] = useState<{ slug: string; name: string; short_name: string | null }[]>([])
  const [catalogLoading, setCatalogLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    async function fetchOptions() {
      setCatalogLoading(true)
      try {
        const courseRes = await supabase.from("courses").select("slug, name, short_name").order("name")
        if (courseRes.error) throw courseRes.error
        setCourses(courseRes.data ?? [])
      } catch (error) {
        console.error("[edit old student] course load failed:", error)
        toast("Unable to load courses. Please close and try again.", { variant: "destructive" })
      } finally {
        setCatalogLoading(false)
      }
    }
    void fetchOptions()
  }, [open, toast])

  function clearError() {
    setErrorMessage(null)
  }

  async function handleSubmit() {
    if (saving) return

    const updatedId = studentId.trim()
    const studentName = fullName.trim()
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
    if (!/^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(updatedId)) {
      setErrorMessage("Student ID must be 1–64 letters, numbers, dots, underscores, or hyphens.")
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
      onSuccess({
        id: updatedId,
        fullName: studentName,
        phone: studentPhone,
        fatherName: guardianName,
        fatherPhone: guardianPhone || "",
        courseSlug: courseSlug || null,
        enrollmentDate: regDate,
        startDate: courseStartDate,
        endDate: courseEndDate,
        certificateIssuedDate: issuedDate,
        status: status as "Active" | "Inactive",
        password: loginPassword,
      })
    } catch (error) {
      console.error("[edit old student] submit failed:", error)
      setErrorMessage(
        error instanceof Error ? `Failed to update: ${error.message}` : "Failed to update old student."
      )
    } finally {
      setSaving(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[calc(100%-1rem)] max-w-[calc(100%-1rem)] max-h-[calc(100dvh-1rem)] overflow-y-auto overscroll-contain sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit Old Student</DialogTitle>
          <DialogDescription>Update reference details for {student.name}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4 p-4">
          {errorMessage && (
            <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
              {errorMessage}
            </div>
          )}
          <div className="space-y-2">
            <label htmlFor="studentId" className="text-sm font-medium leading-none">Student ID *</label>
            <input
              id="studentId"
              placeholder="Enter student ID"
              maxLength={64}
              className="h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
              value={studentId}
              onChange={(e) => setStudentId(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              This ID is shown to staff and can be changed without affecting the student record.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <label className="text-sm font-medium leading-none">Full Name *</label>
              <input
                id="fullName"
                placeholder="Enter full name"
                className="h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium leading-none">Phone *</label>
              <input
                id="phone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                placeholder="10-digit phone number"
                className="h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
              />
            </div>
          </div>
          <div className="space-y-2">
            <label htmlFor="password" className="text-sm font-medium leading-none">
              Login Password (optional)
            </label>
            <input
              id="password"
              type="password"
              autoComplete="new-password"
              placeholder="Leave blank to use phone number for a new login"
              className="h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Leave blank to keep an existing login unchanged. For a record without a login,
              the 10-digit phone number is used as the initial password.
            </p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <label className="text-sm font-medium leading-none">Father / Guardian Name *</label>
              <input
                id="fatherName"
                placeholder="Enter guardian name"
                className="h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                value={fatherName}
                onChange={(e) => setFatherName(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium leading-none">Father / Guardian Phone</label>
              <input
                id="fatherPhone"
                type="tel"
                inputMode="numeric"
                maxLength={10}
                placeholder="10-digit phone number (optional)"
                className="h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                value={fatherPhone}
                onChange={(e) => setFatherPhone(e.target.value.replace(/\D/g, "").slice(0, 10))}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <label htmlFor="courseSlug" className="text-sm font-medium leading-none">Course (optional)</label>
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
            </div>
            <div className="space-y-2">
              <label className="text-sm font-medium leading-none">Enrollment Date *</label>
              <input
                id="enrollmentDate"
                type="date"
                className="h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                value={enrollmentDate}
                onChange={(e) => setEnrollmentDate(e.target.value)}
              />
            </div>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <label htmlFor="startDate" className="text-sm font-medium leading-none">Start Date</label>
              <input
                id="startDate"
                type="date"
                className="h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <label htmlFor="endDate" className="text-sm font-medium leading-none">End Date</label>
              <input
                id="endDate"
                type="date"
                className="h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
              />
            </div>
          </div>
          <div className="space-y-2">
            <label htmlFor="certificateIssuedDate" className="text-sm font-medium leading-none">Certificate Issued Date</label>
            <input
              id="certificateIssuedDate"
              type="date"
              className="h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
              value={certificateIssuedDate}
              onChange={(e) => setCertificateIssuedDate(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-2">
              <label className="text-sm font-medium leading-none">Status</label>
              <select
                id="status"
                className="h-11 w-full rounded-lg border border-input bg-background px-3 py-2 text-sm focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30"
                value={status}
                onChange={(e) => setStatus(e.target.value as "Active" | "Inactive")}
              >
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>
          </div>
        </div>
        <DialogFooter className="gap-2">
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>
            Cancel
          </Button>
          <Button onClick={handleSubmit} disabled={saving || catalogLoading}>
            {saving ? "Saving..." : "Save Changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
