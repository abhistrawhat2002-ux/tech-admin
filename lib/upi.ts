/**
 * The institute's UPI details, in one place.
 *
 * Every payment surface reads the payee details from the public environment.
 *
 * NEXT_PUBLIC_ is deliberate: these are inlined at build time so the values are
 * readable in a client component without a server round trip. Neither value is
 * a secret — a UPI ID has to be printed on a QR code for anyone to scan it.
 */

/**
 * The payment account and payee name must be configured for each deployment.
 */
export const UPI_ID = (process.env.NEXT_PUBLIC_UPI_ID || "").trim()

export const UPI_PAYEE_NAME =
  (process.env.NEXT_PUBLIC_UPI_NAME || "").trim()

/**
 * The number as a 10-digit mobile, for the `tel:` link and the copy button.
 *
 * A UPI ID is normally `someone@bank`; this one is a bare mobile number, so
 * there is nothing to strip. Guarded anyway rather than assumed, because a
 * malformed `tel:` href is a dead link on a phone and a pasted string that
 * cannot be dialled — the two things a student standing at the counter needs.
 */
export const UPI_CONTACT_NUMBER = /\d{10}$/.test(UPI_ID) ? UPI_ID : ""

/**
 * Builds a `upi://` URI for a UPI app to open.
 *
 * The payee name is percent-encoded with `encodeURIComponent`, which turns a
 * space into `%20`. Building this by hand rather than with `URLSearchParams`
 * because that encodes a space as `+`, and a `+` in the payee name is read
 * literally by some UPI apps — the QR then scans and the app still shows a
 * garbled payee.
 *
 * `amount` is omitted rather than sent as zero when it is unknown: a QR
 * pre-filled with `am=0.00` opens a payment that is already wrong, and the
 * student is better off typing the figure. Two decimal places, because the UPI
 * spec expects them and a whole-number amount is what the registration form
 * used to send.
 */
export function buildUpiUri(amount?: number | null, note?: string | null): string {
  if (!UPI_ID || !UPI_PAYEE_NAME) {
    throw new Error("UPI payments are not configured. Set NEXT_PUBLIC_UPI_ID and NEXT_PUBLIC_UPI_NAME.")
  }

  const parts = [
    `pa=${encodeURIComponent(UPI_ID)}`,
    `pn=${encodeURIComponent(UPI_PAYEE_NAME)}`,
    "cu=INR",
  ]

  if (typeof amount === "number" && Number.isFinite(amount) && amount > 0) {
    parts.push(`am=${amount.toFixed(2)}`)
  }
  if (note?.trim()) {
    parts.push(`tn=${encodeURIComponent(note.trim().slice(0, 80))}`)
  }

  return `upi://pay?${parts.join("&")}`
}
