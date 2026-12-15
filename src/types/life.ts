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
