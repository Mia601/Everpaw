import "server-only";

export function friendlyDbError(message: string) {
  if (/relation .* does not exist|schema cache/i.test(message)) {
    return "The database isn't initialized yet. Run the migrations in supabase/migrations first.";
  }
  if (/permission denied|row-level security/i.test(message)) {
    return "You don't have permission to do that.";
  }
  return message;
}