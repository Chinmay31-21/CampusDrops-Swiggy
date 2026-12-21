import { handleApi, readJson } from "@/server/core/http";
import { CoreError } from "@/server/core/errors";
import { demoActorAlias, isLocalDemoRequest, sessionCookie } from "@/server/core/session";
import { getCoreService } from "@/server/core/service";


export async function POST(request: Request) {
  return handleApi(request, async () => {
    if (!isLocalDemoRequest(request)) throw new CoreError("NOT_FOUND", "Local demo sessions are unavailable.");
    const body = await readJson(request);
    const actorAlias = demoActorAlias(body.actorAlias);
    const issued = await getCoreService().sessions.createDemoSession({ actorAlias });
    return {
      data: { session: issued.session, expiresAt: issued.expiresAt },
      headers: { "Set-Cookie": sessionCookie(issued.cookieValue, Date.parse(issued.expiresAt), request) },
    };
  });
}
