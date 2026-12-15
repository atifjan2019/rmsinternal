import type { APIRoute } from "astro";
import { apiMe, unauthorized, forbidden } from "../../lib/access";
import { hashPassword } from "../../lib/auth";
import { queryD1 } from "../../lib/storage";

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const MIN_PASSWORD = 8;

/** Admin only: every user with what is assigned to them. */
export const GET: APIRoute = async ({ request }) => {
    const me = await apiMe(request);
    if (!me) return unauthorized();
    if (!me.isAdmin) return forbidden();

    const [users, links, locations] = await Promise.all([
        queryD1(
            "SELECT id, username, COALESCE(role, 'admin') AS role, COALESCE(active, 1) AS active, created_at FROM users ORDER BY username",
        ),
        queryD1("SELECT user_id, link_id FROM user_links"),
        queryD1("SELECT user_id, location_name FROM user_locations"),
    ]);

    return json({
        me: me.id,
        users: users.results.map((u: any) => ({
            id: u.id,
            username: u.username,
            role: u.role === "client" ? "client" : "admin",
            active: Number(u.active) === 1,
            createdAt: u.created_at,
            links: links.results.filter((r: any) => r.user_id === u.id).map((r: any) => r.link_id),
            locations: locations.results.filter((r: any) => r.user_id === u.id).map((r: any) => r.location_name),
        })),
    });
};

/**
 * Admin only.
 * create  — { username, password, role }
 * update  — { id, role?, active?, password?, links?: string[], locations?: string[] }
 * delete  — { id }
 */
export const POST: APIRoute = async ({ request }) => {
    const me = await apiMe(request);
    if (!me) return unauthorized();
    if (!me.isAdmin) return forbidden();

    const body = await request.json().catch(() => ({}));
    const role = body.role === "client" ? "client" : "admin";

    if (body.action === "create") {
        const username = String(body.username || "").trim();
        const password = String(body.password || "");
        if (!username) return json({ error: "Enter a username or email." }, 400);
        if (password.length < MIN_PASSWORD) return json({ error: `The password needs at least ${MIN_PASSWORD} characters.` }, 400);

        const taken = await queryD1("SELECT 1 FROM users WHERE username = ? LIMIT 1", [username]);
        if (taken.results.length) return json({ error: "That username is already in use." }, 400);

        const id = crypto.randomUUID();
        const { success } = await queryD1(
            "INSERT INTO users (id, username, password, created_at, role, active) VALUES (?, ?, ?, ?, ?, 1)",
            [id, username, await hashPassword(password), Date.now(), role],
        );
        if (!success) return json({ error: "The user could not be saved." }, 500);
        return json({ id });
    }

    const id = String(body.id || "");
    if (!id) return json({ error: "id is required" }, 400);

    if (body.action === "delete") {
        if (id === me.id) return json({ error: "You cannot delete your own account." }, 400);
        await queryD1("DELETE FROM user_links WHERE user_id = ?", [id]);
        await queryD1("DELETE FROM user_locations WHERE user_id = ?", [id]);
        await queryD1("DELETE FROM users WHERE id = ?", [id]);
        return json({ message: "Deleted" });
    }

    if (body.action === "update") {
        // Never let an admin lock themselves out by demoting or switching off their own account.
        if (id === me.id && (body.role === "client" || body.active === false)) {
            return json({ error: "You cannot remove your own admin access." }, 400);
        }

        if (body.role !== undefined) await queryD1("UPDATE users SET role = ? WHERE id = ?", [role, id]);
        if (body.active !== undefined) await queryD1("UPDATE users SET active = ? WHERE id = ?", [body.active ? 1 : 0, id]);

        if (body.password) {
            const password = String(body.password);
            if (password.length < MIN_PASSWORD) return json({ error: `The password needs at least ${MIN_PASSWORD} characters.` }, 400);
            await queryD1("UPDATE users SET password = ? WHERE id = ?", [await hashPassword(password), id]);
        }

        if (Array.isArray(body.links)) {
            await queryD1("DELETE FROM user_links WHERE user_id = ?", [id]);
            for (const linkId of new Set(body.links.map(String))) {
                await queryD1("INSERT OR IGNORE INTO user_links (user_id, link_id) VALUES (?, ?)", [id, linkId]);
            }
        }

        if (Array.isArray(body.locations)) {
            await queryD1("DELETE FROM user_locations WHERE user_id = ?", [id]);
            for (const name of new Set(body.locations.map(String))) {
                if (!/^accounts\/[^/]+\/locations\/[^/]+$/.test(name)) continue;
                await queryD1("INSERT OR IGNORE INTO user_locations (user_id, location_name) VALUES (?, ?)", [id, name]);
            }
        }

        return json({ message: "Saved" });
    }

    return json({ error: "Unknown action" }, 400);
};
