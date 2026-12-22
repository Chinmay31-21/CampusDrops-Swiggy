import { requirePathId } from "@/server/core/http";
import { getCoreService } from "@/server/core/service";
import { handleOpsApi } from "@/server/ops/http";
import { getOpsService } from "@/server/ops/service";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handleOpsApi(request, async () => {
    const actor = await getCoreService().sessions.requireSession(request);
    const { id } = await context.params;
    const data = await getOpsService().getProposal(actor, requirePathId(id));
    return { data };
  });
}
