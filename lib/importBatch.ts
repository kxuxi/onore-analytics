/**
 * 「直前の取り込みを取り消す」ための控え（サーバー専用）。
 *
 * 戦闘履歴の登録1回ごとに、追加した履歴の目印（savedAt）と、取り込み前の武将の
 * 状態を残す。取り消しでは、その回に追加した履歴を消し、武将を取り込み前へ戻す。
 */
import type { Prisma } from "@prisma/client";
import { prisma } from "./prisma";
import type { Warlord } from "./types";

/** 取り込み前の武将1人分。before が null なら、その取り込みで新しく作られた。 */
export interface WarlordSnapshot {
  name: string;
  term: number;
  before: Warlord | null;
}

/** 控えを残す取り込み回数。これより古い回は取り消せない。 */
export const IMPORT_BATCH_KEEP = 10;

export interface ImportBatchSummary {
  id: number;
  term: number;
  username: string;
  recordCount: number;
  warlordCount: number;
  createdAt: string;
}

/** 取り込み1回分の控えを残す。古い控えは捨てる。 */
export async function saveImportBatch(input: {
  savedAt: number;
  term: number;
  username: string;
  recordCount: number;
  snapshots: WarlordSnapshot[];
}): Promise<void> {
  await prisma.importBatch.create({
    data: {
      savedAt: BigInt(input.savedAt),
      term: input.term,
      username: input.username,
      recordCount: input.recordCount,
      warlordsBefore: input.snapshots as unknown as Prisma.InputJsonValue,
    },
  });
  const stale = await prisma.importBatch.findMany({
    orderBy: { id: "desc" },
    skip: IMPORT_BATCH_KEEP,
    select: { id: true },
  });
  if (stale.length > 0) {
    await prisma.importBatch.deleteMany({
      where: { id: { in: stale.map((b) => b.id) } },
    });
  }
}

function snapshotsOf(value: unknown): WarlordSnapshot[] {
  return Array.isArray(value) ? (value as WarlordSnapshot[]) : [];
}

/** まだ取り消していない、いちばん新しい取り込み。無ければ null。 */
export async function latestImportBatch(): Promise<ImportBatchSummary | null> {
  const batch = await prisma.importBatch.findFirst({
    where: { undoneAt: null },
    orderBy: { id: "desc" },
  });
  if (!batch) return null;
  return {
    id: batch.id,
    term: batch.term,
    username: batch.username,
    recordCount: batch.recordCount,
    warlordCount: snapshotsOf(batch.warlordsBefore).length,
    createdAt: batch.createdAt.toISOString(),
  };
}

export type UndoImportResult =
  | { ok: true; deletedRecords: number; restoredWarlords: number }
  | { ok: false; reason: "not-latest" };

/**
 * 取り込みを取り消す。対象は「まだ取り消していない、いちばん新しい取り込み」に限る
 * （それより前の回を先に戻すと、後の回が控えた状態と食い違うため）。
 *
 * - その回に追加した戦闘履歴を消す。
 * - 武将は、戦闘の取り込みで変わる項目（国・タイプ・兵種・行動時刻など）だけを戻す。
 *   取り込み後に入れた能力値は消さない。
 * - その回で新しく作られた武将は消す。ただし後から能力値が入っていれば残す。
 */
export async function undoImportBatch(id: number): Promise<UndoImportResult> {
  const batch = await prisma.importBatch.findFirst({
    where: { undoneAt: null },
    orderBy: { id: "desc" },
  });
  if (!batch || batch.id !== id) return { ok: false, reason: "not-latest" };

  const snapshots = snapshotsOf(batch.warlordsBefore);
  const [deleted] = await prisma.$transaction([
    prisma.battleRecord.deleteMany({ where: { savedAt: batch.savedAt } }),
    ...snapshots.map(({ name, term, before }) =>
      before
        ? prisma.warlord.updateMany({
            where: { name, term },
            data: {
              household: before.household ?? null,
              faction: before.faction ?? null,
              type: before.type,
              branch: before.branch,
              unit: before.unit ?? null,
              battleAt: before.battleAt ?? null,
              lastActionAt: before.lastActionAt ?? null,
              actions: before.actions ?? [],
              updatedAt: BigInt(before.updatedAt),
            },
          })
        : prisma.warlord.deleteMany({
            where: {
              name,
              term,
              power: null,
              intelligence: null,
              leadership: null,
              politics: null,
              strategy: null,
              maxTroops: null,
              selfPr: null,
            },
          })
    ),
    prisma.importBatch.update({
      where: { id: batch.id },
      data: { undoneAt: new Date() },
    }),
  ]);
  return {
    ok: true,
    deletedRecords: (deleted as { count: number }).count,
    restoredWarlords: snapshots.length,
  };
}
