import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { makeErrorResponse } from "@/lib/apiError";
import { requireAdmin } from "@/lib/authGuard";
import { isObject, readJsonBody } from "@/lib/apiRequest";
import { recordError } from "@/lib/errorLog";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const errorResponse = makeErrorResponse("api/error-reports");

/** 一覧で返す件数。 */
const LIST_LIMIT = 50;
/** ブラウザからの報告を受け付ける上限（1分あたり・全体）。大量送信で埋められないようにする。 */
const CLIENT_REPORTS_PER_MINUTE = 30;

const text = (value: unknown) => (typeof value === "string" ? value : undefined);

/** 記録済みのエラーを新しい順に返す（管理者のみ）。 */
export async function GET() {
  try {
    const denied = requireAdmin();
    if (denied) return denied;
    const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
    const [errors, last24h] = await Promise.all([
      prisma.errorLog.findMany({
        orderBy: { id: "desc" },
        take: LIST_LIMIT,
      }),
      prisma.errorLog.count({ where: { createdAt: { gte: dayAgo } } }),
    ]);
    return NextResponse.json({
      last24h,
      errors: errors.map((e) => ({
        id: e.id,
        source: e.source,
        scope: e.scope,
        message: e.message,
        stack: e.stack,
        url: e.url,
        userAgent: e.userAgent,
        createdAt: e.createdAt.toISOString(),
      })),
    });
  } catch (err) {
    return errorResponse("GET", err);
  }
}

/**
 * ブラウザで起きたエラーを受け取って記録する（未ログインでも送れる）。
 * 誰でも呼べるため、長さを切り詰め、短時間の大量送信は受け付けない。
 */
export async function POST(req: Request) {
  try {
    const body = await readJsonBody(req);
    if (!body.ok || !isObject(body.value)) {
      return NextResponse.json({ error: "不正なリクエストです" }, { status: 400 });
    }
    const message = text(body.value.message)?.trim();
    if (!message) {
      return NextResponse.json({ error: "message が必要です" }, { status: 400 });
    }
    const recent = await prisma.errorLog.count({
      where: {
        source: "client",
        createdAt: { gte: new Date(Date.now() - 60 * 1000) },
      },
    });
    if (recent >= CLIENT_REPORTS_PER_MINUTE) {
      return NextResponse.json({ ok: false }, { status: 429 });
    }
    await recordError({
      source: "client",
      scope: text(body.value.scope),
      message,
      stack: text(body.value.stack),
      url: text(body.value.url),
      userAgent: req.headers.get("user-agent") ?? undefined,
    });
    return NextResponse.json({ ok: true });
  } catch (err) {
    // ここで errorResponse を使うと、記録できない状況で記録を重ねてしまう。
    console.error("[api/error-reports] POST failed:", err);
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}

/** 記録を全件消す（管理者のみ）。 */
export async function DELETE() {
  try {
    const denied = requireAdmin();
    if (denied) return denied;
    const result = await prisma.errorLog.deleteMany();
    return NextResponse.json({ ok: true, deleted: result.count });
  } catch (err) {
    return errorResponse("DELETE", err);
  }
}
