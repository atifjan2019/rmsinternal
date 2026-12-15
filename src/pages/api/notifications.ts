import type { APIRoute } from "astro";
import { queryD1 } from "../../lib/storage";
import { apiMe, unauthorized, forbidden } from "../../lib/access";


export const GET: APIRoute = async ({ request }) => {
    const me = await apiMe(request);
    if (!me) return unauthorized();

    const { results: all } = await queryD1(
        "SELECT * FROM notifications ORDER BY created_at DESC LIMIT 200"
    );
    const results = all.filter((n: any) => me.isAdmin || me.canLocation(n.location_name)).slice(0, 50);
    const unread = results.filter((n: any) => !n.read).length;

    return new Response(JSON.stringify({ notifications: results, unread }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
    });
};

/** Marks notifications as read — one (body {id}) or all (empty body). */
export const PATCH: APIRoute = async ({ request }) => {
    const me = await apiMe(request);
    if (!me) return unauthorized();

    let id: string | undefined;
    try {
        id = (await request.json())?.id;
    } catch {
        /* empty body = mark all */
    }

    if (me.isAdmin) {
        if (id) {
            await queryD1("UPDATE notifications SET read = 1 WHERE id = ?", [id]);
        } else {
            await queryD1("UPDATE notifications SET read = 1 WHERE read = 0");
        }
    } else {
        // A client only ever marks their own businesses' notifications.
        const mine = [...me.locations];
        if (mine.length) {
            const marks = mine.map(() => "?").join(", ");
            await queryD1(
                `UPDATE notifications SET read = 1 WHERE location_name IN (${marks})${id ? " AND id = ?" : " AND read = 0"}`,
                id ? [...mine, id] : mine,
            );
        }
    }
    return new Response(JSON.stringify({ message: "Marked read" }), { status: 200 });
};
