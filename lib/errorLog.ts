/**
 * エラーの記録（サーバー専用）。
 * API ルートの例外とブラウザから届いたエラーを ErrorLog テーブルへ残し、
 * 管理者が環境設定の「稼働状況とエラー」で確認できるようにする。
 *
 * 記録の失敗で本来の処理を止めないよう、すべて握りつぶす（DB 障害時は
 * そもそも書けないため、その検知は /api/health の外形監視に任せる）。
 */
import { prisma } from "./prisma";

export type ErrorSource = "server" | "client";

export interface ErrorReport {
  source: ErrorSource;
  scope?: string;
  message: string;
  stack?: string;
  url?: string;
  userAgent?: string;
}

/** 保存する期間（日）。これより古い記録は消す。 */
export const ERROR_LOG_RETENTION_DAYS = 30;
/** 同じ内容の通知を繰り返さない間隔（分）。 */
const NOTIFY_QUIET_MINUTES = 10;
/** 記録に使える時間（ミリ秒）。DB が詰まっていてもエラー応答を遅らせない。 */
const RECORD_TIMEOUT_MS = 1500;

const clip = (value: string | undefined, max: number) =>
  (value ?? "").slice(0, max);

/** 例外から記録用のメッセージとスタックを取り出す。 */
export function describeError(err: unknown): { message: string; stack: string } {
  if (err instanceof Error) {
    return { message: err.message || err.name, stack: err.stack ?? "" };
  }
  return { message: String(err), stack: "" };
}

/**
 * サーバーのエラーを外部（Discord / Slack 互換の Webhook）へ知らせる。
 * 環境変数 ERROR_WEBHOOK_URL が未設定なら何もしない。
 */
async function notify(report: ErrorReport): Promise<void> {
  const url = process.env.ERROR_WEBHOOK_URL;
  if (!url || report.source !== "server") return;
  const text = `[ONORE ANALYTICS] ${report.scope ?? ""} ${clip(report.message, 500)}`;
  await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    // Discord は content、Slack は text を読む。
    body: JSON.stringify({ content: text, text }),
  });
}

async function write(report: ErrorReport): Promise<void> {
  const message = clip(report.message, 1000) || "(no message)";
  const quietSince = new Date(Date.now() - NOTIFY_QUIET_MINUTES * 60 * 1000);
  const recentSame = await prisma.errorLog.count({
    where: { message, createdAt: { gte: quietSince } },
  });
  await prisma.errorLog.create({
    data: {
      source: report.source,
      scope: clip(report.scope, 200),
      message,
      stack: clip(report.stack, 4000),
      url: clip(report.url, 500),
      userAgent: clip(report.userAgent, 300),
    },
  });
  if (recentSame === 0) await notify(report);
  // 毎回は消さず、たまに古い記録を掃除する。
  if (Math.random() < 0.05) {
    await prisma.errorLog.deleteMany({
      where: {
        createdAt: {
          lt: new Date(
            Date.now() - ERROR_LOG_RETENTION_DAYS * 24 * 60 * 60 * 1000
          ),
        },
      },
    });
  }
}

/** エラーを記録する。失敗しても例外を出さず、一定時間で打ち切る。 */
export async function recordError(report: ErrorReport): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      write(report),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, RECORD_TIMEOUT_MS);
      }),
    ]);
  } catch (err) {
    console.error("[errorLog] 記録に失敗:", err);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
