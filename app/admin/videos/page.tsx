import { redirect } from "next/navigation"

export default function LegacyVideosPage() {
  redirect("/admin/events")
}
