"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { ChevronLeft, ChevronRight, FileUp, KeyRound, Loader2, Search } from "lucide-react"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { useToast } from "@/components/ui/sonner"
import { supabase } from "@/lib/supabase"

interface LegacyStudent {
  id: string
  originalId: string
  name: string
  fatherName: string
  phone: string
  currentCourses: string
  previousCourse: string
  enrollmentTime: string | null
  convertedStudentId: string | null
}

interface LegacyStudentsResponse {
  rows?: LegacyStudent[]
  totalCount?: number
  convertedCount?: number
  remainingCount?: number
  error?: string
  code?: string
  imported?: number
  loginSetup?: {
    created: number
    alreadyLinked: number
    skipped: number
    failed: number
  }
  loginIssues?: { sourceId: string; name: string; reason: string }[]
  loginIssuesTruncated?: boolean
}

interface LegacyLoginBatchResponse {
  created: number
  alreadyLinked: number
  skipped: number
  failed: number
  issues: { studentId: string; name: string; reason: string }[]
  nextAfterId: string
  complete: boolean
  error?: string
}

const ROWS_PER_PAGE = 10

function sanitizeSearch(value: string) {
  return value.trim().slice(0, 80).replace(/[^\p{L}\p{N}\s@._+-]/gu, "")
}

function formatEnrollmentTime(value: string | null) {
  if (!value) return "—"
  return new Date(value).toLocaleString("en-IN", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Kolkata",
  })
}

interface LegacyStudentsTableProps {
  searchTerm?: string
  initialPage?: number
  searchResultsPage?: boolean
}

export function LegacyStudentsTable({
  searchTerm = "",
  initialPage = 1,
  searchResultsPage = false,
}: LegacyStudentsTableProps) {
  const { toast } = useToast()
  const [students, setStudents] = useState<LegacyStudent[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [convertedCount, setConvertedCount] = useState<number | null>(null)
  const [remainingCount, setRemainingCount] = useState<number | null>(null)
  const [currentPage, setCurrentPage] = useState(initialPage)
  const [loading, setLoading] = useState(true)
  const [pageLoading, setPageLoading] = useState<"previous" | "next" | null>(null)
  const [importing, setImporting] = useState(false)
  const [settingUpLogins, setSettingUpLogins] = useState(false)
  const [loginSetupProgress, setLoginSetupProgress] = useState(0)
  const [loadError, setLoadError] = useState("")
  const fileInput = useRef<HTMLInputElement>(null)
  const requestId = useRef(0)
  const totalPages = Math.ceil(totalCount / ROWS_PER_PAGE)

  const fetchSummary = useCallback(async () => {
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      const token = sessionData.session?.access_token
      if (!token) throw new Error("Your admin session has expired. Please sign in again.")

      const response = await fetch("/api/admin/students/import-legacy?summary=true", {
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      })
      const result = await response.json() as LegacyStudentsResponse
      if (!response.ok || result.convertedCount === undefined || result.remainingCount === undefined) {
        throw new Error(result.error ?? "Could not load imported student counts.")
      }
      setConvertedCount(result.convertedCount)
      setRemainingCount(result.remainingCount)
    } catch (error) {
      console.error("Error fetching imported student counts:", error instanceof Error ? error.message : error)
      toast(error instanceof Error ? error.message : "Could not load imported student counts.", {
        variant: "destructive",
      })
    }
  }, [toast])

  const fetchStudents = useCallback(async (page: number, term: string) => {
    const activeRequest = ++requestId.current
    setLoading(true)
    setLoadError("")

    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      const token = sessionData.session?.access_token
      if (!token) {
        setLoadError("Your admin session has expired. Please sign in again.")
        setLoading(false)
        if (activeRequest === requestId.current) setPageLoading(null)
        return false
      }

      const params = new URLSearchParams({
        page: String(page),
        search: sanitizeSearch(term),
      })
      const response = await fetch(`/api/admin/students/import-legacy?${params}`, {
        cache: "no-store",
        headers: { Authorization: `Bearer ${token}` },
      })
      const result = (await response.json()) as LegacyStudentsResponse
      if (!response.ok) {
        console.error("Error fetching legacy students:", result.code ?? "request failed", result.error)
        if (activeRequest === requestId.current) {
          setLoadError(result.error ?? "Could not load imported students.")
          setLoading(false)
          setPageLoading(null)
        }
        return false
      }
      if (activeRequest !== requestId.current) return true

      setStudents(result.rows ?? [])
      setTotalCount(result.totalCount ?? 0)
      setLoading(false)
      setPageLoading(null)
      return true
    } catch (error) {
      if (activeRequest === requestId.current) {
        console.error("Error fetching legacy students:", error instanceof Error ? error.message : error)
        setLoadError("Could not load imported students. Please check your connection and try again.")
        setLoading(false)
        setPageLoading(null)
      }
      return false
    }
  }, [])

  useEffect(() => {
    const timer = setTimeout(() => {
      void fetchStudents(currentPage, searchTerm)
    }, 250)
    return () => clearTimeout(timer)
  }, [currentPage, fetchStudents, searchTerm])

  useEffect(() => {
    if (searchResultsPage) return
    const timer = window.setTimeout(() => {
      void fetchSummary()
    }, 0)
    return () => window.clearTimeout(timer)
  }, [fetchSummary, searchResultsPage])

  async function handleImport(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = ""
    if (!file) return

    setImporting(true)
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      const token = sessionData.session?.access_token
      if (!token) {
        toast("Your admin session has expired. Please sign in again.", { variant: "destructive" })
        return
      }

      const formData = new FormData()
      formData.set("file", file)
      const response = await fetch("/api/admin/students/import-legacy", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
        body: formData,
      })
      const result = (await response.json()) as LegacyStudentsResponse

      if (!response.ok) {
        toast(result.error ?? "Could not import the CSV.", { variant: "destructive" })
        return
      }

      const loginSetup = result.loginSetup
      if (loginSetup) {
        const needsAttention = loginSetup.skipped + loginSetup.failed
        const summary = [
          `${loginSetup.created} login${loginSetup.created === 1 ? "" : "s"} created`,
          `${loginSetup.alreadyLinked} already linked`,
          `${needsAttention} need${needsAttention === 1 ? "s" : ""} attention`,
        ].join(" · ")
        const issueDescription = result.loginIssues?.slice(0, 3)
          .map((issue) => `${issue.name} (CSV ID ${issue.sourceId}): ${issue.reason}`)
          .join(" ")
        const truncatedDescription = result.loginIssuesTruncated
          ? `${issueDescription ? `${issueDescription} ` : ""}More issues are available in the server logs.`
          : issueDescription

        toast(
          `${result.imported ?? 0} CSV rows imported. ${summary}. New passwords are the students' phone numbers.`,
          {
            variant: needsAttention > 0 ? "warning" : "success",
            description: truncatedDescription,
            duration: 10_000,
          }
        )
      } else {
        toast(`${result.imported ?? 0} legacy student rows converted.`, { variant: "success" })
      }
      await fetchStudents(currentPage, searchTerm)
      await fetchSummary()
    } catch (error) {
      console.error("Legacy student CSV import failed:", error)
      toast("Could not import the CSV. Please try again.", { variant: "destructive" })
    } finally {
      setImporting(false)
    }
  }

  async function handleSetupLogins() {
    if (settingUpLogins || importing) return
    setSettingUpLogins(true)
    setLoginSetupProgress(0)

    const totals = { created: 0, alreadyLinked: 0, skipped: 0, failed: 0 }
    const issues: LegacyLoginBatchResponse["issues"] = []
    let afterId = ""
    let complete = false
    let processedCount = 0

    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      const token = sessionData.session?.access_token
      if (!token) throw new Error("Your admin session has expired. Please sign in again.")

      while (!complete) {
        const response = await fetch("/api/admin/students/legacy-logins", {
          method: "POST",
          cache: "no-store",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ afterId }),
        })
        const result = await response.json() as LegacyLoginBatchResponse
        if (!response.ok) throw new Error(result.error ?? "Could not set up imported student logins.")

        totals.created += result.created
        totals.alreadyLinked += result.alreadyLinked
        totals.skipped += result.skipped
        totals.failed += result.failed
        processedCount += result.created + result.alreadyLinked + result.skipped + result.failed
        for (const issue of result.issues) {
          if (issues.length < 6) issues.push(issue)
        }

        if (!result.complete && (!result.nextAfterId || result.nextAfterId === afterId)) {
          throw new Error("Student login setup stopped because the next batch cursor did not advance.")
        }

        afterId = result.nextAfterId
        complete = result.complete
        setLoginSetupProgress(processedCount)
      }

      const needsAttention = totals.skipped + totals.failed
      const issueDescription = issues
        .slice(0, 3)
        .map((issue) => `${issue.name} (${issue.studentId}): ${issue.reason}`)
        .join(" ")
      const truncated = needsAttention > issues.length
      toast(
        `Login setup complete: ${totals.created} created, ${totals.alreadyLinked} already linked, ${totals.skipped} skipped, ${totals.failed} failed. New passwords are students' phone numbers.`,
        {
          variant: needsAttention > 0 ? "warning" : "success",
          description: `${issueDescription}${truncated ? `${issueDescription ? " " : ""}Open student records to resolve other skipped or failed logins.` : ""}`,
          duration: 12_000,
        }
      )
    } catch (error) {
      console.error("Imported student login setup failed:", error)
      const message = processedCount > 0
        ? `Login setup paused after ${processedCount.toLocaleString()} students. You can safely run it again.`
        : error instanceof Error ? error.message : "Could not set up imported student logins."
      toast(message, { variant: "destructive" })
    } finally {
      setSettingUpLogins(false)
      await fetchStudents(currentPage, searchTerm)
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              {searchResultsPage ? "CSV student search" : "Imported students"}
              {loading && <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Loading" />}
            </CardTitle>
            <CardDescription>
              {searchResultsPage
                ? `Search results for “${searchTerm}” · ${totalCount.toLocaleString()} matching students`
                : convertedCount === null || remainingCount === null
                  ? "Loading conversion counts..."
                  : `${convertedCount.toLocaleString()} converted · ${remainingCount.toLocaleString()} left`}
            </CardDescription>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <form
              action="/admin/student/imported-search"
              method="get"
              role="search"
              className="flex gap-2"
            >
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  name="search"
                  aria-label="Search imported students"
                  placeholder="Search name, phone, source ID..."
                  defaultValue={searchTerm}
                  minLength={3}
                  maxLength={80}
                  required
                  className="w-full pl-8 sm:w-72"
                />
              </div>
              <Button type="submit" variant="outline">Search</Button>
            </form>
            <input
              ref={fileInput}
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              aria-label="Choose a student CSV file"
              onChange={handleImport}
            />
            <Button
              variant="outline"
              onClick={() => fileInput.current?.click()}
              disabled={importing || settingUpLogins}
            >
              {importing ? <Loader2 className="mr-2 size-4 animate-spin" /> : <FileUp className="mr-2 size-4" />}
              {importing ? "Importing..." : "Import CSV"}
            </Button>
            <Button
              variant="outline"
              onClick={handleSetupLogins}
              disabled={settingUpLogins || importing}
              title="Create phone-number/password logins for imported students who do not have a linked account."
            >
              {settingUpLogins
                ? <Loader2 className="mr-2 size-4 animate-spin" />
                : <KeyRound className="mr-2 size-4" />}
              {settingUpLogins ? `Setting up${loginSetupProgress ? ` · ${loginSetupProgress}` : "..."}` : "Set up existing logins"}
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent>
        {loadError && (
          <div role="alert" className="mb-4 rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">
            {loadError}
          </div>
        )}
        <Table className="table-fixed">
          <colgroup>
            <col className="w-[12%] md:w-[10%] lg:w-[8%] xl:w-[6%]" />
            <col className="w-[32%] md:w-[23%] lg:w-[15%] xl:w-[12%]" />
            <col className="hidden md:table-column md:w-[23%] lg:w-[15%] xl:w-[12%]" />
            <col className="w-[28%] md:w-[18%] lg:w-[13%] xl:w-[10%]" />
            <col className="hidden xl:table-column xl:w-[16%]" />
            <col className="hidden xl:table-column xl:w-[16%]" />
            <col className="hidden lg:table-column lg:w-[17%] xl:w-[10%]" />
            <col className="w-[28%] md:w-[26%] lg:w-[20%] xl:w-[8%]" />
          </colgroup>
          <TableHeader>
            <TableRow>
              <TableHead>Source ID</TableHead>
              <TableHead>Name</TableHead>
              <TableHead className="hidden md:table-cell">Father / Guardian</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead className="hidden xl:table-cell">Active course(s)</TableHead>
              <TableHead className="hidden xl:table-cell">Previous course (CSV)</TableHead>
              <TableHead className="hidden lg:table-cell">Enrollment time</TableHead>
              <TableHead>Student record</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="[&_td]:leading-6">
            {students.map((student) => (
              <TableRow key={student.id}>
                <TableCell className="font-mono text-xs">{student.originalId}</TableCell>
                <TableCell className="overflow-hidden font-medium">
                  <span className="line-clamp-2">{student.name}</span>
                </TableCell>
                <TableCell className="hidden overflow-hidden md:table-cell">
                  <span className="line-clamp-2">{student.fatherName || "—"}</span>
                </TableCell>
                <TableCell className="overflow-hidden">
                  <span className="line-clamp-2">{student.phone || "—"}</span>
                </TableCell>
                <TableCell className="hidden overflow-hidden xl:table-cell">
                  <span className="line-clamp-2">{student.currentCourses || "—"}</span>
                </TableCell>
                <TableCell className="hidden overflow-hidden xl:table-cell">
                  <span className="line-clamp-2">{student.previousCourse || "—"}</span>
                </TableCell>
                <TableCell className="hidden overflow-hidden lg:table-cell">
                  <span className="line-clamp-2">{formatEnrollmentTime(student.enrollmentTime)}</span>
                </TableCell>
                <TableCell>
                  {student.convertedStudentId ? (
                    <Link
                      href={`/admin/student/${student.convertedStudentId}/profile`}
                      className="text-primary underline-offset-4 hover:underline"
                    >
                      Open
                    </Link>
                  ) : (
                    <span className="text-muted-foreground">Unavailable</span>
                  )}
                </TableCell>
              </TableRow>
            ))}
            {!loading && students.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="h-24 text-center text-muted-foreground">
                  {loadError ? "Legacy students are unavailable." : "No imported students match your search."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
      <CardFooter className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Page {currentPage} of {totalPages || 1}
        </p>
        <div className="flex items-center gap-2">
          {searchResultsPage ? (
            <>
              <Link
                href={`/admin/student/imported-search?search=${encodeURIComponent(searchTerm)}&page=${Math.max(1, currentPage - 1)}`}
                aria-disabled={currentPage === 1 || loading}
                tabIndex={currentPage === 1 || loading ? -1 : undefined}
                className={`${buttonVariants({ variant: "outline", size: "sm" })}${currentPage === 1 || loading ? " pointer-events-none opacity-50" : ""}`}
              >
                <ChevronLeft className="size-4" />
                Previous
              </Link>
              <Link
                href={`/admin/student/imported-search?search=${encodeURIComponent(searchTerm)}&page=${Math.min(totalPages, currentPage + 1)}`}
                aria-disabled={currentPage >= totalPages || totalPages === 0 || loading}
                tabIndex={currentPage >= totalPages || totalPages === 0 || loading ? -1 : undefined}
                className={`${buttonVariants({ variant: "outline", size: "sm" })}${currentPage >= totalPages || totalPages === 0 || loading ? " pointer-events-none opacity-50" : ""}`}
              >
                Next
                <ChevronRight className="size-4" />
              </Link>
            </>
          ) : (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setPageLoading("previous")
                  setCurrentPage((page) => Math.max(1, page - 1))
                }}
                disabled={currentPage === 1 || loading || pageLoading !== null}
              >
                <span className="inline-flex size-4 items-center justify-center" aria-hidden="true">
                  {pageLoading === "previous"
                    ? <Loader2 className="size-4 animate-spin" />
                    : <ChevronLeft className="size-4" />}
                </span>
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setPageLoading("next")
                  setCurrentPage((page) => Math.min(totalPages, page + 1))
                }}
                disabled={currentPage >= totalPages || totalPages === 0 || loading || pageLoading !== null}
              >
                Next
                <span className="inline-flex size-4 items-center justify-center" aria-hidden="true">
                  {pageLoading === "next"
                    ? <Loader2 className="size-4 animate-spin" />
                    : <ChevronRight className="size-4" />}
                </span>
              </Button>
            </>
          )}
        </div>
      </CardFooter>
    </Card>
  )
}
