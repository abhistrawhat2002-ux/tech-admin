"use client"

import { useCallback, useEffect, useState } from "react"
import { supabase } from "@/lib/supabase"

type AdminApiPayload = { error?: string }

export class AdminApiError extends Error {
  constructor(message: string) {
    super(message)
    this.name = "AdminApiError"
  }
}

export async function adminApiFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const { data, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) {
    throw new AdminApiError("Could not verify your admin session. Please try again.")
  }
  const token = data.session?.access_token
  if (!token) throw new AdminApiError("Your admin session has expired. Sign in again.")

  const headers = new Headers(init.headers)
  headers.set("Authorization", `Bearer ${token}`)
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json")
  }

  const response = await fetch(url, {
    ...init,
    headers,
    cache: "no-store",
  })

  let payload: unknown
  try {
    payload = await response.json()
  } catch {
    throw new AdminApiError("The server returned an invalid response.")
  }

  if (!response.ok) {
    const message =
      payload && typeof payload === "object" && "error" in payload &&
      typeof (payload as AdminApiPayload).error === "string"
        ? (payload as AdminApiPayload).error!
        : "The request could not be completed."
    throw new AdminApiError(message)
  }

  return payload as T
}

export async function adminApiDownload(url: string, filename: string): Promise<void> {
  const { data, error: sessionError } = await supabase.auth.getSession()
  if (sessionError) throw new AdminApiError("Could not verify your admin session. Please try again.")
  const token = data.session?.access_token
  if (!token) throw new AdminApiError("Your admin session has expired. Sign in again.")

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    cache: "no-store",
  })
  if (!response.ok) {
    let message = "Could not export payment history."
    try {
      const payload: unknown = await response.json()
      if (payload && typeof payload === "object" && "error" in payload && typeof payload.error === "string") {
        message = payload.error
      }
    } catch {
      throw new AdminApiError("The server returned an invalid export response.")
    }
    throw new AdminApiError(message)
  }

  const blob = await response.blob()
  const objectUrl = URL.createObjectURL(blob)
  const link = document.createElement("a")
  link.href = objectUrl
  link.download = filename
  document.body.append(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(objectUrl)
}

export function useAdminApi<T>(url: string) {
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState<{
    url: string
    loading: boolean
    data: T | null
    error: string | null
  }>({ url, loading: true, data: null, error: null })

  useEffect(() => {
    let active = true
    adminApiFetch<T>(url)
      .then((data) => {
        if (active) setState({ url, loading: false, data, error: null })
      })
      .catch((error: unknown) => {
        if (active) {
          setState({
            url,
            loading: false,
            data: null,
            error: error instanceof Error ? error.message : "Unable to load this data.",
          })
        }
      })

    return () => {
      active = false
    }
  }, [url, revision])

  const refresh = useCallback(() => setRevision((current) => current + 1), [])
  const isCurrent = state.url === url

  return {
    data: isCurrent ? state.data : null,
    loading: !isCurrent || state.loading,
    error: isCurrent ? state.error : null,
    refresh,
  }
}
