import {
  readJson,
  requireIdempotencyKey,
  requirePathId,
  requireSameOrigin,
} from "@/server/core/http";
import { getCoreService } from "@/server/core/service";
import { handleOpsApi } from "@/server/ops/http";
import { getOpsService } from "@/server/ops/service";
import type { UpdateTicketInput } from "@/server/ops/types";

export async function GET(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handleOpsApi(request, async () => {
    const actor = await getCoreService().sessions.requireSession(request);
    const { id } = await context.params;
    const data = await getOpsService().getTicket(actor, requirePathId(id));
    return { data };
  });
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handleOpsApi(request, async () => {
    requireSameOrigin(request);
    const actor = await getCoreService().sessions.requireSession(request);
    const key = requireIdempotencyKey(request);
    const { id } = await context.params;
    const body = (await readJson(request)) as unknown as UpdateTicketInput;
    const data = await getOpsService().updateTicketStatus(actor, requirePathId(id), body, key);
    return { data };
  });
}
