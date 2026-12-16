export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

/** Ages are shown in English units; storage stays untouched. */
export function formatAge(pet: {
  birthday?: string | null;
  estimated_age_years?: number | null;
  estimated_age_recorded_at?: string | null;
}) {
  if (pet.birthday) {
    const born = new Date(pet.birthday);
    if (!Number.isNaN(born.getTime())) {
      const months = Math.max(
        0,
        (Date.now() - born.getTime()) / (1000 * 60 * 60 * 24 * 30.44),
      );
      if (months < 12) {
        const rounded = Math.max(1, Math.round(months));
        return `${rounded} ${rounded === 1 ? "month" : "months"}`;
      }
      const years = Math.floor(months / 12);
      return `${years} ${years === 1 ? "year" : "years"}`;
    }
  }
  if (pet.estimated_age_years != null) {
    return `About ${Number(pet.estimated_age_years)} years`;
  }
  return null;
}

/** Dates are rendered for an English audience; UTC keeps server and client in sync. */
export function formatDate(value: string | Date | null | undefined, withTime = false) {
  if (!value) return "";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "long",
    day: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit", hour12: true } : {}),
    timeZone: "UTC",
  }).format(date);
}

export const SPECIES_LABEL: Record<string, string> = {
  dog: "Dog",
  cat: "Cat",
  other: "Other",
};

export const GENDER_LABEL: Record<string, string> = {
  male: "Male",
  female: "Female",
  unknown: "Unknown",
};

export type WeightUnitPreference = "kg" | "lb";

const LB_PER_KG = 2.2046226218;

/** Account-level display preference, stored in Supabase user metadata. */
export function getWeightUnitPreference(metadata: unknown): WeightUnitPreference {
  const value = (metadata as { weight_unit?: unknown } | null)?.weight_unit;
  return value === "lb" ? "lb" : "kg";
}

/** Weights are always stored in kg; this only changes how they are displayed. */
export function formatWeightFromKg(valueKg: number, unit: WeightUnitPreference) {
  if (!Number.isFinite(valueKg)) return "";
  if (unit === "lb") {
    return `${Math.round(valueKg * LB_PER_KG * 10) / 10} lb`;
  }
  return `${Math.round(valueKg * 100) / 100} kg`;
}