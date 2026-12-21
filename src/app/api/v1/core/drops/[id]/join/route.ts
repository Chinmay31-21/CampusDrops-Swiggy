import { handleApi, parseJoinRequest, readJson, requireIdempotencyKey, requirePathId, requireSameOrigin } from "@/server/core/http";
import { getCoreService } from "@/server/core/service";


export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  return handleApi(request, async () => {
    requireSameOrigin(request);
    const { id } = await context.params;
    const core = getCoreService();
    const actor = await core.sessions.requireSession(request);
    const joinRequest = parseJoinRequest(await readJson(request));
    const requestKey = requireIdempotencyKey(request);
    return { data: await core.joinDrop(actor, requirePathId(id), joinRequest, requestKey) };
  });
}
