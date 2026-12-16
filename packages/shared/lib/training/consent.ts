import "server-only";

import { createSupabaseServiceClient } from "../supabase/admin";
import {
  TRAINING_POLICY_SUMMARY,
  TRAINING_POLICY_VERSION,
} from "./policy";

export type ConsentState = {
  granted: boolean;
  policyVersion: string | null;
  grantedAt: string | null;
  revokedAt: string | null;
};

export const EMPTY_CONSENT: ConsentState = {
  granted: false,
  policyVersion: null,
  grantedAt: null,
  revokedAt: null,
};

/** 读取某只宠物当前生效的训练授权（只认最新一条） */
export async function getTrainingConsent(petId: string): Promise<ConsentState> {
  const supabase = createSupabaseServiceClient();
  const { data, error } = await supabase
    .from("training_consents")
    .select("granted, policy_version, granted_at, revoked_at")
    .eq("pet_id", petId)
    .eq("scope", "model_training")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return EMPTY_CONSENT;

  return {
    granted: Boolean(data.granted && !data.revoked_at),
    policyVersion: data.policy_version,
    grantedAt: data.granted_at,
    revokedAt: data.revoked_at,
  };
}

/**
 * 变更授权：先把旧的生效记录关闭，再追加一条新记录。
 * 授权与撤回都留痕，便于回答「这条样本当时是否被允许使用」。
 */
export async function setTrainingConsent(params: {
  petId: string;
  ownerId: string;
  granted: boolean;
}): Promise<ConsentState> {
  const supabase = createSupabaseServiceClient();
  const now = new Date().toISOString();

  const { error: revokeError } = await supabase
    .from("training_consents")
    .update({ revoked_at: now })
    .eq("pet_id", params.petId)
    .eq("scope", "model_training")
    .is("revoked_at", null);

  if (revokeError) throw new Error(revokeError.message);

  const { data, error } = await supabase
    .from("training_consents")
    .insert({
      pet_id: params.petId,
      owner_id: params.ownerId,
      scope: "model_training",
      granted: params.granted,
      policy_version: TRAINING_POLICY_VERSION,
      policy_summary: TRAINING_POLICY_SUMMARY,
      granted_at: params.granted ? now : null,
    })
    .select("granted, policy_version, granted_at, revoked_at")
    .single();

  if (error || !data) {
    throw new Error(error?.message ?? "Couldn't save your consent setting");
  }

  return {
    granted: Boolean(data.granted && !data.revoked_at),
    policyVersion: data.policy_version,
    grantedAt: data.granted_at,
    revokedAt: data.revoked_at,
  };
}
