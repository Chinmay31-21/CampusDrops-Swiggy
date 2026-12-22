import { getCoreService } from "@/server/core/service";
import { handleOpsApi } from "@/server/ops/http";
import { getOpsService } from "@/server/ops/service";

export async function GET(request: Request) {
  return handleOpsApi(request, async () => {
    const actor = await getCoreService().sessions.requireSession(request);
    const url = new URL(request.url);
    const campusId = url.searchParams.get("campusId") ?? undefined;
    const after = url.searchParams.get("after") ?? undefined;
    const data = await getOpsService().getActivity(actor, campusId, after);
    return { data };
  });
}
