import type { APIRoute } from "astro";
import { getTokenRow, deleteTokens } from "../../../lib/google";
import { aiConfigured } from "../../../lib/ai";
import { apiMe, unauthorized, forbidden } from "../../../lib/access";


export const GET: APIRoute = async ({ request }) => {
    const me = await apiMe(request);
    if (!me) return unauthorized();

    const row = await getTokenRow();
    return new Response(
        JSON.stringify({
            connected: !!row,
            email: row?.email || null,
            configured: !!(import.meta.env.GOOGLE_CLIENT_ID && import.meta.env.GOOGLE_CLIENT_SECRET),
            ai: await aiConfigured(),
            isAdmin: me.isAdmin,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
    );
};

export const DELETE: APIRoute = async ({ request }) => {
    const me = await apiMe(request);
    if (!me) return unauthorized();
    if (!me.isAdmin) return forbidden();

    await deleteTokens();
    return new Response(JSON.stringify({ message: "Disconnected" }), { status: 200 });
};
