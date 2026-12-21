import type { APIRoute } from "astro";
import { apiMe, unauthorized, forbidden } from "../../lib/access";
import { deleteSchedule, getScan, getSchedule, listSchedules, nextRun, scheduleFromScan } from "../../lib/rank";

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

/** ?location=.. lists a business's weekly scans, each with when it runs next. */
export const GET: APIRoute = async ({ request, url }) => {
    const me = await apiMe(request);
    if (!me) return unauthorized();
    const location = url.searchParams.get("location");
    if (!location) return json({ error: "location is required" }, 400);
    if (!me.canLocation(location)) return forbidden();
    try {
        const schedules = (await listSchedules(location)).map((s) => ({ ...s, next_run_at: nextRun(s) }));
        return json({ schedules });
    } catch (err: any) {
        return json({ error: err.message }, 500);
    }
};

/** { scanId } repeats that scan every week. */
export const POST: APIRoute = async ({ request }) => {
    const me = await apiMe(request);
    if (!me) return unauthorized();
    try {
        const body = await request.json();
        const scan = await getScan(String(body.scanId || ""));
        if (!scan) return json({ error: "Scan not found." }, 404);
        if (!me.canLocation(scan.location_name)) return forbidden();
        const schedule = await scheduleFromScan(scan, me.username);
        return json({ schedule: { ...schedule, next_run_at: nextRun(schedule) } });
    } catch (err: any) {
        return json({ error: err.message }, 500);
    }
};

export const DELETE: APIRoute = async ({ request, url }) => {
    const me = await apiMe(request);
    if (!me) return unauthorized();
    const id = url.searchParams.get("id");
    if (!id) return json({ error: "id is required" }, 400);
    const schedule = await getSchedule(id);
    if (!schedule) return json({ error: "Weekly scan not found." }, 404);
    if (!me.canLocation(schedule.location_name)) return forbidden();
    await deleteSchedule(id);
    return json({ message: "Weekly scan stopped" });
};
