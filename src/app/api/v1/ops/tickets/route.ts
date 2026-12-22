import { readJson, requireIdempotencyKey, requireSameOrigin } from "@/server/core/http";
import { getCoreService } from "@/server/core/service";
import { handleOpsApi } from "@/server/ops/http";
import { getOpsService } from "@/server/ops/service";
import type { CreateTicketInput } from "@/server/ops/types";

export async function GET(request: Request) {
  return handleOpsApi(request, async () => {
    const actor = await getCoreService().sessions.requireSession(request);
    const url = new URL(request.url);
    const role = url.searchParams.get("role");
    const roleFilter =
      role === "STUDENT" || role === "RESTAURANT" ? role : "ALL";
    const data = await getOpsService().listTickets(actor, roleFilter);
    return { data };
  });
}

export async function POST(request: Request) {
  return handleOpsApi(request, async () => {
    requireSameOrigin(request);
    const actor = await getCoreService().sessions.requireSession(request);
    const key = requireIdempotencyKey(request);
    const body = (await readJson(request)) as unknown as CreateTicketInput;
    const data = await getOpsService().createTicket(actor, body, key);
    return { data, status: 201 };
  });
}
