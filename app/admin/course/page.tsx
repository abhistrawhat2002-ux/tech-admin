import { redirect } from "next/navigation"

export default function LegacyCoursePage() {
  redirect("/admin/events")
}
