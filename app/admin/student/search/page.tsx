import StudentSearchResults from "./student-search-results"

type SearchParams = Promise<{
  search?: string | string[]
  page?: string | string[]
}>

export default async function StudentSearchPage({
  searchParams,
}: {
  searchParams: SearchParams
}) {
  const params = await searchParams
  const rawSearch = Array.isArray(params.search) ? params.search[0] ?? "" : params.search ?? ""
  const rawPage = Array.isArray(params.page) ? params.page[0] ?? "1" : params.page ?? "1"
  const search = rawSearch.trim().slice(0, 80).replace(/[^\p{L}\p{M}\p{N}\s.'-]/gu, "")
  const parsedPage = /^\d+$/.test(rawPage) ? Number(rawPage) : 1
  const page = Number.isSafeInteger(parsedPage) && parsedPage >= 1 && parsedPage <= 50_000
    ? parsedPage
    : 1

  return <StudentSearchResults search={search} page={page} />
}
