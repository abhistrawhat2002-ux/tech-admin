import Link from "next/link"
import { ArrowLeft } from "lucide-react"
import { buttonVariants } from "@/components/ui/button"
import { LegacyStudentsTable } from "@/components/admin/legacy-students-table"

type SearchParams = Promise<{
  search?: string | string[]
  page?: string | string[]
}>

export default async function ImportedStudentSearchPage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  const params = await searchParams
  const rawSearch = Array.isArray(params.search) ? params.search[0] ?? "" : params.search ?? ""
  const rawPage = Array.isArray(params.page) ? params.page[0] ?? "1" : params.page ?? "1"
  const search = rawSearch.trim().slice(0, 80).replace(/[^\p{L}\p{M}\p{N}\s.'+-]/gu, "")
  const parsedPage = /^\d+$/.test(rawPage) ? Number(rawPage) : 1
  const page = Number.isSafeInteger(parsedPage) && parsedPage >= 1 && parsedPage <= 100_000
    ? parsedPage
    : 1

  return (
    <div className="space-y-4">
      <Link
        href="/admin/student"
        className={buttonVariants({ variant: "ghost", size: "sm" })}
      >
        <ArrowLeft className="size-4" />
        Student directory
      </Link>
      <LegacyStudentsTable
        key={`${search}:${page}`}
        searchTerm={search}
        initialPage={page}
        searchResultsPage
      />
    </div>
  )
}
