import { NextResponse } from "next/server";

import { createSupabaseServiceClient } from "@everpaw/shared/lib/supabase/admin";
import { getUserFromRequest } from "@everpaw/shared/lib/supabase/auth";
import { getMediaBucket } from "@everpaw/shared/lib/supabase/env";
import { friendlyDbError } from "@everpaw/shared/lib/life/errors";
import { rateLimit, rateLimitResponse } from "@everpaw/shared/lib/rate-limit";
import { getWeightUnitPreference } from "@everpaw/shared/lib/utils";

export const runtime = "nodejs";
export const maxDuration = 60;

const PET_TABLES = [
  "pet_identity",
  "pet_appearance",
  "pet_media",
  "life_inputs",
  "life_events",
  "state_records",
  "current_conditions",
  "pet_preferences",
  "life_snapshots",
  "training_consents",
] as const;

type Row = Record<string, unknown> & { pet_id?: string; file_path?: string };

/**
 * Account-level export: everything Everpaw stores about this account, in one JSON file.
 * Media binaries stay in private storage; each media row gets a temporary download URL.
 */
export async function GET(request: Request) {
  const user = await getUserFromRequest(request);
  if (!user) {
    return NextResponse.json({ ok: false, error: "Please sign in first" }, { status: 401 });
  }

  const limit = await rateLimit(`account:export:${user.id}`, 3, 60_000);
  if (!limit.allowed) return rateLimitResponse(limit.retryAfterMs ?? 60_000);

  const supabase = createSupabaseServiceClient();

  try {
    const [profileRes, petsRes, samplesRes, logsRes] = await Promise.all([
      supabase
        .from("profiles")
        .select("id, display_name, created_at, updated_at")
        .eq("id", user.id)
        .maybeSingle(),
      supabase.from("pets").select("*").eq("owner_id", user.id),
      supabase.from("training_samples").select("*").eq("owner_id", user.id),
      supabase.from("ai_call_logs").select("*").eq("user_id", user.id),
    ]);

    if (petsRes.error) throw new Error(petsRes.error.message);

    const pets = (petsRes.data ?? []) as Row[];
    const petIds = pets.map((pet) => String(pet.id));

    const records: Record<string, Row[]> = {};
    await Promise.all(
      PET_TABLES.map(async (table) => {
        if (petIds.length === 0) {
          records[table] = [];
          return;
        }
        const { data, error } = await supabase
          .from(table)
          .select("*")
          .in("pet_id", petIds);
        if (error) throw new Error(`${table}: ${error.message}`);
        records[table] = (data ?? []) as Row[];
      }),
    );

    // Photos and videos live in a private bucket: hand out short-lived download links.
    const mediaRows = records.pet_media ?? [];
    const paths = Array.from(
      new Set(mediaRows.map((row) => row.file_path).filter((path): path is string => Boolean(path))),
    );
    const signedUrls = new Map<string, string>();
    if (paths.length > 0) {
      const { data: signed } = await supabase.storage
        .from(getMediaBucket())
        .createSignedUrls(paths, 60 * 60);
      for (const item of signed ?? []) {
        if (item.path && item.signedUrl) signedUrls.set(item.path, item.signedUrl);
      }
    }

    const mediaWithLinks = mediaRows.map((row) => ({
      ...row,
      download_url: row.file_path ? signedUrls.get(row.file_path) ?? null : null,
      download_url_expires_in_seconds: 60 * 60,
    }));

    const lives = pets.map((pet) => {
      const id = String(pet.id);
      const forPet = (table: string) =>
        (records[table] ?? []).filter((row) => row.pet_id === id);
      return {
        ...pet,
        identity: forPet("pet_identity"),
        appearance: forPet("pet_appearance"),
        media: mediaWithLinks.filter((row) => row.pet_id === id),
        inputs: forPet("life_inputs"),
        events: forPet("life_events"),
        state_records: forPet("state_records"),
        conditions: forPet("current_conditions"),
        preferences: forPet("pet_preferences"),
        snapshots: forPet("life_snapshots"),
        training_consents: forPet("training_consents"),
      };
    });

    const payload = {
      format: "everpaw-account-export-v1",
      exported_at: new Date().toISOString(),
      account: {
        id: user.id,
        email: user.email ?? null,
      },
      profile: profileRes.data ?? null,
      preferences: {
        weight_unit: getWeightUnitPreference(user.user_metadata),
      },
      lives,
      training_samples: samplesRes.data ?? [],
      ai_call_logs: logsRes.data ?? [],
      notes: [
        "Weights are stored in kilograms; the weight_unit preference only affects display.",
        "Photos and videos stay in private storage. Each media entry includes a download_url valid for one hour.",
      ],
    };

    const date = new Date().toISOString().slice(0, 10);
    return new NextResponse(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Content-Disposition": `attachment; filename="everpaw-export-${date}.json"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Couldn't prepare your export";
    return NextResponse.json({ ok: false, error: friendlyDbError(message) }, { status: 500 });
  }
}