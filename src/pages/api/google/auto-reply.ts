import type { APIRoute } from "astro";
import { getAutoReplySettings, saveAutoReplySettings } from "../../../lib/google";
import { runAutoReply } from "../../../lib/autoreply";
import { apiMe, unauthorized, forbidden } from "../../../lib/access";


export const GET: APIRoute = async ({ request }) => {
    const me = await apiMe(request);
    if (!me) return unauthorized();

    const settings = (await getAutoReplySettings()).filter((s) => me.canLocation(s.location_name));
    return new Response(JSON.stringify(settings), {
        status: 200,
        headers: { "Content-Type": "application/json" },
    });
};

export const POST: APIRoute = async ({ request }) => {
    const me = await apiMe(request);
    if (!me) return unauthorized();

    try {
        const body = await request.json();
        const { location_name, location_title, enabled, templates, mode, ai_instructions, allowed_stars } = body;

        if (!location_name) {
            return new Response(JSON.stringify({ error: "location_name is required" }), { status: 400 });
        }
        if (!me.canLocation(location_name)) return forbidden();

        await saveAutoReplySettings({
            location_name,
            location_title: location_title || "",
            enabled: !!enabled,
            templates: templates || {},
            mode: mode === "ai" ? "ai" : "template",
            ai_instructions: ai_instructions || "",
            allowed_stars: Array.isArray(allowed_stars)
                ? allowed_stars.map(Number).filter((n: number) => n >= 1 && n <= 5)
                : [1, 2, 3, 4, 5],
        });

        return new Response(JSON.stringify({ message: "Settings saved" }), { status: 200 });
    } catch (err: any) {
        return new Response(JSON.stringify({ error: err.message }), { status: 500 });
    }
};

/** Manual "run now" trigger from the dashboard. */
export const PUT: APIRoute = async ({ request }) => {
    const me = await apiMe(request);
    if (!me) return unauthorized();
    if (!me.isAdmin) return forbidden();

    try {
        const results = await runAutoReply();
        return new Response(JSON.stringify({ results }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
        });
    } catch (err: any) {
        return new Response(JSON.stringify({ error: err.message }), { status: 500 });
    }
};
