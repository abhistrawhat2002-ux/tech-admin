"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Phone,
  Search,
  X,
} from "lucide-react"
import { Badge } from "@/components/ui/badge"
import { Button, buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { supabase } from "@/lib/supabase"
import { cn } from "@/lib/utils"

interface Student {
  id: string
  name: string
  course: string
  branch: string
  phone: string
  enrollmentDate: string
  status: "Active" | "Inactive" | "Pending" | null
}

interface StudentSearchResponse {
  total: number
  students: Student[]
}

const PAGE_SIZE = 20

function formatDate(value: string | null) {
  if (!value) return "—"
  const d = new Date(`${value}T00:00:00`)
  const day = String(d.getDate()).padStart(2, "0")
  const month = String(d.getMonth() + 1).padStart(2, "0")
  const year = d.getFullYear()
  return `${day}/${month}/${year}`
}

function pageUrl(search: string, page: number) {
  const params = new URLSearchParams({ search })
  if (page > 1) params.set("page", String(page))
  return `/admin/student/search?${params.toString()}`
}

export default function StudentSearchResults({
  search,
  page,
}: {
  search: string
  page: number
}) {
  const [students, setStudents] = useState<Student[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (search.length < 3) return
    let cancelled = false

    async function loadResults() {
      setLoading(true)
      setError(null)
      try {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession()
        if (sessionError) throw sessionError
        const token = sessionData.session?.access_token
        if (!token) throw new Error("Your admin session has expired. Please sign in again.")

        const params = new URLSearchParams({ search, page: String(page) })
        const response = await fetch(`/api/admin/students/search?${params}`, {
          headers: { Authorization: `Bearer ${token}` },
          signal: AbortSignal.timeout(15_000),
        })
        const result = await response.json() as StudentSearchResponse | { error?: string }
        if (!response.ok) {
          throw new Error("error" in result && result.error ? result.error : "Unable to search students.")
        }
        if (!("students" in result) || !Array.isArray(result.students)) {
          throw new Error("Student search returned an invalid response.")
        }
        if (cancelled) return
        setStudents(result.students)
        setTotal(result.total)
      } catch (cause) {
        if (cancelled) return
        setStudents([])
        setTotal(0)
        setError(cause instanceof Error ? cause.message : "Unable to search students.")
      } finally {
        if (!cancelled) setLoading(false)
      }
    }

    const timer = window.setTimeout(() => void loadResults(), 0)
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [page, search])

  const visibleStudents = search.length < 3 ? [] : students
  const visibleTotal = search.length < 3 ? 0 : total
  const visibleError = search.length < 3 ? null : error
  const isLoading = search.length >= 3 && loading
  const visibleTotalPages = Math.ceil(visibleTotal / PAGE_SIZE)

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <Link href="/admin/student" className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "-ml-3")}>
            <ArrowLeft className="size-4" />
            Student directory
          </Link>
          <h1 className="text-3xl font-bold tracking-tight">Student search</h1>
          <p className="text-muted-foreground">
            Search by student name or mobile number.
          </p>
        </div>
        <form action="/admin/student/search" method="get" role="search" className="flex w-full gap-2 sm:w-auto">
          <div className="relative w-full sm:w-80">
            <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              key={search}
              name="search"
              aria-label="Search student name or mobile number"
              defaultValue={search}
              placeholder="Name or mobile number"
              minLength={3}
              maxLength={80}
              required
              className="pl-9"
            />
          </div>
          <Button type="submit">Search</Button>
          {search && (
            isLoading ? (
              <span
                role="status"
                aria-label="Searching students"
                className={cn(buttonVariants({ variant: "outline", size: "icon" }), "pointer-events-none")}
              >
                <Loader2 className="size-4 animate-spin" />
              </span>
            ) : (
              <Link
                href="/admin/student"
                aria-label="Clear student search"
                title="Clear search"
                className={buttonVariants({ variant: "outline", size: "icon" })}
              >
                <X className="size-4" />
              </Link>
            )
          )}
        </form>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Results for &ldquo;{search}&rdquo;</CardTitle>
          <CardDescription>
            {search.length < 3
              ? "Enter at least 3 characters to search by name or mobile number."
              : isLoading
                ? "Searching students..."
                : `${visibleTotal.toLocaleString()} matching ${visibleTotal === 1 ? "student" : "students"}`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {visibleError ? (
            <p role="alert" className="py-8 text-center text-sm text-destructive">{visibleError}</p>
          ) : (
            <Table aria-busy={isLoading}>
              <TableHeader>
                <TableRow>
                  <TableHead>Student ID</TableHead>
                  <TableHead>Name</TableHead>
                  <TableHead className="hidden md:table-cell">Course</TableHead>
                  <TableHead className="hidden sm:table-cell">Phone</TableHead>
                  <TableHead className="hidden lg:table-cell">Enrollment Date</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="w-10" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading ? (
                  <TableRow>
                    <TableCell colSpan={7} className="h-24 text-center">
                      <span className="inline-flex items-center gap-2 text-muted-foreground">
                        <Loader2 className="size-4 animate-spin" />
                        Searching students
                      </span>
                    </TableCell>
                  </TableRow>
                ) : visibleStudents.length ? visibleStudents.map((student) => (
                  <TableRow key={student.id}>
                    <TableCell className="font-mono text-xs">
                      <Link href={`/admin/student/${student.id}/profile`}>{student.id}</Link>
                    </TableCell>
                    <TableCell>
                      <Link href={`/admin/student/${student.id}/profile`} className="flex items-center gap-3">
                        <span className="flex size-8 items-center justify-center rounded-full bg-muted text-xs font-medium">
                          {student.name.split(" ").map((part) => part[0]).join("")}
                        </span>
                        <span className="font-medium">{student.name}</span>
                      </Link>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground md:table-cell">{student.course}</TableCell>
                    <TableCell className="hidden sm:table-cell">
                      <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                        <Phone className="size-3.5" />
                        {student.phone}
                      </span>
                    </TableCell>
                    <TableCell className="hidden text-muted-foreground lg:table-cell">{formatDate(student.enrollmentDate)}</TableCell>
                    <TableCell>
                      <Badge variant={student.status === "Active" ? "default" : student.status === "Pending" ? "secondary" : "outline"}>
                        {student.status ?? "Not set"}
                      </Badge>
                    </TableCell>
                    <TableCell>
                      <Link
                        href={`/admin/student/${student.id}/profile`}
                        aria-label={`Open ${student.name}`}
                        className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
                      >
                        <ArrowRight className="size-4" />
                      </Link>
                    </TableCell>
                  </TableRow>
                )) : (
                  <TableRow>
                    <TableCell colSpan={7} className="h-24 text-center text-muted-foreground">
                      {search.length < 3
                        ? "Enter at least 3 characters to search by name or mobile number."
                        : "No students found with that name or mobile number."}
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          )}
        </CardContent>
        {search.length >= 3 && !visibleError && (
          <CardFooter className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">Page {page} of {visibleTotalPages || 1}</p>
            <div className="flex items-center gap-2">
              <Link
                href={pageUrl(search, Math.max(1, page - 1))}
                aria-disabled={page <= 1 || isLoading}
                tabIndex={page <= 1 || isLoading ? -1 : undefined}
                className={cn(buttonVariants({ variant: "outline", size: "sm" }), (page <= 1 || isLoading) && "pointer-events-none opacity-50")}
              >
                  <ChevronLeft className="size-4" />
                  Previous
              </Link>
              <Link
                href={pageUrl(search, Math.min(visibleTotalPages, page + 1))}
                aria-disabled={page >= visibleTotalPages || isLoading || visibleTotalPages === 0}
                tabIndex={page >= visibleTotalPages || isLoading || visibleTotalPages === 0 ? -1 : undefined}
                className={cn(buttonVariants({ variant: "outline", size: "sm" }), (page >= visibleTotalPages || isLoading || visibleTotalPages === 0) && "pointer-events-none opacity-50")}
              >
                  Next
                  <ChevronRight className="size-4" />
              </Link>
            </div>
          </CardFooter>
        )}
      </Card>
    </div>
  )
}
