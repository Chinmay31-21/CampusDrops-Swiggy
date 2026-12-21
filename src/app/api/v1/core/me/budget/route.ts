import { handleApi, parseBudgetUpdate, readJson, requireSameOrigin } from "@/server/core/http";
import { getCoreService } from "@/server/core/service";


export async function PATCH(request: Request) {
  return handleApi(request, async () => {
    requireSameOrigin(request);
    const core = getCoreService();
    const actor = await core.sessions.requireSession(request);
    const input = parseBudgetUpdate(await readJson(request));
    return { data: await core.updateBudget(actor, input.budgetPaise, input.expectedVersion) };
  });
}
