import { CoreError } from "@/server/core/errors";
import { handleApi, parseAdvanceClock, readJson, requireSameOrigin } from "@/server/core/http";
import { getCoreService } from "@/server/core/service";
import { isLocalDemoRequest } from "@/server/core/session";


export async function POST(request: Request) {
  return handleApi(request, async () => {
    if (!isLocalDemoRequest(request)) throw new CoreError("NOT_FOUND", "Demo clock controls are unavailable.");
    requireSameOrigin(request);
    const core = getCoreService();
    const actor = await core.sessions.requireSession(request);
    const payload = parseAdvanceClock(await readJson(request));
    return { data: await core.advanceDemoClock(actor, payload) };
  });
}
