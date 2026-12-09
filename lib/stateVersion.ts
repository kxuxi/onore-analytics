import { prisma } from "@/lib/prisma";

/**
 * /api/state の応答を CDN とブラウザに長期キャッシュさせるときのヘッダー。
 * URL に版（v）を含めるため、内容が変われば URL も変わり、古い応答は使われない。
 */
export const STATE_IMMUTABLE_CACHE_CONTROL =
  "public, max-age=31536000, s-maxage=31536000, immutable";

/**
 * ?term=N クエリを検証して返す。正の整数のときのみその期で絞り込み、
 * 未指定・"all"・不正値は undefined（全期間）を返す（既存 client との後方互換）。
 */
export function parseTermParam(req: Request): number | undefined {
  const raw = new URL(req.url).searchParams.get("term");
  if (!raw || raw === "all") return undefined;
  const n = Number(raw);
  return Number.isInteger(n) && n > 0 ? n : undefined;
}

/**
 * /api/state（武将DB全件 + 指定期の戦闘履歴）の内容を表す版。
 *
 * 戦闘履歴は追加と削除しかなく id は再利用されないため、件数と最大 id の組で
 * 内容の変化を検出できる。武将は能力値などが上書きされるので行の内容から求める。
 * いずれも本体の取得（数MB）に比べて十分軽い。
 */
export async function stateVersion(term?: number): Promise<string> {
  const [battles, warlords] = await Promise.all([
    prisma.battleRecord.aggregate({
      where: term != null ? { term } : undefined,
      _count: { _all: true },
      _max: { id: true },
    }),
    prisma.$queryRaw<{ n: number; h: string }[]>`
      SELECT count(*)::int AS n,
             coalesce(md5(string_agg(md5(w::text), '' ORDER BY w."name", w."term")), '') AS h
      FROM "Warlord" w
    `,
  ]);
  const w = warlords[0] ?? { n: 0, h: "" };
  return [
    battles._count._all,
    battles._max.id ?? 0,
    w.n,
    w.h.slice(0, 16),
  ].join("-");
}
