import { handleApi, parseAdvanceClock, readJson, requireSameOrigin } from "@/server/core/http";
import { getCoreService } from "@/server/core/service";


export async function POST(request: Request) {
  return handleApi(request, async () => {
    requireSameOrigin(request);
    const core = getCoreService();
    const actor = await core.sessions.requireSession(request);
    const payload = parseAdvanceClock(await readJson(request));
    return { data: await core.advanceDemoClock(actor, payload) };
  });
}
