import type {
  AuthUser,
  BattleRecord,
  UnitType,
  Warlord,
  WarlordMap,
  WikiPage,
  WikiPageInput,
  WikiPageSummary,
} from "./types";
import type { FactionColorMap } from "./factionColors";
import {
  readJsonResponse,
  responseErrorMessage,
  throwIfResponseFailed,
} from "./httpClient";

export type StateResponse = {
  db: WarlordMap;
  log: BattleRecord[];
};

export type RegisterResponse = StateResponse & {
  added: number;
  updated: number;
  logAdded: number;
  skipped: number;
};

/** 指定した期の武将と戦闘履歴を取得する（全期間を一度に取得する手段はない）。
 *
 *  本体は数MBあるため、版（内容が変わると変わる値）を URL に付けて、CDN とブラウザの
 *  長期キャッシュから読む。version を渡さなければ先に版を取得する。
 *  版が取れないときはキャッシュせずに取得する。 */
export async function fetchState(
  term: number,
  version?: string
): Promise<StateResponse> {
  const v = version ?? (await fetchStateVersion(term));
  const params = new URLSearchParams({ term: String(term) });
  if (v) params.set("v", v);
  const res = await fetch(
    `/api/state?${params}`,
    v ? undefined : { cache: "no-store" }
  );
  if (!res.ok) throw new Error("状態の取得に失敗しました");
  return res.json();
}

async function fetchStateVersion(term: number): Promise<string | null> {
  try {
    const res = await fetch(`/api/state/version?term=${term}`, {
      cache: "no-store",
    });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    const version = (body as { version?: unknown } | null)?.version;
    return typeof version === "string" && version ? version : null;
  } catch {
    return null;
  }
}

/** 全期の /api/state の版（期番号 → 版）。全期を順に読むときに版の取得を1回で済ませる。 */
export async function fetchStateVersions(): Promise<Map<number, string>> {
  const res = await fetch("/api/state/version", { cache: "no-store" });
  if (!res.ok) throw new Error("版の取得に失敗しました");
  const body = (await res.json()) as { versions?: Record<string, unknown> };
  const versions = new Map<number, string>();
  for (const [term, v] of Object.entries(body.versions ?? {})) {
    if (typeof v === "string" && v) versions.set(Number(term), v);
  }
  return versions;
}

/** 戦闘履歴に存在する期番号の一覧（新しい順）。期セレクタ用の軽量エンドポイント。 */
export async function fetchTerms(): Promise<number[]> {
  const res = await fetch("/api/terms", { cache: "no-store" });
  if (!res.ok) throw new Error("期一覧の取得に失敗しました");
  return res.json();
}

/** 武将DB + 戦闘履歴をすべて削除（期の切り替え時に使用） */
export async function deleteAllState(): Promise<void> {
  const res = await fetch("/api/state", { method: "DELETE" });
  if (!res.ok) throw new Error("データの削除に失敗しました");
}

export type ImportStatsResponse = {
  db: WarlordMap;
  updated: number;
  created: number;
};

/** ランキングから解析した能力値を共有DBへ取り込む */
export async function importWarlordStats(
  stats: Array<{
    name: string;
    power?: number;
    intelligence?: number;
    leadership?: number;
    politics?: number;
    strategy?: number;
    selfPr?: string;
    maxTroops?: number;
    faction?: string;
    raw?: string;
    iconUrl?: string;
  }>,
  /** 応答の武将をこの期の分に絞る（表示中の期）。 */
  responseTerm: number
): Promise<ImportStatsResponse> {
  const res = await fetch(`/api/warlord-stats?term=${responseTerm}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ stats }),
  });
  await throwIfResponseFailed(res, "能力値の取り込みに失敗しました");
  return res.json();
}

/**
 * 解析済みの武将・戦闘履歴を登録する。
 * responseTerm を数値で渡すと、レスポンスの log はその期だけになる。
 * 省略または "all" は従来どおり全期間を返す。
 */
export async function registerState(
  warlords: Warlord[],
  records: BattleRecord[],
  /** 登録先の期。応答はこの期の武将と戦闘履歴だけになる。 */
  responseTerm: number
): Promise<RegisterResponse> {
  const res = await fetch(`/api/state?term=${responseTerm}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ warlords, records }),
  });
  if (!res.ok) throw new Error("登録に失敗しました");
  return res.json();
}

/** 戦闘履歴を削除（管理者のみ）。 */
export async function deleteBattleRecord(id: number): Promise<void> {
  const res = await fetch(`/api/battle-records/${id}`, {
    method: "DELETE",
  });
  await throwIfResponseFailed(res, "削除に失敗しました");
}

/**
 * 戦闘記録を ID の配列でまとめて削除する（管理者のみ）。
 * 「戦闘履歴」タブの表示中（絞り込み結果）を一括削除する用途。
 * @returns 削除できた件数
 */
export async function bulkDeleteBattleRecords(ids: number[]): Promise<number> {
  const res = await fetch("/api/battle-records/bulk-delete", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });
  const data = await readJsonResponse<{ error?: unknown; deleted?: number }>(
    res
  );
  if (!res.ok) {
    throw new Error(responseErrorMessage(data, "一括削除に失敗しました"));
  }
  return data?.deleted ?? 0;
}

/**
 * 指定した国を削除する（管理者のみ）。
 * その国が関わる戦闘記録と、その国に所属する武将（DB 名簿）をまとめて削除する。
 * @returns 削除した戦闘記録数（records）と武将数（warlords）
 */
export async function deleteFaction(
  faction: string
): Promise<{ records: number; warlords: number }> {
  const res = await fetch(
    `/api/battle-records/by-faction/${encodeURIComponent(faction)}`,
    { method: "DELETE" }
  );
  const data = await readJsonResponse<{
    error?: unknown;
    deleted?: number;
    deletedWarlords?: number;
  }>(res);
  if (!res.ok) {
    throw new Error(responseErrorMessage(data, "削除に失敗しました"));
  }
  return {
    records: data?.deleted ?? 0,
    warlords: data?.deletedWarlords ?? 0,
  };
}

/**
 * 項目ずれ（トークンずれ）を起こした戦闘記録と武将をまとめて削除する（管理者のみ）。
 * オリジナル兵名・装備名のスペースで項目がずれ、type に兵種名・branch に装備名が
 * 入り込んだデータが対象。
 * @returns 削除した戦闘記録数（records）と武将数（warlords）
 */
export async function cleanupSkewedData(): Promise<{
  records: number;
  warlords: number;
}> {
  const res = await fetch("/api/battle-records/cleanup-skewed", {
    method: "DELETE",
  });
  const data = await readJsonResponse<{
    error?: unknown;
    deleted?: number;
    deletedWarlords?: number;
  }>(res);
  if (!res.ok) {
    throw new Error(responseErrorMessage(data, "データの整理に失敗しました"));
  }
  return {
    records: data?.deleted ?? 0,
    warlords: data?.deletedWarlords ?? 0,
  };
}

/** 兵種一覧のメモリキャッシュ。画面ごとの重複取得を避ける。
 *  追加 / 更新 / 削除のたびに失効させ、次回取得で最新を取り直す。 */
let unitTypesCache: UnitType[] | null = null;
let unitTypesInflight: Promise<UnitType[]> | null = null;

/** 兵種一覧のキャッシュを破棄する（更新系の後に呼ぶ）。 */
export function invalidateUnitTypesCache(): void {
  unitTypesCache = null;
  unitTypesInflight = null;
}

/** 取得済みの兵種一覧（未取得なら null）。画面の初期表示で読み込み待ちを省くために使う。 */
export function cachedUnitTypes(): UnitType[] | null {
  return unitTypesCache;
}

/** 兵種一覧を取得（キャッシュ優先）。force=true で必ず再取得する。 */
export async function fetchUnitTypes(force = false): Promise<UnitType[]> {
  if (!force && unitTypesCache) return unitTypesCache;
  // 同時に複数の画面から呼ばれても 1 リクエストに集約する。
  if (!force && unitTypesInflight) return unitTypesInflight;
  const inflight = (async () => {
    const res = await fetch("/api/unit-types", { cache: "no-store" });
    if (!res.ok) throw new Error("兵種の取得に失敗しました");
    const data = (await res.json()) as UnitType[];
    unitTypesCache = data;
    return data;
  })();
  unitTypesInflight = inflight;
  try {
    return await inflight;
  } finally {
    if (unitTypesInflight === inflight) unitTypesInflight = null;
  }
}

/** 兵種を追加 / 更新（名前が被ったら上書き） */
export async function upsertUnitType(unit: UnitType): Promise<UnitType> {
  const res = await fetch("/api/unit-types", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(unit),
  });
  await throwIfResponseFailed(res, "兵種の保存に失敗しました");
  invalidateUnitTypesCache();
  return res.json();
}

/** 兵種を削除 */
export async function deleteUnitType(name: string): Promise<void> {
  const res = await fetch(`/api/unit-types/${encodeURIComponent(name)}`, {
    method: "DELETE",
  });
  if (!res.ok) throw new Error("兵種の削除に失敗しました");
  invalidateUnitTypesCache();
}

/** 兵種を一括で追加 / 更新（貼り付け取り込み用）。
 *  名前が一致する兵種は上書き、無ければ追加する（一覧に無い既存は削除しない）。 */
export async function bulkUpsertUnitTypes(
  units: UnitType[]
): Promise<{ ok: boolean; count: number }> {
  const res = await fetch("/api/unit-types", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ units }),
  });
  await throwIfResponseFailed(res, "兵種の一括取り込みに失敗しました");
  invalidateUnitTypesCache();
  return res.json();
}

/** 国の色設定をDBから取得する（認証不要）。取得失敗時は空マップを返す。 */
export async function fetchFactionColors(): Promise<FactionColorMap> {
  try {
    const res = await fetch("/api/faction-colors", { cache: "no-store" });
    if (!res.ok) return {};
    return res.json();
  } catch {
    return {};
  }
}

/** 国の色設定をDBへ保存する（管理者のみ）。 */
export async function saveFactionColorsToDb(
  colors: FactionColorMap
): Promise<void> {
  const res = await fetch("/api/faction-colors", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(colors),
  });
  await throwIfResponseFailed(res, "国の色の保存に失敗しました");
}

/** 現在のログイン状態を取得する（未ログインなら null）。 */
export async function fetchMe(): Promise<AuthUser | null> {
  const res = await fetch("/api/auth/me", { cache: "no-store" });
  if (!res.ok) return null;
  const data = (await res.json()) as { user: AuthUser | null };
  return data.user ?? null;
}

/** ログインする。成功でユーザー情報を返し、失敗は例外を投げる。 */
export async function login(
  username: string,
  password: string
): Promise<AuthUser> {
  const res = await fetch("/api/auth/login", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
  });
  await throwIfResponseFailed(res, "ログインに失敗しました");
  const data = (await res.json()) as { user: AuthUser };
  return data.user;
}

/** ログアウトする（セッション Cookie を失効）。 */
export async function logout(): Promise<void> {
  await fetch("/api/auth/logout", { method: "POST" });
}

/** 管理者Wikiのページ一覧を更新日時の新しい順で取得する。 */
export async function fetchWikiPages(): Promise<WikiPageSummary[]> {
  const response = await fetch("/api/wiki-pages", { cache: "no-store" });
  await throwIfResponseFailed(response, "Wikiページ一覧の取得に失敗しました");
  return response.json();
}

/** 管理者Wikiの本文を含む1ページを取得する。 */
export async function fetchWikiPage(id: number): Promise<WikiPage> {
  const response = await fetch(`/api/wiki-pages/${id}`, {
    cache: "no-store",
  });
  await throwIfResponseFailed(response, "Wikiページの取得に失敗しました");
  return response.json();
}

/** 管理者Wikiに新しいページを作成する。 */
export async function createWikiPage(
  input: WikiPageInput
): Promise<WikiPage> {
  const response = await fetch("/api/wiki-pages", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  await throwIfResponseFailed(response, "Wikiページの作成に失敗しました");
  return response.json();
}

/** 管理者Wikiの既存ページを更新する。 */
export async function updateWikiPage(
  id: number,
  input: WikiPageInput,
  expectedUpdatedAt: string
): Promise<WikiPage> {
  const response = await fetch(`/api/wiki-pages/${id}`, {
    method: "PUT",
    headers: {
      "Content-Type": "application/json",
      "X-Wiki-Updated-At": expectedUpdatedAt,
    },
    body: JSON.stringify(input),
  });
  await throwIfResponseFailed(response, "Wikiページの保存に失敗しました");
  return response.json();
}

/** 管理者Wikiのページを完全に削除する。 */
export async function deleteWikiPage(id: number): Promise<void> {
  const response = await fetch(`/api/wiki-pages/${id}`, {
    method: "DELETE",
  });
  await throwIfResponseFailed(response, "Wikiページの削除に失敗しました");
}

/** 取り消せる直前の取り込み。 */
export interface ImportBatchSummary {
  id: number;
  term: number;
  username: string;
  recordCount: number;
  warlordCount: number;
  createdAt: string;
}

/** 取り消せる直前の取り込みを取得する（管理者のみ）。無ければ null。 */
export async function fetchLatestImport(): Promise<ImportBatchSummary | null> {
  const res = await fetch("/api/import-batches/latest", { cache: "no-store" });
  if (!res.ok) return null;
  const data = await readJsonResponse<{ batch?: ImportBatchSummary | null }>(
    res
  );
  return data?.batch ?? null;
}

/** 直前の取り込みを取り消す（管理者のみ）。 */
export async function undoImport(
  id: number
): Promise<{ deletedRecords: number; restoredWarlords: number }> {
  const res = await fetch(`/api/import-batches/latest?id=${id}`, {
    method: "DELETE",
  });
  const data = await readJsonResponse<{
    error?: unknown;
    deletedRecords?: number;
    restoredWarlords?: number;
  }>(res);
  if (!res.ok) {
    throw new Error(responseErrorMessage(data, "取り消しに失敗しました"));
  }
  return {
    deletedRecords: data?.deletedRecords ?? 0,
    restoredWarlords: data?.restoredWarlords ?? 0,
  };
}

/** 記録済みのエラー1件。 */
export interface ErrorLogEntry {
  id: number;
  source: string;
  scope: string;
  message: string;
  stack: string;
  url: string;
  userAgent: string;
  createdAt: string;
}

/** 記録済みのエラー一覧（管理者のみ）。 */
export async function fetchErrorLogs(): Promise<{
  last24h: number;
  errors: ErrorLogEntry[];
}> {
  const res = await fetch("/api/error-reports", { cache: "no-store" });
  await throwIfResponseFailed(res, "エラー記録の取得に失敗しました");
  return res.json();
}

/** エラー記録を全件消す（管理者のみ）。 */
export async function clearErrorLogs(): Promise<void> {
  const res = await fetch("/api/error-reports", { method: "DELETE" });
  await throwIfResponseFailed(res, "エラー記録の消去に失敗しました");
}

/** 死活監視エンドポイントの結果。 */
export async function fetchHealth(): Promise<{ ok: boolean; responseMs?: number }> {
  try {
    const res = await fetch("/api/health", { cache: "no-store" });
    const data = await readJsonResponse<{ responseMs?: number }>(res);
    return { ok: res.ok, responseMs: data?.responseMs };
  } catch {
    return { ok: false };
  }
}
