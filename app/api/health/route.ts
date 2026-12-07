import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** DB の応答を待つ上限（ミリ秒）。 */
const DB_TIMEOUT_MS = 3000;

/**
 * 死活監視用のエンドポイント。外形監視サービスから定期的に叩く想定で、
 * アプリが応答でき DB に接続できれば 200、できなければ 503 を返す。
 * 内部情報は返さない（誰でも呼べるため）。
 */
export async function GET() {
  const startedAt = Date.now();
  let dbOk = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("timeout")), DB_TIMEOUT_MS);
      }),
    ]);
    dbOk = true;
  } catch (err) {
    console.error("[api/health] DB check failed:", err);
  } finally {
    if (timer) clearTimeout(timer);
  }
  return NextResponse.json(
    {
      status: dbOk ? "ok" : "error",
      db: dbOk ? "ok" : "error",
      responseMs: Date.now() - startedAt,
      time: new Date().toISOString(),
    },
    { status: dbOk ? 200 : 503, headers: { "Cache-Control": "no-store" } }
  );
}
