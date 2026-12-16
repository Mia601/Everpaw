export type Species = "dog" | "cat" | "other";
export type Gender = "male" | "female" | "unknown";
export type WeightUnit = "kg" | "g" | "lb" | "斤";
export type PreferenceCategory = "food" | "toy" | "activity" | "place" | "other";

export type IdentityDraft = {
  name: string | null;
  species: Species | null;
  breed: string | null;
  gender: Gender | null;
  birthday: string | null;
  estimated_age_years: number | null;
  age_note: string | null;
  base_appearance: string | null;
};

export type AppearanceDraft = {
  summary: string | null;
  colors: string[];
  distinctive_marks: string[];
  body_type: string | null;
  coat: string | null;
  source: "owner_text" | "ai_vision";
};

export type WeightDraft = {
  value: number;
  unit: WeightUnit;
  raw_input: string | null;
  confidence: number;
};

export type LifeDraft = {
  identity: IdentityDraft;
  weight: WeightDraft | null;
  appearance: AppearanceDraft | null;
  personality: Array<{ trait: string; evidence: string | null; confidence: number }>;
  preferences: Array<{ category: PreferenceCategory; description: string; confidence: number }>;
  unknowns: string[];
  summary: string | null;
};

export type Suggestion = { label: string; prompt: string };

export type CreateAnalysis = {
  reply: string;
  identity: IdentityDraft;
  weight: WeightDraft | null;
  appearance: AppearanceDraft | null;
  personality: Array<{ trait: string; evidence: string | null; confidence: number }>;
  preferences: Array<{ category: PreferenceCategory; description: string; confidence: number }>;
  unknowns: string[];
  suggestions: Suggestion[];
  safety_flags: string[];
  summary: string | null;
};

export type VisionAnalysis = {
  summary: string | null;
  breed_guess: string | null;
  breed_confidence: number | null;
  colors: string[];
  face_features: string[];
  ear_features: string | null;
  eye_features: string | null;
  body_type: string | null;
  coat: string | null;
  distinctive_marks: string[];
  confidence: number;
};

export type ChatMessage = {
  id: string;
  role: "assistant" | "user" | "system";
  text: string;
  tone?: "normal" | "insight" | "error";
};

export type MediaItem = {
  id: string;
  path: string;
  previewUrl: string;
  kind: "image" | "video";
  width?: number;
  height?: number;
};

/* ───────────────────────── M2：日常更新与生命记忆 ───────────────────────── */

export type LifeEventType =
  | "daily"
  | "outing"
  | "travel"
  | "growth"
  | "anniversary"
  | "health_event"
  | "other";

export type IdentityField =
  | "name"
  | "species"
  | "breed"
  | "gender"
  | "birthday"
  | "estimated_age_years"
  | "base_appearance";

export type ConditionRef = {
  id: string;
  condition: string;
  body_part: string | null;
  status: "observing" | "resolved";
  started_at: string;
  resolved_at: string | null;
  note: string | null;
};

/** 主人视角下正在观察的健康记录（用于当前状态与更新预览） */
export type OpenCondition = {
  id: string;
  condition: string;
  body_part: string | null;
  started_at: string;
  note: string | null;
};

/** 一次确认的更新由多个独立条目组成，前端可以逐条修改 */
export type LifeUpdateItem =
  | {
      id: string;
      kind: "weight";
      value: number;
      unit: WeightUnit;
      note: string | null;
      confidence: number;
    }
  | {
      id: string;
      kind: "health_observation";
      body_part: string | null;
      description: string;
      severity: "mild" | "moderate" | "severe" | "unknown";
      confidence: number;
    }
  | {
      id: string;
      kind: "health_recovered";
      target_condition_id: string | null;
      description: string;
      note: string | null;
    }
  | {
      id: string;
      kind: "event";
      event_type: LifeEventType;
      description: string;
      occurred_at: string | null;
      visibility: "private" | "public";
    }
  | {
      id: string;
      kind: "behavior";
      description: string;
      confidence: number;
    }
  | {
      id: string;
      kind: "preference";
      category: PreferenceCategory;
      description: string;
      confidence: number;
    }
  | {
      id: string;
      kind: "identity";
      field: IdentityField;
      value: string | number | null;
      note: string | null;
    }
  | {
      id: string;
      kind: "appearance";
      summary: string | null;
      colors: string[];
      distinctive_marks: string[];
      body_type: string | null;
      coat: string | null;
      confidence: number;
    };

export type LifeUpdateIntent = "update" | "query" | "chat";

export type LifeUpdateAnalysis = {
  intent: LifeUpdateIntent;
  reply: string;
  summary: string | null;
  items: LifeUpdateItem[];
  questions: string[];
  suggestions: Suggestion[];
  safety_flags: string[];
  query: string | null;
};

export type MemoryEvidence = {
  kind: "event" | "weight" | "condition" | "preference" | "snapshot";
  id: string;
  label: string;
  occurred_at: string | null;
};

export type MemoryAnswer = {
  found: boolean;
  answer: string;
  evidence: MemoryEvidence[];
  follow_up: string | null;
};

export type TimelineEntry = {
  id: string;
  kind: "event" | "weight" | "condition" | "condition_resolved" | "photo";
  title: string;
  detail: string | null;
  occurred_at: string;
  visibility: "private" | "public";
  media: { url: string; kind: "image" | "video" } | null;
  /** 主人标记的重要生命事件 */
  is_featured?: boolean;
  /** 溯源：这条记忆来自哪一次原始输入 */
  source_input_id?: string | null;
  source_text?: string | null;
};

/** 解析成功、但主人还没确认的那一次输入 */
export type PendingUpdate = {
  inputId: string;
  rawText: string;
  summary: string | null;
  items: LifeUpdateItem[];
  questions: string[];
  safetyFlags: string[];
  createdAt: string;
};

export type LifeTimeline = {
  pet: { id: string; name: string | null; visibility: "private" | "public" };
  isOwner: boolean;
  entries: TimelineEntry[];
  snapshots: Array<{ version: number; reason: string | null; created_at: string }>;
  /** Phase 2：筛选模式下的分页游标；完整模式下为 null */
  nextCursor?: string | null;
  /** Phase 2：是否处于筛选模式 */
  filtered?: boolean;
};

export function emptyDraft(): LifeDraft {
  return {
    identity: {
      name: null,
      species: null,
      breed: null,
      gender: null,
      birthday: null,
      estimated_age_years: null,
      age_note: null,
      base_appearance: null,
    },
    weight: null,
    appearance: null,
    personality: [],
    preferences: [],
    unknowns: [],
    summary: null,
  };
}
