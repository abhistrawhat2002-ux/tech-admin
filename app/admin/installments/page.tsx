import { redirect } from "next/navigation"

export default function LegacyInstallmentsPage() {
  redirect("/admin/payments")
}
