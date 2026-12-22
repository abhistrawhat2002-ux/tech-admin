import { redirect } from "next/navigation"

export default function LegacyUserAuthLayout() {
  redirect("/auth/admin/login")
}
