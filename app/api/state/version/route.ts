import { NextResponse } from "next/server";
import { makeErrorResponse } from "@/lib/apiError";
import { parseTermParam, stateVersion } from "@/lib/stateVersion";

export const dynamic = "force-dynamic";

const errorResponse = makeErrorResponse("api/state/version");

/**
 * /api/state の内容の版を返す軽量エンドポイント。
 * クライアントはこの版を /api/state の URL に付け、本体を長期キャッシュから読む。
 */
export async function GET(req: Request) {
  try {
    const version = await stateVersion(parseTermParam(req));
    return NextResponse.json(
      { version },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    return errorResponse("GET", err);
  }
}
