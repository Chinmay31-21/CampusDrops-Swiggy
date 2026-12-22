import { getCoreService } from "@/server/core/service";
import { handleApi, parseRestaurantTransition, readJson, requireIdempotencyKey, requirePathId, requireSameOrigin } from "@/server/core/http";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return handleApi(request, async () => {
    requireSameOrigin(request);
    const { id } = await context.params;
    const dropId = requirePathId(id);
    const body = parseRestaurantTransition(await readJson(request));
    const actor = await getCoreService().sessions.requireSession(request);
    const data = await getCoreService().transitionRestaurantDrop(actor, dropId, body, requireIdempotencyKey(request));
    return { data };
  });
}
