# EventDesk Agent Context

This is the organizer dashboard for managing college events. The companion
`tech-main` application is the participant-facing site; both apps connect
directly to the same Supabase project.

## Current implementation

- Next.js App Router, TypeScript, Tailwind CSS, and Supabase Auth for organizer
  sign-in. Admin APIs authenticate the bearer token and verify the admin role
  server-side; the Supabase secret key is used only on the server.
- Admin routes live under `app/admin`. Event creation and editing use dedicated
  pages at `/admin/events/new` and `/admin/events/[eventId]/edit`.
- Departments, academic courses, events, registrations, payments, and winners
  use the event tables through server-side admin APIs.
- The public site reads published event details from a safe Supabase RPC and
  active academic courses through RLS. Draft events and unpublished winners
  are not exposed to participants.
- Organizer-managed event detail-page content is stored in
  `events.display_details` and returned by `get_public_event_catalog()`. Both
  are part of the consolidated `sql/supabase.sql`.
- Public event registrations create one registration per participant or team.
  Team metadata and member details are stored with the registration and appear
  in the admin registration list. Participants must authenticate; RLS binds
  registrations and payment history to their Supabase user. Database triggers
  enforce event format, publication, deadlines, and capacity.
- Admins can create registrations manually, review payment history with
  pagination/search/filters and CSV export, and manually record payment
  verification. Registration creation creates a corresponding payment record
  in the database.
- The payment screen can display a UPI QR from `NEXT_PUBLIC_UPI_ID` and
  `NEXT_PUBLIC_UPI_NAME`. These are public payment details, not secrets.
- Winners can be chosen from eligible paid registrations, saved as drafts, and
  published from the admin dashboard.
- Overview now loads event and registration totals and recent records from the
  Supabase-backed admin APIs. Analytics is intentionally an unavailable state
  until database-side aggregate queries are implemented; it does not show
  sample values.
- The legacy student portal and institution-specific routes are still present
  in the codebase and are not part of the event-management workflow.
- Dark mode uses black surfaces with blue primary and chart accents.

## Data and integration boundary

- `sql/supabase.sql` contains the schema, migrations, RLS policies, and
  supporting constraints/triggers. `sql/seed-events.sql` is separate and
  inserts starter event drafts using the stable IDs from the participant event
  catalog. These scripts have not been run against the live Supabase project,
  so database behavior and
  embedded PostgREST relationship shapes have not been integration-tested.
- Payment status is confirmed manually by an admin. There is no payment
  provider order creation, signature-verified webhook, automatic QR expiry,
  late-payment reconciliation, or real-time payment status update.
- Participants can submit manual UPI transaction references during event registration;
  a restricted database function only permits updates to their own pending
  payment. The admin portal continues to verify payments.
- Configure `NEXT_PUBLIC_SUPABASE_URL` and
  `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in both apps for the same project.
  `tech-main` does not call this application's HTTP APIs, and this app does
  not need to run for participant reads or registration submissions.
- Payment-provider order creation, signature-verified webhooks, automatic QR
  expiry, late-payment reconciliation, and real-time payment status updates
  remain out of scope.
- Keep all Supabase secret keys server-only. The browser uses the configured
  publishable key.

## Development

- Run `npm run lint` for ESLint.
- Run `npm run build` for the production build and Next.js type validation.
- Read the installed Next.js guides in `node_modules/next/dist/docs/` before
  changing routing, rendering, or data APIs.
