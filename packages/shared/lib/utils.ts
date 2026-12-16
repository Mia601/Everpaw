export function cn(...classes: Array<string | false | null | undefined>) {
  return classes.filter(Boolean).join(" ");
}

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
      if (months < 12) return `${Math.max(1, Math.round(months))} 个月`;
      return `${Math.floor(months / 12)} 岁`;
    }
  }
  if (pet.estimated_age_years != null) {
    return `约 ${Number(pet.estimated_age_years)} 岁`;
  }
  return null;
}

export function formatDate(value: string | Date | null | undefined, withTime = false) {
  if (!value) return "";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    timeZone: "Asia/Shanghai",
  }).format(date);
}

export const SPECIES_LABEL: Record<string, string> = {
  dog: "狗狗",
  cat: "猫咪",
  other: "其他小生命",
};

export const GENDER_LABEL: Record<string, string> = {
  male: "男孩子",
  female: "女孩子",
  unknown: "未知",
};
