import type { APIRoute } from "astro";
import { runDueSchedules } from "../../../lib/rank";

/**
 * Runs the weekly rank scans that are due. Called once a day by Cloud Scheduler; each weekly scan
 * runs when a week has passed since its last one. Protected by CRON_SECRET, like the other crons.
 */
export const GET: APIRoute = async ({ request }) => {
    const secret = import.meta.env.CRON_SECRET;
    const authHeader = request.headers.get("authorization");
    if (!secret || authHeader !== `Bearer ${secret}`) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401 });
    }

    try {
        // The function may run for 60 seconds; stop starting new scans after 40.
        const result = await runDueSchedules(40_000);
        console.log("Rank cron:", JSON.stringify(result));
        return new Response(JSON.stringify(result), { status: 200, headers: { "Content-Type": "application/json" } });
    } catch (err: any) {
        console.error("Rank cron error:", err.message);
        return new Response(JSON.stringify({ error: err.message }), { status: 500 });
    }
};
