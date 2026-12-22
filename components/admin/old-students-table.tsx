"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ChevronLeft, ChevronRight, Loader2, Search, MoreVertical } from "lucide-react"
import { Button } from "@/components/ui/button"
import { LoadingIndicator } from "@/components/ui/loading-indicator"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog"
import { useToast } from "@/components/ui/sonner"
import { supabase } from "@/lib/supabase"

interface OldStudent {
  id: string
  name: string
  phone: string
  fatherName: string
  fatherPhone: string
  course: string
  enrollmentDate: string | null
  status: "Active" | "Inactive" | "Pending"
}

interface OldStudentsResponse {
  rows?: OldStudent[]
  totalCount?: number
  page?: number
  pageSize?: number
  error?: string
  code?: string
}

const ROWS_PER_PAGE = 20
const MAX_CACHED_PAGES = 10

function sanitizeSearch(value: string) {
  return value.trim().slice(0, 80).replace(/[^\p{L}\p{N}\s@._+-]/gu, "")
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

interface OldStudentsTableProps {
  searchTerm?: string
  initialPage?: number
}

export function OldStudentsTable({
  searchTerm = "",
  initialPage = 1,
}: OldStudentsTableProps) {
  const { toast } = useToast()
  const router = useRouter()
  const [students, setStudents] = useState<OldStudent[]>([])
  const [totalCount, setTotalCount] = useState(0)
  const [currentPage, setCurrentPage] = useState(initialPage)
  const [loading, setLoading] = useState(true)
  const [pageLoading, setPageLoading] = useState<"previous" | "next" | null>(null)
  const [loadError, setLoadError] = useState("")
  const [deleteTarget, setDeleteTarget] = useState<Pick<OldStudent, "id" | "name"> | null>(null)
  const [deleting, setDeleting] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)
  const requestId = useRef(0)
  const pageCache = useRef<Map<number, { rows: OldStudent[]; totalCount: number }>>(new Map())
  const inFlightRequests = useRef<Map<string, Promise<{ ok: boolean; result: OldStudentsResponse }>>>(
    new Map()
  )

  const totalPages = Math.ceil(totalCount / ROWS_PER_PAGE)

  const fetchPage = useCallback(
    async (page: number, term: string, force: boolean) => {
      if (!force && pageCache.current.has(page)) {
        const cached = pageCache.current.get(page)!
        setStudents(cached.rows)
        setTotalCount(cached.totalCount)
        setLoading(false)
        setPageLoading(null)
        return
      }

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
          return
        }

        const search = sanitizeSearch(term)
        const params = new URLSearchParams({ page: String(page) })
        if (search) params.set("search", search)
        const requestKey = params.toString()
        let pendingRequest = inFlightRequests.current.get(requestKey)

        if (!pendingRequest) {
          pendingRequest = fetch(`/api/admin/students/old-students?${requestKey}`, {
            cache: "no-store",
            headers: { Authorization: `Bearer ${token}` },
          }).then(async (response) => ({
            ok: response.ok,
            result: (await response.json()) as OldStudentsResponse,
          }))
          inFlightRequests.current.set(requestKey, pendingRequest)
          const clearRequest = () => {
            if (inFlightRequests.current.get(requestKey) === pendingRequest) {
              inFlightRequests.current.delete(requestKey)
            }
          }
          void pendingRequest.then(clearRequest, clearRequest)
        }

        const { ok, result } = await pendingRequest
        if (!ok) {
          console.error("Error fetching old students:", result.code ?? "request failed", result.error)
          if (activeRequest === requestId.current) {
            setLoadError(result.error ?? "Could not load old students.")
            setLoading(false)
            setPageLoading(null)
          }
          return
        }
        if (activeRequest !== requestId.current) return

        const pageData = {
          rows: result.rows ?? [],
          totalCount: result.totalCount ?? 0,
        }

        if (pageCache.current.size >= MAX_CACHED_PAGES) {
          const firstKey = pageCache.current.keys().next().value
          if (firstKey !== undefined) pageCache.current.delete(firstKey)
        }
        pageCache.current.set(page, pageData)

        setStudents(pageData.rows)
        setTotalCount(pageData.totalCount)
        setLoading(false)
        setPageLoading(null)
      } catch (error) {
        if (activeRequest === requestId.current) {
          console.error("Error fetching old students:", error instanceof Error ? error.message : error)
          setLoadError("Could not load old students. Please check your connection and try again.")
          setLoading(false)
          setPageLoading(null)
        }
      }
    },
    []
  )

  useEffect(() => {
    void fetchPage(1, searchTerm, true)
  }, [reloadKey, fetchPage, searchTerm])

  function handleReload() {
    pageCache.current.clear()
    setReloadKey((k) => k + 1)
    setCurrentPage(1)
  }

  async function handleDelete() {
    if (!deleteTarget || deleting) return
    const { id } = deleteTarget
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
      setDeleteTarget(null)
      handleReload()
    } catch (error) {
      console.error("[old students table] delete failed:", error)
      toast(error instanceof Error ? error.message : "Could not delete old student.", {
        variant: "destructive",
      })
    } finally {
      setDeleting(false)
    }
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              Old Students
            </CardTitle>
            <CardDescription>
              {totalCount > 0
                ? `${totalCount.toLocaleString()} old student record${totalCount === 1 ? "" : "s"} on file`
                : "No old student records"}
            </CardDescription>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row">
            <form
              action="/admin/student/old-students"
              method="get"
              role="search"
              className="flex gap-2"
            >
              <div className="relative">
                <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  name="search"
                  aria-label="Search old students"
                  placeholder="Search name, phone, guardian..."
                  defaultValue={searchTerm}
                  minLength={3}
                  maxLength={80}
                  required
                  className="w-full pl-8 sm:w-72"
                />
              </div>
              <Button type="submit" variant="outline">Search</Button>
            </form>
            <Button variant="outline" size="sm" onClick={handleReload} disabled={loading}>
              {loading ? <Loader2 className="mr-2 size-2 animate-spin" /> : <Search className="mr-2 size-4" />}
              Reload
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
            <col className="w-[14%] md:w-[12%] lg:w-[10%] xl:w-[8%]" />
            <col className="w-[15%] md:w-[14%] lg:w-[12%] xl:w-[10%]" />
            <col className="hidden md:table-column md:w-[14%] lg:w-[12%] xl:w-[10%]" />
            <col className="hidden lg:table-column lg:w-[12%] xl:w-[10%]" />
            <col className="w-[18%] md:w-[16%] lg:w-[14%] xl:w-[12%]" />
            <col className="w-[12%] md:w-[12%] lg:w-[10%] xl:w-[8%]" />
            <col className="w-[18%] md:w-[16%] lg:w-[14%] xl:w-[12%]" />
            <col className="w-[10%]" />
          </colgroup>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Phone</TableHead>
              <TableHead className="hidden md:table-cell">Father / Guardian Name</TableHead>
              <TableHead className="hidden lg:table-cell">Father / Guardian Phone</TableHead>
              <TableHead>Course</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Enrollment Date</TableHead>
              <TableHead className="w-10"></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody className="[&_td]:leading-6">
            {loading && (
              <TableRow>
                <TableCell colSpan={8}>
                  <LoadingIndicator label="Loading students..." className="justify-center py-2" />
                </TableCell>
              </TableRow>
            )}
            {loading ? Array.from({ length: ROWS_PER_PAGE }, (_, rowIndex) => (
              <TableRow key={`skeleton-${rowIndex}`} aria-hidden="true">
                <TableCell><div className="h-4 w-32 animate-pulse rounded bg-muted" /></TableCell>
                <TableCell><div className="h-4 w-24 animate-pulse rounded bg-muted" /></TableCell>
                <TableCell className="hidden md:table-cell"><div className="h-4 w-32 animate-pulse rounded bg-muted" /></TableCell>
                <TableCell className="hidden lg:table-cell"><div className="h-4 w-24 animate-pulse rounded bg-muted" /></TableCell>
                <TableCell><div className="h-4 w-24 animate-pulse rounded bg-muted" /></TableCell>
                <TableCell><div className="h-6 w-16 animate-pulse rounded-full bg-muted" /></TableCell>
                <TableCell><div className="h-6 w-20 animate-pulse rounded bg-muted" /></TableCell>
                <TableCell><div className="h-4 w-12 animate-pulse rounded bg-muted" /></TableCell>
              </TableRow>
            )) : students.map((student) => (
              <TableRow key={student.id} className="hover:bg-muted/50">
                <TableCell className="font-medium">
                  <Link
                    href={`/admin/student/old-students/${student.id}`}
                    className="block hover:underline"
                  >
                    {student.name}
                  </Link>
                </TableCell>
                <TableCell className="overflow-hidden">
                  <span className="line-clamp-1">{student.phone || "—"}</span>
                </TableCell>
                <TableCell className="hidden overflow-hidden md:table-cell">
                  <span className="line-clamp-1">{student.fatherName || "—"}</span>
                </TableCell>
                <TableCell className="hidden overflow-hidden lg:table-cell">
                  <span className="line-clamp-1">{student.fatherPhone || "—"}</span>
                </TableCell>
                <TableCell>
                  <span className="line-clamp-1">{student.course || "—"}</span>
                </TableCell>
                <TableCell>
                  <Badge variant={statusVariant[student.status]}>
                    {student.status}
                  </Badge>
                </TableCell>
                <TableCell>
                  <Link
                    href={`/admin/student/old-students/${student.id}`}
                    className="block hover:underline"
                  >
                    {formatDate(student.enrollmentDate)}
                  </Link>
                </TableCell>
                <TableCell className="w-10">
                  <DropdownMenu>
                    <DropdownMenuTrigger>
                      <MoreVertical className="size-4" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent>
                      <DropdownMenuItem onClick={() => router.push(`/admin/student/old-students/${student.id}`)}>
                        View Details
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onClick={() => router.push(`/admin/student/old-students/${student.id}`)}>
                        Edit Details
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem
                        destructive
                        onClick={() => setDeleteTarget({ id: student.id, name: student.name })}
                      >
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              </TableRow>
            ))}
            {!loading && students.length === 0 && (
              <TableRow>
                <TableCell colSpan={8} className="h-24 text-center text-muted-foreground">
                  {loadError ? "Old students are unavailable." : "No old students match your search."}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </CardContent>
      <CardFooter className="flex items-center justify-between">
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          <span>
            Showing {students.length > 0 ? ((currentPage - 1) * ROWS_PER_PAGE + 1).toLocaleString() : "0"}–{" "}
            {students.length > 0
              ? Math.min(currentPage * ROWS_PER_PAGE, totalCount).toLocaleString()
              : "0"}
          </span>
          <span>of {totalCount.toLocaleString()}</span>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              const prev = Math.max(1, currentPage - 1)
              setPageLoading("previous")
              setCurrentPage(prev)
              void fetchPage(prev, searchTerm, false)
            }}
            disabled={currentPage === 1 || loading || pageLoading !== null}
          >
            <span className="inline-flex size-4 items-center justify-center" aria-hidden="true">
              {pageLoading === "previous" ? <Loader2 className="size-4 animate-spin" /> : <ChevronLeft className="size-4" />}
            </span>
            Previous
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              const next = Math.min(totalPages, currentPage + 1)
              setPageLoading("next")
              setCurrentPage(next)
              void fetchPage(next, searchTerm, false)
            }}
            disabled={currentPage >= totalPages || totalPages === 0 || loading || pageLoading !== null}
          >
            Next
            <span className="inline-flex size-4 items-center justify-center" aria-hidden="true">
              {pageLoading === "next" ? <Loader2 className="size-4 animate-spin" /> : <ChevronRight className="size-4" />}
            </span>
          </Button>
        </div>
      </CardFooter>
      <Dialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!deleting && !open) setDeleteTarget(null)
        }}
      >
        <DialogContent role="alertdialog" showCloseButton={false} className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Delete old student?</DialogTitle>
            <DialogDescription>
              This will permanently delete {deleteTarget?.name}&apos;s reference record. This action cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteTarget(null)}
              disabled={deleting}
            >
              Cancel
            </Button>
            <Button type="button" variant="destructive" onClick={() => void handleDelete()} disabled={deleting}>
              {deleting && <Loader2 className="mr-2 size-4 animate-spin" />}
              {deleting ? "Deleting..." : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  )
}
