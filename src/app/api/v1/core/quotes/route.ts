import { handleApi, parseQuoteRequest, readJson, requireIdempotencyKey, requireSameOrigin } from "@/server/core/http";
import { getCoreService } from "@/server/core/service";


export async function POST(request: Request) {
  return handleApi(request, async () => {
    requireSameOrigin(request);
    const core = getCoreService();
    const actor = await core.sessions.requireSession(request);
    const quoteRequest = parseQuoteRequest(await readJson(request));
    const requestKey = requireIdempotencyKey(request);
    return { data: await core.createQuote(actor, quoteRequest, requestKey) };
  });
}
