import { handleApi, readJson } from "@/server/core/http";
import { CoreError } from "@/server/core/errors";
import { clearedSessionCookie, demoActorAlias, isLocalDemoRequest, sessionCookie } from "@/server/core/session";
import { requireSameOrigin } from "@/server/core/http";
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

export async function DELETE(request: Request) {
  return handleApi(request, async () => {
    requireSameOrigin(request);
    const core = getCoreService();
    const actor = await core.sessions.requireSession(request);
    await core.sessions.revokeSession(actor);
    return { data: { revoked: true }, headers: { "Set-Cookie": clearedSessionCookie(request) } };
  });
}
