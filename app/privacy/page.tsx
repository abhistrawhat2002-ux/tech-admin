import { redirect } from "next/navigation"

export default function PrivacyPage() {
  redirect("/auth/admin/login")
}
