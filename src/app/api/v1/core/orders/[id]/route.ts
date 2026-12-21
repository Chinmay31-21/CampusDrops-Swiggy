import { handleApi, requirePathId } from "@/server/core/http";
import { getCoreService } from "@/server/core/service";


export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  return handleApi(request, async () => {
    const { id } = await context.params;
    const core = getCoreService();
    const actor = await core.sessions.requireSession(request);
    return { data: await core.getOrder(actor, requirePathId(id)) };
  });
}
