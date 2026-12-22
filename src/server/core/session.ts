import "server-only";
import { createHash, randomBytes } from "node:crypto";
import {
  DEMO_ACTOR_ALIASES,
  DEMO_SESSION_COOKIE_NAME,
  type CreateDemoSessionRequest,
  type DemoActorAlias,
  type Session,
} from "@/contracts/v1";
import type { AuthorizedSession, IssuedDemoSession, SessionAuthority } from "./ports";
import { CoreError } from "./errors";
import type { SqliteDatabase } from "./sqlite.mjs";

type PrincipalRow = {
  profile_id: string;
  role: "STUDENT" | "RESTAURANT" | "ADMIN";
  campus_id: string;
  branch_id: string | null;
  budget_paise: number | null;
  preference_version: number;
};

type AuthenticatedRow = PrincipalRow & {
  token_hash: string;
  expires_at_ms: number;
  profile_active: number;
  campus_active: number;
  role_active: number;
  membership_verified: number;
  membership_expires_at_ms: number | null;
  partnership_active: number;
};

export const DEMO_SESSION_LIFETIME_MS = 12 * 60 * 60 * 1000;

export function isLocalDemoRequest(request: Request): boolean {
  if (process.env.ENABLE_DEMO_SESSIONS !== "1") return false;
  try {
    const url = new URL(request.url);
    const hostname = url.hostname.toLowerCase();
    const loopback = hostname === "localhost" || hostname === "127.0.0.1" || hostname === "[::1]" || hostname === "::1";
    if (!loopback) return false;
    const origin = request.headers.get("origin");
    return origin === null || new URL(origin).origin === url.origin;
  } catch {
    return false;
  }
}

export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) return;
  try {
    if (new URL(origin).origin !== new URL(request.url).origin) {
      throw new CoreError("ACCESS_DENIED", "Cross-origin request denied.");
    }
  } catch (error) {
    if (error instanceof CoreError) throw error;
    throw new CoreError("ACCESS_DENIED", "Cross-origin request denied.");
  }
}

export function sessionCookie(token: string, expiresAtMs: number, request: Request): string {
  const maxAge = Math.max(0, Math.floor((expiresAtMs - Date.now()) / 1000));
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${DEMO_SESSION_COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function clearedSessionCookie(request: Request): string {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${DEMO_SESSION_COOKIE_NAME}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0${secure}`;
}

export class SqliteSessionAuthority implements SessionAuthority {
  constructor(private readonly database: SqliteDatabase) {}

  async requireSession(request: Request): Promise<AuthorizedSession> {
    const token = readCookie(request.headers.get("cookie"), DEMO_SESSION_COOKIE_NAME);
    if (!token) throw new CoreError("AUTH_REQUIRED", "Create or select a local demo session first.");
    const tokenHash = digest(token);
    const now = Date.now();
    const row = await this.database.read(async tx => tx.get<AuthenticatedRow>(
      `SELECT
        s.token_hash, s.profile_id, s.role, s.campus_id, s.branch_id, s.expires_at_ms,
        p.budget_paise, p.preference_version, p.is_active AS profile_active,
        c.is_active AS campus_active,
        EXISTS(
          SELECT 1 FROM role_assignments ra
          WHERE ra.profile_id = s.profile_id AND ra.role = s.role
            AND ra.campus_id = s.campus_id AND ra.branch_id IS s.branch_id
            AND ra.is_active = 1 AND (ra.expires_at_ms IS NULL OR ra.expires_at_ms > ?)
        ) AS role_active,
        EXISTS(
          SELECT 1 FROM campus_memberships cm
          WHERE cm.profile_id = s.profile_id AND cm.campus_id = s.campus_id
            AND cm.status = 'VERIFIED' AND (cm.expires_at_ms IS NULL OR cm.expires_at_ms > ?)
        ) AS membership_verified,
        (SELECT cm.expires_at_ms FROM campus_memberships cm
          WHERE cm.profile_id = s.profile_id AND cm.campus_id = s.campus_id
            AND cm.status = 'VERIFIED' LIMIT 1) AS membership_expires_at_ms,
        CASE WHEN s.role = 'RESTAURANT' THEN EXISTS(
          SELECT 1 FROM restaurant_campuses rc
          WHERE rc.branch_id = s.branch_id AND rc.campus_id = s.campus_id AND rc.status = 'ACTIVE'
        ) ELSE 1 END AS partnership_active
      FROM user_sessions s
      JOIN profiles p ON p.id = s.profile_id
      JOIN campuses c ON c.id = s.campus_id
      WHERE s.token_hash = ? AND s.revoked_at_ms IS NULL AND s.expires_at_ms > ?`,
      now,
      now,
      tokenHash,
      now,
    ));
    if (!row || !row.profile_active || !row.campus_active || !row.role_active || !row.partnership_active) {
      throw new CoreError("AUTH_REQUIRED", "This demo session is invalid or expired.");
    }
    if (row.role === "STUDENT" && !row.membership_verified) {
      throw new CoreError("ACCESS_DENIED", "Verified campus membership is required.");
    }
    const campusIds = row.role === "ADMIN"
      ? await this.database.read(async tx => tx.all<{ campus_id: string }>(
          `SELECT ra.campus_id FROM role_assignments ra
           JOIN campuses c ON c.id = ra.campus_id AND c.is_active = 1
           WHERE ra.profile_id = ? AND ra.role = 'ADMIN' AND ra.is_active = 1
             AND (ra.expires_at_ms IS NULL OR ra.expires_at_ms > ?)
           ORDER BY ra.campus_id`,
          row.profile_id,
          now,
        ).map(item => item.campus_id))
      : [row.campus_id];
    return {
      sessionId: row.token_hash,
      userId: row.profile_id,
      role: row.role,
      campusIds,
      ...(row.branch_id ? { branchId: row.branch_id } : {}),
      verifiedStudent: row.role === "STUDENT" && Boolean(row.membership_verified)
        && (row.membership_expires_at_ms === null || row.membership_expires_at_ms > now),
      ...(row.role === "STUDENT" ? { budgetPaise: row.budget_paise, preferenceVersion: row.preference_version } : {}),
      expiresAt: new Date(row.expires_at_ms).toISOString(),
    };
  }

  async createDemoSession(input: CreateDemoSessionRequest): Promise<IssuedDemoSession> {
    if (!(DEMO_ACTOR_ALIASES as readonly string[]).includes(input.actorAlias)) {
      throw new CoreError("INVALID_REQUEST", "Unknown local demo actor.");
    }
    const token = randomBytes(32).toString("base64url");
    const tokenHash = digest(token);
    const createdAtMs = Date.now();
    const expiresAtMs = createdAtMs + DEMO_SESSION_LIFETIME_MS;
    const sessionData = await this.database.transaction(async tx => {
      const actor = tx.get<PrincipalRow & { is_active: number; profile_is_active: number; campus_active: number; partnership_active: number }>(
        `SELECT dp.profile_id, dp.role, dp.campus_id, dp.branch_id, p.budget_paise,
                p.preference_version, dp.is_active, p.is_active AS profile_is_active,
                c.is_active AS campus_active,
                CASE WHEN dp.role = 'RESTAURANT' THEN EXISTS(
                  SELECT 1 FROM restaurant_campuses rc
                  WHERE rc.branch_id = dp.branch_id AND rc.campus_id = dp.campus_id AND rc.status = 'ACTIVE'
                ) ELSE 1 END AS partnership_active
         FROM demo_principals dp JOIN profiles p ON p.id = dp.profile_id
         JOIN campuses c ON c.id = dp.campus_id
         WHERE dp.alias = ? AND dp.is_active = 1 AND p.is_active = 1`,
        input.actorAlias,
      );
      if (!actor) throw new CoreError("NOT_FOUND", "Local demo actor not found.");
      if (!actor.campus_active || !actor.partnership_active) {
        throw new CoreError("ACCESS_DENIED", "Demo actor has no active campus or branch scope.");
      }
      const roleActive = tx.get<{ present: number }>(
        `SELECT EXISTS(
          SELECT 1 FROM role_assignments
          WHERE profile_id = ? AND role = ? AND campus_id = ? AND branch_id IS ? AND is_active = 1
            AND (expires_at_ms IS NULL OR expires_at_ms > ?)
        ) AS present`,
        actor.profile_id,
        actor.role,
        actor.campus_id,
        actor.branch_id,
        createdAtMs,
      )?.present;
      if (!roleActive) throw new CoreError("ACCESS_DENIED", "Demo actor has no active role assignment.");
      if (actor.role === "STUDENT") {
        const verified = tx.get<{ present: number }>(
          `SELECT EXISTS(SELECT 1 FROM campus_memberships
           WHERE profile_id = ? AND campus_id = ? AND status = 'VERIFIED'
             AND (expires_at_ms IS NULL OR expires_at_ms > ?)) AS present`,
          actor.profile_id,
          actor.campus_id,
          createdAtMs,
        )?.present;
        if (!verified) throw new CoreError("ACCESS_DENIED", "Verified campus membership is required.");
      }
      tx.run(
        `INSERT INTO user_sessions(token_hash, profile_id, role, campus_id, branch_id, created_at_ms, expires_at_ms)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        tokenHash,
        actor.profile_id,
        actor.role,
        actor.campus_id,
        actor.branch_id,
        createdAtMs,
        expiresAtMs,
      );
      return actor;
    });
    const session: AuthorizedSession = {
      sessionId: tokenHash,
      userId: sessionData.profile_id,
      role: sessionData.role,
      campusIds: [sessionData.campus_id],
      ...(sessionData.branch_id ? { branchId: sessionData.branch_id } : {}),
      verifiedStudent: sessionData.role === "STUDENT",
      ...(sessionData.role === "STUDENT" ? {
        budgetPaise: sessionData.budget_paise,
        preferenceVersion: sessionData.preference_version,
      } : {}),
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
    return { session: this.publicSession(session), expiresAt: session.expiresAt, cookieValue: token };
  }

  async revokeSession(session: AuthorizedSession): Promise<void> {
    await this.database.transaction(async tx => {
      const now = Date.now();
      tx.run(
        "UPDATE user_sessions SET revoked_at_ms = ? WHERE token_hash = ? AND profile_id = ? AND revoked_at_ms IS NULL",
        now,
        session.sessionId,
        session.userId,
      );
    });
  }

  publicSession(session: AuthorizedSession): Session {
    if (session.role === "STUDENT") {
      return {
        userId: session.userId,
        role: "STUDENT",
        campusId: session.campusIds[0]!,
        verified: session.verifiedStudent,
        budgetPaise: session.budgetPaise ?? null,
        preferenceVersion: session.preferenceVersion ?? 1,
      };
    }
    if (session.role === "RESTAURANT") {
      if (!session.branchId) throw new CoreError("ACCESS_DENIED", "Restaurant session is missing a branch scope.");
      return { userId: session.userId, role: "RESTAURANT", campusId: session.campusIds[0]!, branchId: session.branchId };
    }
    return { userId: session.userId, role: "ADMIN", campusIds: [...session.campusIds] };
  }

  requireRole(session: AuthorizedSession, role: "STUDENT" | "RESTAURANT" | "ADMIN"): void {
    if (session.role !== role) throw new CoreError("ACCESS_DENIED", `${role} role is required.`);
  }

  requireCampus(session: AuthorizedSession, campusId: string): void {
    if (!session.campusIds.includes(campusId)) throw new CoreError("ACCESS_DENIED", "Campus access denied.");
  }

  requireBranch(session: AuthorizedSession, branchId: string): void {
    if (session.role !== "RESTAURANT" || session.branchId !== branchId) {
      throw new CoreError("ACCESS_DENIED", "Restaurant branch access denied.");
    }
  }
}

function digest(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const separator = part.indexOf("=");
    if (separator < 0 || part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return null;
    }
  }
  return null;
}

export function demoActorAlias(value: unknown): DemoActorAlias {
  if (typeof value === "string" && (DEMO_ACTOR_ALIASES as readonly string[]).includes(value)) {
    return value as DemoActorAlias;
  }
  throw new CoreError("INVALID_REQUEST", "actorAlias must name a seeded local demo actor.");
}
