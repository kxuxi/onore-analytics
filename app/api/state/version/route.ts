import { NextResponse } from "next/server";
import { makeErrorResponse } from "@/lib/apiError";
import { parseTermParam, stateVersion, stateVersions } from "@/lib/stateVersion";

export const dynamic = "force-dynamic";

const errorResponse = makeErrorResponse("api/state/version");

/**
 * /api/state の内容の版を返す軽量エンドポイント。
 * クライアントはこの版を /api/state の URL に付け、本体を長期キャッシュから読む。
 *
 * - `?term=N`: その期の版 `{ version }`
 * - 期の指定なし: 全期の版 `{ versions: { [term]: version } }`（全期を順に読むとき用）
 */
export async function GET(req: Request) {
  try {
    const term = parseTermParam(req);
    const body =
      term != null
        ? { version: await stateVersion(term) }
        : { versions: Object.fromEntries(await stateVersions()) };
    return NextResponse.json(body, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return errorResponse("GET", err);
  }
}
