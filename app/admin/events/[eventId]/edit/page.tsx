import { EventEditorForm } from "@/components/admin/event-editor-form"

export default async function EditEventPage({
  params,
}: {
  params: Promise<{ eventId: string }>
}) {
  const { eventId } = await params
  return <EventEditorForm eventId={eventId} />
}
