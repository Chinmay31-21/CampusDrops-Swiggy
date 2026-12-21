import { handleApi } from "@/server/core/http";
import { getCoreService } from "@/server/core/service";


export async function GET(request: Request) {
  return handleApi(request, async () => {
    const core = getCoreService();
    const actor = await core.sessions.requireSession(request);
    return { data: await core.listRegularMenu(actor) };
  });
}
