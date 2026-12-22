"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { usePathname } from "next/navigation"
import {
  Building2,
  BookOpen,
  CalendarDays,
  ChartNoAxesCombined,
  CreditCard,
  LayoutDashboard,
  Moon,
  Sun,
  Trophy,
  UserRound,
  UsersRound,
} from "lucide-react"
import { AuthGuard } from "@/components/auth/auth-guard"
import { SignOutButton } from "@/components/auth/sign-out-button"
import { useTheme } from "@/components/theme-provider"
import { cn } from "@/lib/utils"

const navigationLinks = [
  { label: "Overview", href: "/admin/dashboard", icon: LayoutDashboard },
  { label: "Events", href: "/admin/events", icon: CalendarDays },
  { label: "Registrations", href: "/admin/registrations", icon: UsersRound },
  { label: "Users", href: "/admin/users", icon: UserRound },
  { label: "Payments", href: "/admin/payments", icon: CreditCard },
  { label: "Departments", href: "/admin/departments", icon: Building2 },
  { label: "Courses", href: "/admin/courses", icon: BookOpen },
  { label: "Analytics", href: "/admin/analytics", icon: ChartNoAxesCombined },
  { label: "Winners", href: "/admin/winners", icon: Trophy },
]

function ThemeToggle({ compact = false }: { compact?: boolean }) {
  const { theme, setTheme } = useTheme()
  const [mounted, setMounted] = useState(false)
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMounted(true), [])

  const label = mounted && theme === "dark" ? "Light Mode" : "Dark Mode"

  return (
    <button
      type="button"
      onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
      aria-label={compact ? label : undefined}
      className={cn(
        "flex items-center gap-2.5 rounded-lg text-sm font-medium text-muted-foreground hover:bg-muted hover:text-foreground",
        compact ? "size-9 justify-center" : "w-full px-3 py-2"
      )}
    >
      {mounted && theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
      <span className={compact ? "sr-only" : undefined}>{label}</span>
    </button>
  )
}

function Brand() {
  return (
    <Link href="/admin/dashboard" className="flex items-center gap-2">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-[10px] font-extrabold text-primary-foreground">EO</span>
      <span className="text-sm font-bold text-foreground">EventDesk</span>
    </Link>
  )
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const mainRef = useRef<HTMLElement>(null)

  useEffect(() => {
    if (mainRef.current) mainRef.current.scrollTop = 0
  }, [pathname])

  return (
    <AuthGuard role="admin">
      <div className="flex min-h-screen bg-background lg:h-screen lg:overflow-hidden">
          <aside className="hidden h-screen w-64 shrink-0 flex-col border-r border-border bg-card lg:flex">
            <div className="flex h-14 items-center border-b border-border px-4">
              <Brand />
            </div>
            <nav aria-label="Organizer navigation" className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
              {navigationLinks.map((link) => {
                const active = pathname === link.href || pathname.startsWith(`${link.href}/`)
                return (
                  <Link
                    key={link.href}
                    href={link.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium",
                      active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                    )}
                  >
                    <link.icon className="size-4" />
                    {link.label}
                  </Link>
                )
              })}
            </nav>
            <div className="space-y-1 border-t border-border p-3">
              <ThemeToggle />
              <SignOutButton role="admin" />
            </div>
          </aside>

          <div className="flex min-w-0 flex-1 flex-col">
            <header className="border-b border-border bg-card px-4 py-3 lg:hidden">
              <div className="flex items-center justify-between gap-3">
                <Brand />
                <div className="flex items-center gap-1">
                  <ThemeToggle compact />
                  <SignOutButton role="admin" className="w-auto px-2" />
                </div>
              </div>
              <nav aria-label="Organizer navigation" className="-mx-4 mt-3 flex gap-1 overflow-x-auto border-t border-border px-3 pt-2">
                {navigationLinks.map((link) => {
                  const active = pathname === link.href || pathname.startsWith(`${link.href}/`)
                  return (
                    <Link
                      key={link.href}
                      href={link.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium",
                        active ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-muted hover:text-foreground"
                      )}
                    >
                      <link.icon className="size-4" />
                      {link.label}
                    </Link>
                  )
                })}
              </nav>
            </header>

            <main ref={mainRef} className="min-h-0 flex-1 p-4 sm:p-6 lg:overflow-y-auto">
              <div className="mx-auto max-w-7xl">{children}</div>
            </main>
          </div>
        </div>
    </AuthGuard>
  )
}
