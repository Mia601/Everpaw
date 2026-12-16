#!/usr/bin/env node
/**
 * Everpaw M3 验收脚本（真实账号 · 真实数据库 · 真实存储）
 *
 * 覆盖 M3 目标：
 *  - 发现页只展示公开且已上线的生命体，支持关键词与物种筛选
 *  - 公开主页数据：精选回忆、照片墙、封面优先 cover_media_id
 *  - 单张媒体的公开 / 私密切换，封面只能选用公开媒体
 *  - 私有生命体对匿名与访客不可见
 *
 * 用法：npm run verify:m3
 */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const envFile = path.join(ROOT, ".env.local");
if (fs.existsSync(envFile)) {
  for (const line of fs.readFileSync(envFile, "utf8").split("\n")) {
    const match = line.match(/^([A-Z0-9_]+)=(.*)$/);
    if (!match) continue;
    if (process.env[match[1]]) continue;
    process.env[match[1]] = match[2].trim().replace(/^"|"$/g, "");
  }
}

const SITE = process.env.EVERPAW_BASE_URL || "http://localhost:3000";
const API = process.env.EVERPAW_API_BASE_URL || SITE;
const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY;
const TEST_EMAIL = process.env.EVERPAW_TEST_EMAIL || "everpaw.verify@example.com";
const TEST_PASSWORD = process.env.EVERPAW_TEST_PASSWORD || "everpaw-verify-2026";
const OTHER_EMAIL = "everpaw.verify.other@example.com";

const results = [];
function record(name, status, detail = "") {
  results.push({ name, status, detail });
  const icon = status === "pass" ? "✓" : status === "skip" ? "○" : "✗";
  console.log(`${icon} ${name}${detail ? ` — ${detail}` : ""}`);
}
const assert = (name, condition, detail) => record(name, condition ? "pass" : "fail", detail);

const serviceHeaders = {
  apikey: SERVICE,
  Authorization: `Bearer ${SERVICE}`,
  "Content-Type": "application/json",
};

async function ensureUser(email) {
  const login = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: SERVICE, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: TEST_PASSWORD }),
  });
  if (login.ok) return (await login.json()).access_token;

  const created = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers: serviceHeaders,
    body: JSON.stringify({ email, password: TEST_PASSWORD, email_confirm: true }),
  });
  if (!created.ok) throw new Error(`创建用户失败：${(await created.text()).slice(0, 200)}`);

  const retry = await fetch(`${SUPABASE_URL}/auth/v1/token?grant_type=password`, {
    method: "POST",
    headers: { apikey: SERVICE, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: TEST_PASSWORD }),
  });
  if (!retry.ok) throw new Error(`登录失败：${(await retry.text()).slice(0, 200)}`);
  return (await retry.json()).access_token;
}

async function api(pathname, options = {}, token) {
  const headers = { ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (options.json !== undefined) {
    headers["Content-Type"] = "application/json";
    options.body = JSON.stringify(options.json);
  }
  const response = await fetch(`${API}${pathname}`, { ...options, headers, body: options.body });
  const text = await response.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: response.status, ok: response.ok, json, text };
}

async function dbRows(table, query) {
  const response = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${query}`, {
    headers: serviceHeaders,
  });
  if (!response.ok) throw new Error(`读取 ${table} 失败：${(await response.text()).slice(0, 160)}`);
  return response.json();
}

/** 只要 ftyp 盒正确，服务端就会按 MP4 接收；视频不做视觉分析，验收不依赖模型 */
function fakeMp4() {
  const ftyp = Buffer.from([
    0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x69, 0x73, 0x6f, 0x6d, 0x00, 0x00, 0x02,
    0x00, 0x69, 0x73, 0x6f, 0x6d, 0x69, 0x73, 0x6f, 0x32,
  ]);
  return Buffer.concat([ftyp, Buffer.alloc(128)]);
}

async function uploadVideo(petId, token, filename = "clip.mp4") {
  const form = new FormData();
  form.append("file", new Blob([fakeMp4()], { type: "video/mp4" }), filename);
  const response = await fetch(`${API}/api/lives/${petId}/media`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: form,
  });
  const json = await response.json().catch(() => null);
  return { status: response.status, ok: response.ok, json };
}

async function createLife(token, draft) {
  const created = await api("/api/lives", { method: "POST", json: { mode: "draft" } }, token);
  const petId = created.json?.petId;
  if (!petId) throw new Error("无法创建 draft 数字生命");
  const confirmed = await api(
    "/api/create/confirm",
    {
      method: "POST",
      json: { petId, draft, photoIds: [], skipPhotos: true, visibility: "private", lastInputId: null },
    },
    token,
  );
  if (!confirmed.ok) throw new Error(`创建失败：${confirmed.json?.error ?? confirmed.text.slice(0, 160)}`);
  return petId;
}

function draftFor({ name, species, breed, summary }) {
  return {
    identity: {
      name,
      species,
      breed,
      gender: "male",
      birthday: null,
      estimated_age_years: 3,
      age_note: "主人报告",
      base_appearance: null,
    },
    weight: null,
    appearance: null,
    personality: [],
    preferences: [],
    unknowns: [],
    summary,
  };
}

async function main() {
  if (!SUPABASE_URL || !SERVICE) throw new Error("缺少 Supabase 环境变量");

  const token = await ensureUser(TEST_EMAIL);
  const otherToken = await ensureUser(OTHER_EMAIL);
  record("测试账号登录", "pass", TEST_EMAIL);

  const suffix = Date.now().toString(36).slice(-5);
  const dogName = `验收阿福${suffix}`;
  const dogBreed = `验收柴犬${suffix}`;
  const privateName = `验收私密${suffix}`;

  let petId = null;
  let privatePetId = null;

  try {
    petId = await createLife(
      token,
      draftFor({
        name: dogName,
        species: "dog",
        breed: dogBreed,
        summary: "一只喜欢在傍晚散步的狗狗，由 M3 验收入口创建。",
      }),
    );
    record("创建公开用数字生命", "pass", dogName);

    // ── A. 媒体上传与默认私密 ─────────────────────────────────────
    const mediaA = await uploadVideo(petId, token, "a.mp4");
    const mediaB = await uploadVideo(petId, token, "b.mp4");
    assert(
      "上传两张媒体",
      Boolean(mediaA.ok && mediaA.json?.media?.id && mediaB.ok && mediaB.json?.media?.id),
      mediaA.json?.error || mediaB.json?.error || "",
    );
    const mediaAId = mediaA.json?.media?.id;
    const mediaBId = mediaB.json?.media?.id;

    const mediaRows = await dbRows("pet_media", `select=id,visibility&pet_id=eq.${petId}`);
    assert(
      "媒体默认私密",
      Array.isArray(mediaRows) && mediaRows.length === 2 && mediaRows.every((row) => row.visibility === "private"),
      `rows=${mediaRows?.map((row) => row.visibility).join(",")}`,
    );

    // ── B. 公开主页：整页公开后逐张收回 ───────────────────────────
    const publish = await api(`/api/lives/${petId}`, { method: "PATCH", json: { visibility: "public" } }, token);
    assert("公开主页", Boolean(publish.ok), publish.json?.error || "");

    const hideA = await api(
      `/api/lives/${petId}/media`,
      { method: "PATCH", json: { mediaId: mediaAId, visibility: "private" } },
      token,
    );
    assert("单张媒体收回为私密", Boolean(hideA.ok && hideA.json?.media?.visibility === "private"), hideA.json?.error || "");

    const anonDetail = await api(`/api/lives/${petId}`, {}, null);
    const anonPhotos = anonDetail.json?.life?.photos ?? [];
    assert(
      "访客只看到公开媒体",
      anonDetail.ok && anonPhotos.length === 1 && anonPhotos.every((item) => item.id !== mediaAId),
      `photos=${anonPhotos.length}`,
    );

    // ── C. 封面只能选用公开媒体 ───────────────────────────────────
    const badCover = await api(`/api/lives/${petId}/cover`, { method: "POST", json: { mediaId: mediaAId } }, token);
    assert("私密媒体不能设为封面", badCover.status === 400, `HTTP ${badCover.status}`);

    const goodCover = await api(`/api/lives/${petId}/cover`, { method: "POST", json: { mediaId: mediaBId } }, token);
    assert("公开媒体设为封面", Boolean(goodCover.ok && goodCover.json?.coverMediaId === mediaBId), goodCover.json?.error || "");

    const detailWithCover = await api(`/api/lives/${petId}`, {}, null);
    const coverPhoto = detailWithCover.json?.life?.photos?.[0];
    assert(
      "封面排在第一张",
      Boolean(coverPhoto && coverPhoto.id === mediaBId && coverPhoto.isCover),
      coverPhoto ? `${coverPhoto.id} cover=${coverPhoto.isCover}` : "无照片",
    );

    const coverRow = await dbRows("pets", `select=cover_media_id&id=eq.${petId}`);
    assert("封面写入 pets.cover_media_id", coverRow?.[0]?.cover_media_id === mediaBId, coverRow?.[0]?.cover_media_id ?? "null");

    // ── D. 精选回忆来自公开事件 ───────────────────────────────────
    const momentText = `M3 验收回忆 ${suffix}`;
    const insertEvent = await fetch(`${SUPABASE_URL}/rest/v1/life_events`, {
      method: "POST",
      headers: { ...serviceHeaders, Prefer: "return=representation" },
      body: JSON.stringify({
        pet_id: petId,
        event_type: "outing",
        description: momentText,
        occurred_at: new Date().toISOString(),
        visibility: "public",
      }),
    });
    assert("准备一条公开生活事件", insertEvent.ok, insertEvent.ok ? "" : (await insertEvent.text()).slice(0, 120));

    const detailWithMoments = await api(`/api/lives/${petId}`, {}, null);
    const moments = detailWithMoments.json?.life?.moments ?? [];
    assert(
      "公开主页包含精选回忆",
      moments.some((moment) => moment.description === momentText),
      `moments=${moments.length}`,
    );

    // ── E. 发现页 ─────────────────────────────────────────────────
    const byName = await api(`/api/discover?q=${encodeURIComponent(dogName)}`, {}, null);
    const found = (byName.json?.lives ?? []).find((life) => life.id === petId);
    assert("发现页按名字搜到", Boolean(byName.ok && found), byName.json?.error || `lives=${byName.json?.lives?.length}`);
    assert("发现卡片带封面", Boolean(found?.coverUrl && found?.coverKind === "video"), found?.coverKind ?? "无");
    assert("发现卡片带品种", found?.breed === dogBreed, found?.breed ?? "无");
    assert(
      "发现页返回游标字段",
      byName.json != null && "nextCursor" in byName.json,
      `nextCursor=${byName.json?.nextCursor ?? "null"}`,
    );

    const byBreed = await api(`/api/discover?q=${encodeURIComponent(dogBreed)}`, {}, null);
    assert(
      "发现页按品种搜到",
      (byBreed.json?.lives ?? []).some((life) => life.id === petId),
      `lives=${byBreed.json?.lives?.length}`,
    );

    const wrongSpecies = await api(
      `/api/discover?q=${encodeURIComponent(dogName)}&species=cat`,
      {},
      null,
    );
    assert(
      "物种筛选排除不匹配结果",
      !(wrongSpecies.json?.lives ?? []).some((life) => life.id === petId),
      `lives=${wrongSpecies.json?.lives?.length}`,
    );

    // ── F. 私密生命体不可见 ───────────────────────────────────────
    privatePetId = await createLife(
      token,
      draftFor({
        name: privateName,
        species: "cat",
        breed: `验收猫${suffix}`,
        summary: "一只还没有公开的猫咪。",
      }),
    );
    const privateDetail = await api(`/api/lives/${privatePetId}`, {}, null);
    assert("匿名读不到私有主页", privateDetail.status === 404, `HTTP ${privateDetail.status}`);

    const otherDetail = await api(`/api/lives/${privatePetId}`, {}, otherToken);
    assert("他人读不到私有主页", otherDetail.status === 404, `HTTP ${otherDetail.status}`);

    const privateDiscover = await api(`/api/discover?q=${encodeURIComponent(privateName)}`, {}, null);
    assert(
      "发现页不出现私有生命体",
      !(privateDiscover.json?.lives ?? []).some((life) => life.id === privatePetId),
      `lives=${privateDiscover.json?.lives?.length}`,
    );

    // ── G. 权限：非主人不能改媒体与封面 ───────────────────────────
    const otherMedia = await api(
      `/api/lives/${petId}/media`,
      { method: "PATCH", json: { mediaId: mediaBId, visibility: "private" } },
      otherToken,
    );
    assert("他人不能切换媒体可见性", otherMedia.status === 404, `HTTP ${otherMedia.status}`);

    const otherCover = await api(`/api/lives/${petId}/cover`, { method: "POST", json: { mediaId: mediaBId } }, otherToken);
    assert("他人不能修改封面", otherCover.status === 404, `HTTP ${otherCover.status}`);

    const anonMedia = await api(
      `/api/lives/${petId}/media`,
      { method: "PATCH", json: { mediaId: mediaBId, visibility: "private" } },
      null,
    );
    assert("匿名不能切换媒体可见性", anonMedia.status === 401, `HTTP ${anonMedia.status}`);

    // ── H. 恢复公开后重新出现在主页 ───────────────────────────────
    const showA = await api(
      `/api/lives/${petId}/media`,
      { method: "PATCH", json: { mediaId: mediaAId, visibility: "public" } },
      token,
    );
    assert("媒体重新公开", Boolean(showA.ok && showA.json?.media?.visibility === "public"), showA.json?.error || "");

    const reopened = await api(`/api/lives/${petId}`, {}, null);
    assert(
      "访客看到重新公开的媒体",
      (reopened.json?.life?.photos ?? []).some((item) => item.id === mediaAId),
      `photos=${reopened.json?.life?.photos?.length}`,
    );

    // 首页与发现页都能访问
    const siteDiscover = await fetch(`${SITE}/discover?q=${encodeURIComponent(dogName)}`);
    const html = await siteDiscover.text();
    assert("发现页可访问", siteDiscover.ok, `HTTP ${siteDiscover.status}`);
    assert("发现页包含搜索到的名字", html.includes(dogName), dogName);

    const publicPage = await fetch(`${SITE}/life/${petId}`);
    const publicHtml = await publicPage.text();
    assert("公开主页可访问", publicPage.ok, `HTTP ${publicPage.status}`);
    assert("公开主页包含分享数据", publicHtml.includes(`og:title`) || publicHtml.includes(dogName), dogName);
  } finally {
    for (const id of [petId, privatePetId]) {
      if (!id) continue;
      await fetch(`${SUPABASE_URL}/rest/v1/pets?id=eq.${id}`, {
        method: "DELETE",
        headers: serviceHeaders,
      }).catch(() => {});
    }
    console.log(`\n已清理验收数据：${[petId, privatePetId].filter(Boolean).join(", ")}`);
  }

  const passed = results.filter((item) => item.status === "pass").length;
  const failed = results.filter((item) => item.status === "fail").length;
  const skipped = results.filter((item) => item.status === "skip").length;
  console.log(`\n结果：${passed} 通过 · ${failed} 失败 · ${skipped} 跳过`);
  if (failed > 0) process.exit(1);
}

main().catch((error) => {
  console.error("\n验收中断：", error.message);
  process.exit(1);
});