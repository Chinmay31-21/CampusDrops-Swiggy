import { readJson, requireIdempotencyKey, requireSameOrigin } from "@/server/core/http";
import { getCoreService } from "@/server/core/service";
import { handleOpsApi } from "@/server/ops/http";
import { getOpsService } from "@/server/ops/service";
import type { CreateProposalInput } from "@/server/ops/types";

export async function GET(request: Request) {
  return handleOpsApi(request, async () => {
    const actor = await getCoreService().sessions.requireSession(request);
    const url = new URL(request.url);
    const status = url.searchParams.get("status") ?? undefined;
    const data = await getOpsService().listProposals(actor, status);
    return { data };
  });
}

export async function POST(request: Request) {
  return handleOpsApi(request, async () => {
    requireSameOrigin(request);
    const actor = await getCoreService().sessions.requireSession(request);
    const key = requireIdempotencyKey(request);
    const body = (await readJson(request)) as unknown as CreateProposalInput | Record<string, unknown>;
    const data = await getOpsService().createProposal(actor, body, key);
    return { data, status: 201 };
  });
}
