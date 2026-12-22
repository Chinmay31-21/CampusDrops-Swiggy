import { getCoreService } from "@/server/core/service";
import { handleApi, parseRedeemPickup, readJson, requireIdempotencyKey, requireSameOrigin } from "@/server/core/http";

export async function POST(request: Request) {
  return handleApi(request, async () => {
    requireSameOrigin(request);
    const body = parseRedeemPickup(await readJson(request));
    const core = getCoreService();
    const actor = await core.sessions.requireSession(request);
    return { data: await core.redeemPickup(actor, body, requireIdempotencyKey(request)) };
  });
}
