import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

/**
 * /api/state の応答を CDN とブラウザに長期キャッシュさせるときのヘッダー。
 * URL に版（v）を含めるため、内容が変われば URL も変わり、古い応答は使われない。
 */
export const STATE_IMMUTABLE_CACHE_CONTROL =
  "public, max-age=31536000, s-maxage=31536000, immutable";

/** 期の指定がないリクエストへ返すエラー文言。全期間の一括取得は提供しない。 */
export const TERM_REQUIRED_ERROR = "term（期番号）を指定してください";

/**
 * ?term=N クエリを検証して返す。正の整数のときだけ期番号を返し、
 * 未指定・不正値は undefined を返す。
 */
export function parseTermParam(req: Request): number | undefined {
  const raw = new URL(req.url).searchParams.get("term");
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

type BattleVersionRow = { term: number; n: number; max_id: number | null };
type WarlordVersionRow = { term: number; n: number; h: string | null };

/**
 * 期ごとの /api/state（その期の武将 + 戦闘履歴）の版。term を省略すると全期分を返す。
 *
 * 戦闘履歴は追加と削除しかなく id は再利用されないため、件数と最大 id の組で
 * 内容の変化を検出できる。武将は能力値などが上書きされるので行の内容から求める。
 * 期ごとに求めるので、ある期の取り込みで他の期の版（キャッシュ）は変わらない。
 */
export async function stateVersions(term?: number): Promise<Map<number, string>> {
  const battleWhere = term != null ? Prisma.sql`WHERE "term" = ${term}` : Prisma.empty;
  const warlordWhere = term != null ? Prisma.sql`WHERE w."term" = ${term}` : Prisma.empty;
  const [battles, warlords] = await Promise.all([
    prisma.$queryRaw<BattleVersionRow[]>`
      SELECT "term", count(*)::int AS n, max("id")::int AS max_id
      FROM "BattleRecord" ${battleWhere}
      GROUP BY "term"
    `,
    prisma.$queryRaw<WarlordVersionRow[]>`
      SELECT w."term", count(*)::int AS n,
             md5(string_agg(md5(w::text), '' ORDER BY w."name")) AS h
      FROM "Warlord" w ${warlordWhere}
      GROUP BY w."term"
    `,
  ]);
  const battleByTerm = new Map(battles.map((b) => [Number(b.term), b]));
  const warlordByTerm = new Map(warlords.map((w) => [Number(w.term), w]));
  const terms = new Set([...battleByTerm.keys(), ...warlordByTerm.keys()]);
  if (term != null) terms.add(term);
  const versions = new Map<number, string>();
  for (const t of terms) {
    const b = battleByTerm.get(t);
    const w = warlordByTerm.get(t);
    versions.set(
      t,
      [b?.n ?? 0, b?.max_id ?? 0, w?.n ?? 0, (w?.h ?? "").slice(0, 16)].join("-")
    );
  }
  return versions;
}

/** 指定した期の /api/state の版。 */
export async function stateVersion(term: number): Promise<string> {
  return (await stateVersions(term)).get(term)!;
}
