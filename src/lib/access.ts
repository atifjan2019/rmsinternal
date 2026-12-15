import { verifySession } from "./auth";
import { queryD1 } from "./storage";

/**
 * Who is signed in and what they may see.
 *
 * Admins see everything. Clients see only the Google businesses (locations) and review pages an
 * admin assigned to them on /users, and may manage those fully. The role and assignments are read
 * from the database on every request, so a change on /users (or switching someone off) applies at
 * once, not when their 24 hour session ends.
 */
export interface Me {
    id: string;
    username: string;
    role: "admin" | "client";
    isAdmin: boolean;
    links: Set<string>;
    locations: Set<string>;
    canLink(id: string | null | undefined): boolean;
    canLocation(name: string | null | undefined): boolean;
    /** The id at the end of accounts/{aid}/locations/{lid}, as used in /business/{lid} addresses. */
    canLocationId(id: string | null | undefined): boolean;
}

export async function meFromToken(token: string | undefined): Promise<Me | null> {
    const session = await verifySession(token);
    const id = session && typeof session.id === "string" ? session.id : null;
    if (!id) return null;

    const { results, success } = await queryD1(
        "SELECT id, username, COALESCE(role, 'admin') AS role, COALESCE(active, 1) AS active FROM users WHERE id = ? LIMIT 1",
        [id],
    );
    const row: any = results[0];
    if (!success || !row || Number(row.active) !== 1) return null;

    const isAdmin = row.role !== "client";
    const links = new Set<string>();
    const locations = new Set<string>();

    if (!isAdmin) {
        const [l, g] = await Promise.all([
            queryD1("SELECT link_id FROM user_links WHERE user_id = ?", [id]),
            queryD1("SELECT location_name FROM user_locations WHERE user_id = ?", [id]),
        ]);
        l.results.forEach((r: any) => links.add(r.link_id));
        g.results.forEach((r: any) => locations.add(r.location_name));
    }

    return {
        id: row.id,
        username: row.username,
        role: isAdmin ? "admin" : "client",
        isAdmin,
        links,
        locations,
        canLink: (linkId) => !!linkId && (isAdmin || links.has(linkId)),
        canLocation: (name) => !!name && (isAdmin || locations.has(locationOf(name))),
        canLocationId: (lid) =>
            !!lid && (isAdmin || [...locations].some((name) => name.endsWith(`/locations/${lid}`))),
    };
}

/** The signed-in user behind an API request, or null. */
export async function apiMe(request: Request): Promise<Me | null> {
    const cookies = request.headers.get("cookie") || "";
    const match = cookies.match(/admin_session=([^;]+)/);
    return meFromToken(match ? match[1] : undefined);
}

/** accounts/{a}/locations/{l} from any longer resource name under it (a review, a post). */
export function locationOf(name: string): string {
    const m = name.match(/^(accounts\/[^/]+\/locations\/[^/]+)/);
    return m ? m[1] : name;
}

const json = (body: unknown, status: number) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export const unauthorized = () => json({ error: "Unauthorized" }, 401);
export const forbidden = () => json({ error: "You do not have access to this." }, 403);
