import { getCoreService } from "@/server/core/service";
import { handleApi, parseTripMutation, readJson, requireIdempotencyKey, requirePathId, requireSameOrigin } from "@/server/core/http";

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return handleApi(request, async () => {
    requireSameOrigin(request);
    const { id } = await context.params;
    const tripId = requirePathId(id);
    const body = parseTripMutation(await readJson(request));
    const actor = await getCoreService().sessions.requireSession(request);
    const data = await getCoreService().dispatchTrip(actor, tripId, body, requireIdempotencyKey(request));
    return { data };
  });
}
