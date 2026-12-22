import type {
  AdminEvent,
  EventDisplayDetails,
  EventInfoIconName,
} from "@/lib/event-management"

const EVENT_INFO_ICONS = new Set<EventInfoIconName>([
  "calendar",
  "document",
  "presentation",
  "code",
  "debug",
  "terminal",
  "trophy",
  "brain",
  "timer",
  "shield",
  "target",
  "idea",
  "checklist",
  "info",
  "people",
])

function readText(value: unknown, maxLength: number) {
  return typeof value === "string" && value.length <= maxLength ? value.trim() : null
}

export function defaultEventDisplayDetails(event: Pick<
  AdminEvent,
  "title" | "category" | "description" | "eventDate" | "venue"
>): EventDisplayDetails {
  return {
    focus: event.category,
    bring: `${event.eventDate} · ${event.venue}`,
    overviewTitle: `About ${event.title}`,
    overview: event.description,
    sections: [],
  }
}

export function parseEventDisplayDetails(value: unknown): EventDisplayDetails | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const details = value as Record<string, unknown>
  const focus = readText(details.focus, 300)
  const bring = readText(details.bring, 300)
  const overviewTitle = readText(details.overviewTitle, 160)
  const overview = readText(details.overview, 3000)
  const sections = details.sections
  if (
    focus === null ||
    bring === null ||
    overviewTitle === null ||
    overview === null ||
    !Array.isArray(sections) ||
    sections.length > 8
  ) {
    return null
  }

  const parsedSections: EventDisplayDetails["sections"] = []
  for (const section of sections) {
    if (!section || typeof section !== "object" || Array.isArray(section)) return null
    const item = section as Record<string, unknown>
    const icon = item.icon
    const label = readText(item.label, 80)
    const title = readText(item.title, 160)
    const description = readText(item.description, 1000)
    const rawItems = item.items
    if (
      typeof icon !== "string" ||
      !EVENT_INFO_ICONS.has(icon as EventInfoIconName) ||
      label === null ||
      title === null ||
      description === null ||
      !Array.isArray(rawItems) ||
      rawItems.length > 20
    ) {
      return null
    }

    const items: string[] = []
    for (const rawItem of rawItems) {
      const text = readText(rawItem, 300)
      if (!text) return null
      items.push(text)
    }
    parsedSections.push({
      icon: icon as EventInfoIconName,
      label,
      title,
      description,
      items,
    })
  }

  return { focus, bring, overviewTitle, overview, sections: parsedSections }
}
