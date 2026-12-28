/** Input validation helpers. The database enforces the real rules (RLS, constraints); these give friendly messages. */

export class FieldError extends Error {}

export function str(form: FormData, key: string, maxLength = 500): string | null {
  const value = form.get(key);
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > maxLength) throw new FieldError(`Too long (max ${maxLength} characters)`);
  return trimmed;
}

export function requiredStr(form: FormData, key: string, label: string, maxLength = 200): string {
  const value = str(form, key, maxLength);
  if (!value) throw new FieldError(`${label} is required`);
  return value;
}

export function isoDate(form: FormData, key: string): string | null {
  const value = str(form, key, 10);
  if (!value) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new FieldError("Invalid date");
  return value;
}

export function uuid(form: FormData, key: string): string | null {
  const value = str(form, key, 36);
  if (!value) return null;
  if (!/^[0-9a-f-]{36}$/i.test(value)) throw new FieldError("Invalid selection");
  return value;
}

type DbError = { message: string; code?: string; details?: string | null; hint?: string | null };

/** Plain-English messages for database errors — the raw database text is never shown to people. */
export function friendlyError(err: DbError): string {
  const code = err.code ?? "";
  const msg = err.message ?? "";
  // Our own checks in the database (RAISE EXCEPTION '…') are already written for people.
  if (code === "P0001" && !looksTechnical(msg)) return msg;
  if (code === "42501" || /row-level security|permission denied/i.test(msg)) return "You're not allowed to make that change.";
  if (code === "23505" || /duplicate key/i.test(msg)) return "That's already there.";
  if (code === "23503" || /foreign key/i.test(msg)) return "Something it depends on no longer exists — refresh and try again.";
  if (code === "23514" || code === "22P02" || code === "22007" || code === "22008" || /check constraint|invalid input/i.test(msg)) return "Some of the details aren't valid — check them and try again.";
  if (code === "23502") return "Something required is missing.";
  if (code === "PGRST116") return "Couldn't find that — it may have been deleted.";
  if (code.startsWith("PGRST3") || /jwt|token/i.test(msg)) return "You've been signed out — please sign in again.";
  if (/fetch|network|load failed|timed? ?out/i.test(msg)) return "No connection — check your internet and try again.";
  return "That didn't save — please try again.";
}

const TECHNICAL =
  /violates|constraint|relation |column |syntax|permission denied|row-level|duplicate key|PGRST|JWT|null value|invalid input|function .*\(|schema|42\d{3}|23\d{3}|failed to fetch|NetworkError|Load failed|TypeError|undefined|\bnull\b/i;
function looksTechnical(msg: string) {
  return TECHNICAL.test(msg);
}

/** Throw a Supabase error as a friendly Error. */
export function check(error: DbError | null) {
  if (error) throw new Error(friendlyError(error));
}

export function errorMessage(e: unknown): string {
  if (!(e instanceof Error)) return "Something went wrong — please try again.";
  if (e instanceof FieldError) return e.message;
  return looksTechnical(e.message) ? friendlyError({ message: e.message }) : e.message;
}
