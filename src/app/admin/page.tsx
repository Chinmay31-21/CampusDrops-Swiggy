import { headers } from "next/headers";
import { AdminConsole } from "@/components/admin/AdminConsole";
import { LiveAdminConsole } from "@/components/admin/LiveAdminConsole";
import { CoreError } from "@/server/core/errors";
import { getCoreService } from "@/server/core/service";
import { SIMULATED_FIXTURE_SNAPSHOT } from "@/server/ops/fixtures";
import { getOpsService } from "@/server/ops/service";

export const instant = false;

export default async function AdminPage({
  searchParams,
}: {
  searchParams?: Promise<{ mode?: string }>;
}) {
  const params = searchParams ? await searchParams : {};
  const wantFixturePreview =
    params.mode === "fixture" && process.env.NODE_ENV !== "production";

  if (wantFixturePreview) {
    return <AdminConsole snapshot={SIMULATED_FIXTURE_SNAPSHOT} initialViewState="ready" />;
  }

  const requestHeaders = await headers();
  const cookie = requestHeaders.get("cookie") ?? "";

  let dashboard: Awaited<ReturnType<ReturnType<typeof getOpsService>["getDashboardData"]>> | null =
    null;
  let errorMessage: string | null = null;

  try {
    const request = new Request("http://localhost/admin", { headers: { cookie } });
    const actor = await getCoreService().sessions.requireSession(request);
    if (actor.role !== "ADMIN") {
      throw new CoreError("ACCESS_DENIED", "This session does not have an active ADMIN role.");
    }
    dashboard = await getOpsService().getDashboardData(actor);
  } catch (error) {
    errorMessage =
      error instanceof CoreError && error.code === "ACCESS_DENIED"
        ? "This session does not have an active ADMIN role. Student and restaurant sessions cannot access /admin."
        : "Create a local ADMIN_01 demo session (POST /api/v1/core/demo/session), then refresh this page.";
  }

  if (dashboard && !errorMessage) {
    return <LiveAdminConsole initialDashboard={dashboard} />;
  }

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-4 py-12 sm:px-6">
      <p className="text-sm font-semibold uppercase tracking-wide text-[var(--orange)]">
        Campus Drops · local operations
      </p>
      <h1 className="mt-2 text-3xl font-bold">Admin operations</h1>
      <p className="mt-4 rounded-xl border border-[var(--line)] bg-[var(--surface)] p-5">
        {errorMessage}
      </p>
      {process.env.NODE_ENV !== "production" && (
        <p className="mt-4 text-sm text-[var(--muted)]">
          For offline UI review without a live SQLite session, open{" "}
          <a href="/admin?mode=fixture" className="underline text-[var(--accent)]">
            /admin?mode=fixture
          </a>
          .
        </p>
      )}
    </main>
  );
}
