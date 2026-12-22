import { getCoreService } from "@/server/core/service";
import { handleApi, requireIdempotencyKey, requirePathId, requireSameOrigin } from "@/server/core/http";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return handleApi(request, async () => {
    requireSameOrigin(request);
    const { id } = await context.params;
    const orderId = requirePathId(id);
    const core = getCoreService();
    const actor = await core.sessions.requireSession(request);
    return { data: await core.issuePickupCredential(actor, orderId, requireIdempotencyKey(request)) };
  });
}
