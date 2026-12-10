import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { makeErrorResponse } from "@/lib/apiError";
import { getSessionUser, requireAdmin } from "@/lib/authGuard";
import { saveImportBatch } from "@/lib/importBatch";
import { mergeWarlords, warlordKey } from "@/lib/storage";
import { battleKey } from "@/lib/parser";
import {
  STATE_IMMUTABLE_CACHE_CONTROL,
  TERM_REQUIRED_ERROR,
  parseTermParam,
  stateVersion,
} from "@/lib/stateVersion";
import {
  BODY_MUST_BE_OBJECT_ERROR,
  INVALID_JSON_BODY_ERROR,
  isObject,
  readJsonBody,
} from "@/lib/apiRequest";
import {
  warlordCoreRowToDto,
  type WarlordCoreRow,
} from "@/lib/warlordDto";
import type { BattleRecord, Warlord, WarlordMap } from "@/lib/types";

export const dynamic = "force-dynamic";

type WarlordRow = WarlordCoreRow & {
  household: string | null;
  term: number;
};

function rowToWarlord(r: WarlordRow): Warlord {
  return {
    ...warlordCoreRowToDto(r),
    household: r.household ?? undefined,
    term: r.term,
  };
}

function warlordToRow(w: Warlord) {
  return {
    name: w.name,
    household: w.household ?? null,
    faction: w.faction ?? null,
    type: w.type,
    branch: w.branch,
    unit: w.unit ?? null,
    battleAt: w.battleAt ?? null,
    lastActionAt: w.lastActionAt ?? null,
    actions: w.actions ?? [],
    term: w.term ?? 145,
    updatedAt: BigInt(w.updatedAt),
    // 能力値・自己PRは戦闘登録では変更しないが、既存値を保持するため書き戻す。
    power: w.power ?? null,
    intelligence: w.intelligence ?? null,
    leadership: w.leadership ?? null,
    politics: w.politics ?? null,
    strategy: w.strategy ?? null,
    selfPr: w.selfPr ?? null,
    statsRaw: w.statsRaw ?? null,
  };
}

/**
 * 武将を (name, term) キーの map で返す。names を渡すとその名前だけ、
 * term を渡すとその期だけを読む（応答は期ごと。全期の武将は返さない）。
 */
async function loadMap(
  filter: { names?: ReadonlySet<string>; term?: number }
): Promise<WarlordMap> {
  const { names, term } = filter;
  if (names?.size === 0) return {};
  const rows = await prisma.warlord.findMany({
    where: {
      ...(names ? { name: { in: Array.from(names) } } : {}),
      ...(term != null ? { term } : {}),
    },
  });
  const map: WarlordMap = {};
  // 同名でも期が違えば別レコード（その期の所属国を保持する）。
  for (const r of rows as WarlordRow[])
    map[warlordKey(r.name, r.term)] = rowToWarlord(r);
  return map;
}

async function loadLog(term: number): Promise<BattleRecord[]> {
  const rows = await prisma.battleRecord.findMany({
    where: { term },
    orderBy: { id: "asc" },
  });
  return rows.map((r) => ({
    id: r.id,
    line: r.raw || r.line,
    time: r.time ?? undefined,
    term: r.term,
    savedAt: Number(r.savedAt),
  }));
}

const errorResponse = makeErrorResponse("api/state");

function badRequest(message: string) {
  return NextResponse.json({ error: message }, { status: 400 });
}

/**
 * POST ボディを境界で検証する。受信 JSON の形を信頼せず、配列・必須フィールドを
 * 確認して不正なら 400 を返せるようにする（実行時例外による 500 を防ぐ）。
 */
function parseStateBody(
  body: unknown
): { warlords: Warlord[]; records: BattleRecord[] } | { error: string } {
  if (!isObject(body)) return { error: BODY_MUST_BE_OBJECT_ERROR };
  const warlords = body.warlords ?? [];
  const records = body.records ?? [];
  if (!Array.isArray(warlords)) return { error: "warlords は配列である必要があります" };
  if (!Array.isArray(records)) return { error: "records は配列である必要があります" };
  for (const w of warlords) {
    if (
      !isObject(w) ||
      typeof w.name !== "string" ||
      typeof w.type !== "string" ||
      typeof w.branch !== "string" ||
      typeof w.updatedAt !== "number"
    ) {
      return {
        error: "warlords の各要素には name/type/branch（文字列）と updatedAt（数値）が必要です",
      };
    }
  }
  for (const r of records) {
    if (!isObject(r) || typeof r.line !== "string") {
      return { error: "records の各要素には line（文字列）が必要です" };
    }
  }
  return { warlords: warlords as Warlord[], records: records as BattleRecord[] };
}

export async function GET(req: Request) {
  try {
    const term = parseTermParam(req);
    if (term == null) return badRequest(TERM_REQUIRED_ERROR);
    // URL の版（v）が現在の版と一致するときだけ長期キャッシュを許可する。
    // 版なし・不一致の応答をキャッシュさせると、古い内容が残り続けてしまう。
    const requested = new URL(req.url).searchParams.get("v");
    const current = requested ? await stateVersion(term) : null;
    const [db, log] = await Promise.all([loadMap({ term }), loadLog(term)]);
    return NextResponse.json(
      { db, log },
      {
        headers: {
          "Cache-Control":
            requested && requested === current
              ? STATE_IMMUTABLE_CACHE_CONTROL
              : "no-store",
        },
      }
    );
  } catch (err) {
    return errorResponse("GET", err);
  }
}

export async function POST(req: Request) {
  try {
    const denied = requireAdmin();
    if (denied) return denied;
    const responseTerm = parseTermParam(req);
    if (responseTerm == null) return badRequest(TERM_REQUIRED_ERROR);
    const bodyResult = await readJsonBody(req);
    if (!bodyResult.ok) {
      return badRequest(INVALID_JSON_BODY_ERROR);
    }
    const parsed = parseStateBody(bodyResult.value);
    if ("error" in parsed) return badRequest(parsed.error);
    const { warlords, records } = parsed;

    const changedNames = new Set(warlords.map((w) => w.name));
    // マージが参照するのは入力と同名の武将だけ。登録前の全件読み込みを避ける。
    const existing = await loadMap({ names: changedNames });
    const { map, added, updated } = mergeWarlords(existing, warlords);

    // 書き戻すのは入力に含まれた (name, term) のレコードだけ。
    const changedKeys = new Set(warlords.map((w) => warlordKey(w.name, w.term)));
    await prisma.$transaction(
      Array.from(changedKeys).map((key) => {
        const row = warlordToRow(map[key]);
        const { name: _n, term: _t, ...rest } = row;
        return prisma.warlord.upsert({
          where: { name_term: { name: row.name, term: row.term } },
          create: row,
          update: rest,
        });
      })
    );

    // 戦闘履歴に含まれる兵種名を兵種マスタへ自動登録（既存エントリは上書きしない）。
    const newUnitNames = Array.from(
      new Set(warlords.map((w) => w.unit).filter((u): u is string => !!u))
    );
    if (newUnitNames.length > 0) {
      await prisma.unitType.createMany({
        data: newUnitNames.map((name) => ({ name })),
        skipDuplicates: true,
      });
    }

    // 戦闘履歴の追加（戦闘の同一性キーをユニークキーにして重複排除）
    let logAdded = 0;
    let skipped = 0;
    // この取り込みで追加した履歴の目印。取り消しはこの値で対象を特定する。
    const now = Date.now();
    if (records.length > 0) {
      // 入力内の重複もまとめる（ターン数・URL の有無だけが違う同一戦闘も集約）
      const byKey = new Map<string, { raw: string; time?: string; term: number }>();
      for (const r of records) {
        const key = battleKey(r.line);
        if (!key) continue;
        if (!byKey.has(key)) byKey.set(key, { raw: r.line, time: r.time, term: r.term });
      }
      const data = Array.from(byKey.entries()).map(([key, v]) => ({
        line: key,
        raw: v.raw,
        time: v.time ?? null,
        term: v.term,
        savedAt: BigInt(now),
      }));
      const result = await prisma.battleRecord.createMany({
        data,
        skipDuplicates: true,
      });
      logAdded = result.count;
      skipped = data.length - logAdded;
    }

    // 直前の取り込みを取り消せるよう、取り込み前の武将を控える。
    // 控えの保存に失敗しても、登録そのものは成功として返す。
    if (changedKeys.size > 0 || logAdded > 0) {
      try {
        await saveImportBatch({
          savedAt: now,
          term: warlords[0]?.term ?? records[0]?.term ?? 0,
          username: getSessionUser()?.username ?? "",
          recordCount: logAdded,
          snapshots: Array.from(changedKeys).map((key) => ({
            name: map[key].name,
            term: map[key].term ?? 145,
            before: existing[key] ?? null,
          })),
        });
      } catch (err) {
        console.error("[api/state] 取り込みの控えを保存できませんでした:", err);
      }
    }

    // 応答は登録先の期の武将と戦闘履歴だけ（画面は期ごとに表示する）。
    const [db, log] = await Promise.all([
      loadMap({ term: responseTerm }),
      loadLog(responseTerm),
    ]);
    return NextResponse.json({ db, log, added, updated, logAdded, skipped });
  } catch (err) {
    return errorResponse("POST", err);
  }
}

export async function DELETE() {
  try {
    const denied = requireAdmin();
    if (denied) return denied;
    await prisma.battleRecord.deleteMany();
    await prisma.warlord.deleteMany();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return errorResponse("DELETE", err);
  }
}
