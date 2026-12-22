"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { LoadingIndicator } from "@/components/ui/loading-indicator";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableHeader,
  TableBody,
  TableRow,
  TableHead,
  TableCell,
} from "@/components/ui/table";
import {
  Search,
  Download,
  ArrowRight,
  Phone,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Plus,
  UserPlus,
} from "lucide-react";
import Link from "next/link";
import { cn } from "@/lib/utils";
import { supabase } from "@/lib/supabase";
import { AddStudentSheet } from "@/components/admin/add-student-sheet";
import { LegacyStudentsTable } from "@/components/admin/legacy-students-table";
import { DeactivatedStudentsTable } from "@/components/admin/deactivated-students-table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/sonner";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface Student {
  id: string;
  name: string;
  course: string;
  branch: string;
  phone: string;
  enrollmentDate: string;
  status: "Active" | "Inactive" | "Pending" | null;
}

interface Stats {
  label: string;
  value: number;
  color: string;
}

interface StudentSearchResponse {
  total: number;
  students: Student[];
  stats?: {
    total: number;
    active: number;
    pending: number;
    deactivated: number;
  };
  courses?: { slug: string; name: string; short_name: string | null }[];
}

interface StudentExportRow {
  id: string;
  full_name: string;
  email: string | null;
  phone: string;
  course: string | null;
  branch: string | null;
  enrollment_date: string | null;
  status: string;
}

interface StudentExportPage {
  rows: StudentExportRow[];
  total?: number;
  nextCursor: { createdAt: string | null; id: string } | null;
  error?: string;
}

interface StudentExportOptions {
  courses: { slug: string; name: string; short_name: string | null }[];
  branches: { id: string; name: string }[];
  error?: string;
}

function localDateString(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatDate(value: string | null) {
  if (!value) return "—";
  const d = new Date(`${value}T00:00:00`);
  const day = String(d.getDate()).padStart(2, "0");
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
}

function getEnrollmentDateRange(preset: string, now = new Date()): [string, string] {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  switch (preset) {
    case "this-month":
      return [localDateString(new Date(today.getFullYear(), today.getMonth(), 1)), localDateString(today)];
    case "last-month":
      return [
        localDateString(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
        localDateString(new Date(today.getFullYear(), today.getMonth(), 0)),
      ];
    case "last-30-days":
      return [localDateString(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 29)), localDateString(today)];
    case "last-90-days":
      return [localDateString(new Date(today.getFullYear(), today.getMonth(), today.getDate() - 89)), localDateString(today)];
    case "year-to-date":
      return [localDateString(new Date(today.getFullYear(), 0, 1)), localDateString(today)];
    default:
      return ["", ""];
  }
}

const statusVariant: Record<
  Exclude<Student["status"], null>,
  "default" | "secondary" | "destructive" | "outline"
> = {
  Active: "default",
  Pending: "secondary",
  Inactive: "destructive",
};

export default function AdminStudentsPage() {
  const { toast } = useToast();
  const [students, setStudents] = useState<Student[]>([]);
  const [loading, setLoading] = useState(true);
  const [pageLoading, setPageLoading] = useState<"previous" | "next" | null>(null);
  const [stats, setStats] = useState<Stats[]>([
    { label: "Total Students", value: 0, color: "text-foreground" },
    { label: "Active", value: 0, color: "text-emerald-600 dark:text-emerald-400" },
    { label: "Pending", value: 0, color: "text-amber-600 dark:text-amber-400" },
    { label: "Deactivated", value: 0, color: "text-red-600 dark:text-red-400" },
  ]);
  const [totalCount, setTotalCount] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [addOpen, setAddOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportDialogOpen, setExportDialogOpen] = useState(false);
  const [exportStatus, setExportStatus] = useState("all");
  const [exportCourse, setExportCourse] = useState("");
  const [exportBranch, setExportBranch] = useState("");
  const [exportDatePreset, setExportDatePreset] = useState("any");
  const [exportFromDate, setExportFromDate] = useState("");
  const [exportToDate, setExportToDate] = useState("");
  const [exportOptions, setExportOptions] = useState<StudentExportOptions>({ courses: [], branches: [] });
  const [exportOptionsLoading, setExportOptionsLoading] = useState(false);
  const [exportOptionsLoaded, setExportOptionsLoaded] = useState(false);
  const [exportedCount, setExportedCount] = useState(0);
  const [exportTotal, setExportTotal] = useState<number | null>(null);
  const studentsPerPage = 20;
  const requestId = useRef(0);
  const metadataLoaded = useRef(false);
  const exportController = useRef<AbortController | null>(null);

  const fetchStudents = useCallback(async (page: number) => {
    const activeRequest = ++requestId.current;
    setLoading(true);

    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Your admin session has expired. Please sign in again.");

      const params = new URLSearchParams({
        page: String(page),
      });
      const includeMetadata = !metadataLoaded.current;
      if (includeMetadata) params.set("includeMetadata", "true");

      const response = await fetch(`/api/admin/students/search?${params}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const result = await response.json() as StudentSearchResponse | { error?: string };
      if (!result || typeof result !== "object") {
        throw new Error("Student search returned an invalid response.");
      }
      if (!response.ok) {
        throw new Error(
          "error" in result && typeof result.error === "string" && result.error
            ? result.error
            : "Unable to search students."
        );
      }
      if (
        !("students" in result) ||
        !Array.isArray(result.students) ||
        typeof result.total !== "number" ||
        !Number.isSafeInteger(result.total) ||
        result.total < 0
      ) {
        throw new Error("Student search returned invalid data. Apply the latest sql/supabase.sql and try again.");
      }

      if (activeRequest !== requestId.current) return true;

      if (includeMetadata) {
        const metadataStats = result.stats;
        const metadataCourses = result.courses;
        const validCount = (value: unknown): value is number =>
          typeof value === "number" && Number.isSafeInteger(value) && value >= 0;

        if (
          !metadataStats ||
          !validCount(metadataStats.total) ||
          !validCount(metadataStats.active) ||
          !validCount(metadataStats.pending) ||
          !validCount(metadataStats.deactivated) ||
          !Array.isArray(metadataCourses) ||
          !metadataCourses.every(
            (course) =>
              course !== null &&
              typeof course === "object" &&
              typeof course.slug === "string" &&
              typeof course.name === "string" &&
              (typeof course.short_name === "string" || course.short_name === null)
          )
        ) {
          throw new Error("Student directory returned incomplete summary data. Please refresh and try again.");
        }

        setStats([
          { label: "Total Students", value: metadataStats.total, color: "text-foreground" },
          { label: "Active", value: metadataStats.active, color: "text-emerald-600 dark:text-emerald-400" },
          { label: "Pending", value: metadataStats.pending, color: "text-amber-600 dark:text-amber-400" },
          { label: "Deactivated", value: metadataStats.deactivated, color: "text-red-600 dark:text-red-400" },
        ]);
        metadataLoaded.current = true;
      }

      setStudents(result.students);
      setTotalCount(result.total);
      setLoading(false);
      setPageLoading(null);
      return true;
    } catch (error) {
      console.error("[admin students] search request failed:", error);
      if (activeRequest === requestId.current) {
        setStudents([]);
        setTotalCount(0);
        setLoading(false);
        setPageLoading(null);
        toast(error instanceof Error ? error.message : "Unable to search students.", { variant: "destructive" });
      }
      return false;
    }
  }, [toast]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void fetchStudents(currentPage);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [currentPage, fetchStudents]);

  const totalPages = Math.ceil(totalCount / studentsPerPage);

  async function loadExportOptions() {
    if (exportOptionsLoading || exportOptionsLoaded) return;

    setExportOptionsLoading(true);
    try {
      const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
      if (sessionError) throw sessionError;
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Your admin session has expired. Please sign in again.");

      const response = await fetch("/api/admin/students/export?includeOptions=true", {
        headers: { Authorization: `Bearer ${token}` },
        cache: "no-store",
      });
      const result = await response.json() as StudentExportOptions;
      if (!response.ok) throw new Error(result.error ?? "Unable to load export filters.");
      if (!Array.isArray(result.courses) || !Array.isArray(result.branches)) {
        throw new Error("Export filters returned incomplete data.");
      }

      setExportOptions(result);
      setExportOptionsLoaded(true);
    } catch (error) {
      console.error("[admin students] export filter lookup failed:", error);
      toast(error instanceof Error ? error.message : "Unable to load export filters.", { variant: "destructive" });
    } finally {
      setExportOptionsLoading(false);
    }
  }

  async function handleExport() {
    if (exporting) return;
    if (!exportOptionsLoaded) {
      toast("Wait for the export filters to load, then try again.", { variant: "warning" });
      return;
    }
    if (exportFromDate && exportToDate && exportFromDate > exportToDate) {
      toast("The start date must be on or before the end date.", { variant: "destructive" });
      return;
    }

    setExporting(true);
    setExportedCount(0);
    setExportTotal(null);
    const controller = new AbortController();
    exportController.current = controller;
    const csvLines = [
      ["Student ID", "Name", "Email", "Phone", "Course", "Branch", "Enrollment Date", "Status"]
        .map((value) => `"${value}"`)
        .join(","),
    ];
    let cursor: StudentExportPage["nextCursor"] = null;
    let pageCount = 0;
    let processedCount = 0;
    let expectedTotal: number | null = null;
    const seenCursors = new Set<string>();
    const csvCell = (value: unknown) => {
      const text = String(value ?? "");
      const safeText = /^[=+@-]/.test(text) ? `'${text}` : text;
      return `"${safeText.replace(/"/g, '""')}"`;
    };

    try {
      while (true) {
        const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
        if (sessionError) throw sessionError;
        const token = sessionData.session?.access_token;
        if (!token) throw new Error("Your admin session has expired. Please sign in again.");

        const params = new URLSearchParams({
          status: exportStatus,
          course: exportCourse,
          branch: exportBranch,
          includeTotal: String(pageCount === 0),
        });
        if (exportFromDate) params.set("from", exportFromDate);
        if (exportToDate) params.set("to", exportToDate);
        if (cursor) {
          params.set("cursorCreatedAt", cursor.createdAt ?? "null");
          params.set("cursorId", cursor.id);
        }

        const response = await fetch(`/api/admin/students/export?${params}`, {
          headers: { Authorization: `Bearer ${token}` },
          cache: "no-store",
          signal: controller.signal,
        });
        const result = await response.json() as StudentExportPage;
        if (!response.ok) {
          throw new Error(result.error ?? "Unable to export student records.");
        }
        if (!Array.isArray(result.rows) || (pageCount === 0 && typeof result.total !== "number")) {
          throw new Error("Student export returned incomplete data. No file was downloaded.");
        }

        if (pageCount === 0) {
          expectedTotal = result.total ?? 0;
          setExportTotal(expectedTotal);
        }

        for (const row of result.rows) {
          csvLines.push([
            row.id,
            row.full_name,
            row.email,
            row.phone,
            row.course,
            row.branch,
            row.enrollment_date,
            row.status,
          ].map(csvCell).join(","));
        }

        pageCount += 1;
        processedCount += result.rows.length;
        setExportedCount((count) => count + result.rows.length);

        if (!result.nextCursor) break;
        const cursorKey = `${result.nextCursor.createdAt ?? "null"}::${result.nextCursor.id}`;
        if (seenCursors.has(cursorKey)) {
          throw new Error("Student export pagination stopped making progress. No file was downloaded.");
        }
        seenCursors.add(cursorKey);
        cursor = result.nextCursor;
      }

      if (expectedTotal !== null && processedCount !== expectedTotal) {
        throw new Error("Student records changed during export. No file was downloaded; please run the export again.");
      }

      if (processedCount === 0) {
        toast("No students match the selected export filters.", { variant: "warning" });
        return;
      }

      const csv = `\ufeff${csvLines.join("\r\n")}`;
      const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
      const anchor = document.createElement("a");
      anchor.href = url;
      const dateRange = exportFromDate || exportToDate
        ? `-${exportFromDate || "start"}-to-${exportToDate || "today"}`
        : "";
      anchor.download = `students-${exportStatus.toLowerCase()}${dateRange}-${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast(`Downloaded ${processedCount.toLocaleString()} student records.`, { variant: "success" });
      setExportDialogOpen(false);
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") {
        toast("Student export cancelled. No file was downloaded.", { variant: "warning" });
      } else {
        console.error("[admin students] export failed:", error);
        toast(error instanceof Error ? error.message : "Unable to export student records.", { variant: "destructive" });
      }
    } finally {
      exportController.current = null;
      setExporting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Page Header */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-3xl font-bold tracking-tight">Students</h1>
          <p className="text-muted-foreground">Manage all student records</p>
        </div>
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <Button onClick={() => setAddOpen(true)} className="w-full sm:w-auto">
            <Plus className="mr-2 size-4" />  
            Register Student
          </Button>
          <Link
            href="/admin/student/old-students"
            className="flex items-center gap-2 w-full sm:w-auto"
          >
            <Button variant="outline" className="w-full">
              Old Students
            </Button>
          </Link>
        </div>
      </div>

      {/* Summary Stats */}
      <div className="grid gap-2 grid-cols-2 lg:grid-cols-4">
        {stats.map((stat) => (
          <Card key={stat.label}>
            <CardContent className="flex items-center justify-between">
              <p className="text-[11px] text-muted-foreground truncate">{stat.label}</p>
              <p className={cn("text-sm font-bold shrink-0", stat.color)}>
                {typeof stat.value === "number" && Number.isFinite(stat.value)
                  ? stat.value.toLocaleString()
                  : "—"}
              </p>
            </CardContent>
          </Card>
        ))}
      </div>

      <Tabs defaultValue="registered" className="w-full">
        <TabsList className="grid w-full grid-cols-3 sm:w-fit">
          <TabsTrigger value="registered">Registered students</TabsTrigger>
          <TabsTrigger value="deactivated">Deactivated</TabsTrigger>
          <TabsTrigger value="legacy">CSV imports</TabsTrigger>
        </TabsList>
        <TabsContent value="registered">
      {/* Toolbar */}
      <Card>
        <CardHeader>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                Student Directory
              </CardTitle>
              <CardDescription>
                {totalCount > 0
                  ? `Showing ${(currentPage - 1) * studentsPerPage + 1}–${Math.min(currentPage * studentsPerPage, totalCount)} of ${totalCount.toLocaleString()} registered students`
                  : "No registered students"}
              </CardDescription>
            </div>
            <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row sm:items-center">
              <form
                action="/admin/student/search"
                method="get"
                role="search"
                className="flex w-full gap-2 sm:w-80 lg:w-[26rem]"
              >
                <div className="relative min-w-0 flex-1">
                  <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    name="search"
                    aria-label="Search students"
                    placeholder="Search by name or mobile number"
                    minLength={3}
                    maxLength={80}
                    required
                    className="h-11 w-full rounded-xl pl-9 pr-10"
                  />
                </div>
                <Button type="submit" variant="outline" className="h-11">
                  Search
                </Button>
              </form>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={() => setExportDialogOpen(true)} disabled={exporting} className="flex-1 sm:flex-none">
                  <Download className="h-4 w-4" />
                  <span>Export</span>
                </Button>
              </div>
            </div>
          </div>
        </CardHeader>

        {/* Students Table */}
        <CardContent>
          <Table aria-busy={loading}>
            <TableHeader>
              <TableRow>
                <TableHead>Student ID</TableHead>
                <TableHead>Name</TableHead>
                <TableHead className="hidden md:table-cell">Course</TableHead>
                <TableHead className="hidden sm:table-cell">Phone</TableHead>
                <TableHead className="hidden lg:table-cell">
                  Enrollment Date
                </TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-10"></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {loading && (
                <TableRow>
                  <TableCell colSpan={7}>
                    <LoadingIndicator label="Loading students..." className="justify-center py-2" />
                  </TableCell>
                </TableRow>
              )}
              {loading ? Array.from({ length: studentsPerPage }, (_, rowIndex) => (
                <TableRow key={`student-skeleton-${rowIndex}`} aria-hidden="true">
                  <TableCell><div className="h-4 w-20 animate-pulse rounded bg-muted" /></TableCell>
                  <TableCell>
                    <div className="flex items-center gap-3">
                      <div className="size-8 shrink-0 animate-pulse rounded-full bg-muted" />
                      <div className="space-y-2">
                        <div className="h-4 w-32 animate-pulse rounded bg-muted" />
                        <div className="h-3 w-20 animate-pulse rounded bg-muted sm:hidden" />
                      </div>
                    </div>
                  </TableCell>
                  <TableCell className="hidden md:table-cell"><div className="h-4 w-28 animate-pulse rounded bg-muted" /></TableCell>
                  <TableCell className="hidden sm:table-cell"><div className="h-4 w-24 animate-pulse rounded bg-muted" /></TableCell>
                  <TableCell className="hidden lg:table-cell"><div className="h-4 w-24 animate-pulse rounded bg-muted" /></TableCell>
                  <TableCell><div className="h-6 w-16 animate-pulse rounded-full bg-muted" /></TableCell>
                  <TableCell><div className="ml-auto size-8 animate-pulse rounded bg-muted" /></TableCell>
                </TableRow>
              )) : students.map((student) => (
                <TableRow key={student.id} className="cursor-pointer hover:bg-muted/50">
                  <TableCell className="font-mono text-xs">
                    <Link href={`/admin/student/${student.id}/profile`} className="block">
                      {student.id}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Link href={`/admin/student/${student.id}/profile`} className="flex items-center gap-3">
                      <div className="flex h-8 w-8 items-center justify-center rounded-full bg-muted text-xs font-medium">
                        {student.name
                          .split(" ")
                          .map((n) => n[0])
                          .join("")}
                      </div>
                      <div>
                        <p className="font-medium">{student.name}</p>
                        <div className="flex items-center gap-1 text-xs text-muted-foreground sm:hidden">
                          <Phone className="h-3 w-3" />
                          {student.phone}
                        </div>
                      </div>
                    </Link>
                  </TableCell>
                  <TableCell className="hidden md:table-cell text-muted-foreground">
                    <Link href={`/admin/student/${student.id}/profile`} className="block">
                      {student.course}
                    </Link>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell">
                    <div className="flex items-center gap-1.5 text-muted-foreground">
                      <Phone className="h-3.5 w-3.5" />
                      {student.phone}
                    </div>
                  </TableCell>
                  <TableCell className="hidden lg:table-cell text-muted-foreground">
                    <Link href={`/admin/student/${student.id}/profile`} className="block">
                      {formatDate(student.enrollmentDate)}
                    </Link>
                  </TableCell>
                  <TableCell>
                    <Badge variant={student.status ? statusVariant[student.status] : "outline"}>
                      {student.status ?? "Not set"}
                    </Badge>
                  </TableCell>
                  <TableCell>
                    <Link href={`/admin/student/${student.id}/profile`}>
                      <Button variant="ghost" size="icon-sm">
                        <ArrowRight className="h-4 w-4" />
                      </Button>
                    </Link>
                  </TableCell>
                </TableRow>
              ))}
              {!loading && students.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="h-24 text-center">
                    <p className="text-muted-foreground">
                      No registered students found.
                    </p>
                  </TableCell>
                </TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>

        {/* Pagination */}
        <CardFooter className="flex items-center justify-between">
          <p className="text-sm text-muted-foreground">
            Page {currentPage} of {totalPages || 1}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                setLoading(true);
                setPageLoading("previous");
                setCurrentPage((p) => Math.max(1, p - 1));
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
                setLoading(true);
                setPageLoading("next");
                setCurrentPage((p) => Math.min(totalPages, p + 1));
              }}
              disabled={currentPage === totalPages || totalPages === 0 || loading || pageLoading !== null}
            >
              Next
              <span className="inline-flex size-4 items-center justify-center" aria-hidden="true">
                {pageLoading === "next"
                  ? <Loader2 className="size-4 animate-spin" />
                  : <ChevronRight className="size-4" />}
              </span>
            </Button>
          </div>
        </CardFooter>
      </Card>
        </TabsContent>
        <TabsContent value="deactivated">
          <DeactivatedStudentsTable />
        </TabsContent>
        <TabsContent value="legacy">
          <LegacyStudentsTable />
        </TabsContent>
      </Tabs>
      <Dialog
        open={exportDialogOpen}
        onOpenChange={(open) => {
          if (!exporting) setExportDialogOpen(open);
          if (open) void loadExportOptions();
        }}
      >
        <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Export student records</DialogTitle>
            <DialogDescription>
              Choose which registered students to include. The export is downloaded only after all pages are retrieved successfully.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="student-export-status">Student status</Label>
              <select
                id="student-export-status"
                value={exportStatus}
                onChange={(event) => setExportStatus(event.target.value)}
                disabled={exporting}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="all">All statuses (Active, Pending, Deactivated)</option>
                <option value="Active">Active</option>
                <option value="Pending">Pending</option>
                <option value="Inactive">Deactivated</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="student-export-date-preset">Enrollment date range</Label>
              <select
                id="student-export-date-preset"
                value={exportDatePreset}
                onChange={(event) => {
                  const preset = event.target.value;
                  setExportDatePreset(preset);
                  if (preset !== "custom") {
                    const [from, to] = getEnrollmentDateRange(preset);
                    setExportFromDate(from);
                    setExportToDate(to);
                  }
                }}
                disabled={exporting}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="any">Any time</option>
                <option value="this-month">This month</option>
                <option value="last-month">Last month</option>
                <option value="last-30-days">Last 30 days</option>
                <option value="last-90-days">Last 90 days</option>
                <option value="year-to-date">Year to date</option>
                <option value="custom">Custom range</option>
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="student-export-course">Course</Label>
              <select
                id="student-export-course"
                value={exportCourse}
                onChange={(event) => setExportCourse(event.target.value)}
                disabled={exporting || exportOptionsLoading || !exportOptionsLoaded}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">All courses</option>
                {exportOptions.courses.map((course) => (
                  <option key={course.slug} value={course.slug}>
                    {course.short_name || course.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="student-export-branch">Branch</Label>
              <select
                id="student-export-branch"
                value={exportBranch}
                onChange={(event) => setExportBranch(event.target.value)}
                disabled={exporting || exportOptionsLoading || !exportOptionsLoaded}
                className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="">All branches</option>
                {exportOptions.branches.map((branch) => (
                  <option key={branch.id} value={branch.id}>{branch.name}</option>
                ))}
              </select>
            </div>
            <div className="space-y-2">
              <Label htmlFor="student-export-from">Enrollment date from</Label>
              <Input
                id="student-export-from"
                type="date"
                value={exportFromDate}
                onChange={(event) => {
                  setExportDatePreset("custom");
                  setExportFromDate(event.target.value);
                }}
                disabled={exporting}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="student-export-to">Enrollment date to</Label>
              <Input
                id="student-export-to"
                type="date"
                value={exportToDate}
                onChange={(event) => {
                  setExportDatePreset("custom");
                  setExportToDate(event.target.value);
                }}
                disabled={exporting}
              />
            </div>
          </div>
          {exportOptionsLoading && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
              <Loader2 className="size-4 animate-spin" />
              Loading course and branch filters...
            </p>
          )}
          {!exportOptionsLoading && !exportOptionsLoaded && (
            <Button type="button" variant="outline" onClick={() => void loadExportOptions()}>
              Retry loading filters
            </Button>
          )}
          {exporting && (
            <div className="space-y-2" aria-live="polite">
              <div className="flex justify-between text-sm">
                <span>Exporting students...</span>
                <span>
                  {exportTotal === null
                    ? `${exportedCount.toLocaleString()} retrieved`
                    : `${exportedCount.toLocaleString()} of ${exportTotal.toLocaleString()}`}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Student export progress"
                aria-valuemin={0}
                aria-valuemax={exportTotal ?? 100}
                aria-valuenow={exportedCount}
                className="h-2 overflow-hidden rounded-full bg-muted"
              >
                <div
                  className="h-full bg-primary transition-[width]"
                  style={{
                    width: `${exportTotal === null
                      ? 8
                      : exportTotal === 0
                        ? 100
                        : Math.min(100, (exportedCount / exportTotal) * 100)}%`,
                  }}
                />
              </div>
            </div>
          )}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => exportController.current?.abort()}
              disabled={!exporting}
            >
              Cancel export
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => setExportDialogOpen(false)}
              disabled={exporting}
            >
              Close
            </Button>
            <Button
              type="button"
              onClick={handleExport}
              disabled={exporting || exportOptionsLoading || !exportOptionsLoaded || Boolean(exportFromDate && exportToDate && exportFromDate > exportToDate)}
            >
              {exporting ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />}
              {exporting ? "Exporting..." : "Download CSV"}
            </Button>
          </DialogFooter>
          {exportFromDate && exportToDate && exportFromDate > exportToDate && (
            <p role="alert" className="text-sm text-destructive">
              The start date must be on or before the end date.
            </p>
          )}
        </DialogContent>
      </Dialog>
      <AddStudentSheet
        open={addOpen}
        onOpenChange={setAddOpen}
        onSuccess={() => {
          metadataLoaded.current = false;
          if (currentPage === 1) {
            void fetchStudents(1);
          } else {
            setCurrentPage(1);
          }
        }}
      />
    </div>
  );
}
