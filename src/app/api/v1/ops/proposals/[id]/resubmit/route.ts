import {
  readJson,
  requireIdempotencyKey,
  requirePathId,
  requireSameOrigin,
} from "@/server/core/http";
import { getCoreService } from "@/server/core/service";
import { handleOpsApi } from "@/server/ops/http";
import { getOpsService } from "@/server/ops/service";
import type { ResubmitProposalInput } from "@/server/ops/types";

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
) {
  return handleOpsApi(request, async () => {
    requireSameOrigin(request);
    const actor = await getCoreService().sessions.requireSession(request);
    const key = requireIdempotencyKey(request);
    const { id } = await context.params;
    const body = (await readJson(request)) as unknown as ResubmitProposalInput;
    const data = await getOpsService().resubmitProposal(actor, requirePathId(id), body, key);
    return { data };
  });
}
