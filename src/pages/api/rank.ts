import type { APIRoute } from "astro";
import { apiMe, unauthorized, forbidden } from "../../lib/access";
import {
    GRID_SIZES,
    MAX_RADIUS_MILES,
    deleteScan,
    getBusinessPlace,
    getScan,
    latestScans,
    listScans,
    rankConfigured,
    rankUsage,
    runScan,
    viewScan,
} from "../../lib/rank";

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const METRES_PER_MILE = 1609.344;

/** ?location=.. lists a business's scans; ?id=.. returns one scan with its points; ?overview=1 the newest scan of each business. */
export const GET: APIRoute = async ({ request, url }) => {
    const me = await apiMe(request);
    if (!me) return unauthorized();

    try {
        const id = url.searchParams.get("id");
        if (id) {
            const scan = await getScan(id);
            if (!scan) return json({ error: "Scan not found." }, 404);
            if (!me.canLocation(scan.location_name)) return forbidden();
            return json({ scan: await viewScan(scan) });
        }

        if (url.searchParams.get("overview")) {
            // The allowance is the whole app's, so only admins see it.
            const [all, usage] = await Promise.all([latestScans(), me.isAdmin ? rankUsage() : Promise.resolve(null)]);
            const latest = all.filter((s) => me.canLocation(s.location_name));
            return json({ configured: rankConfigured(), latest, usage });
        }

        const location = url.searchParams.get("location");
        if (!location) return json({ error: "location is required" }, 400);
        if (!me.canLocation(location)) return forbidden();

        const [scans, place] = await Promise.all([
            listScans(location),
            getBusinessPlace(location).catch(() => ({ placeId: null, lat: null, lng: null })),
        ]);
        return json({ configured: rankConfigured(), place, scans });
    } catch (err: any) {
        return json({ error: err.message }, 500);
    }
};

/** Runs a scan now and returns it. */
export const POST: APIRoute = async ({ request }) => {
    const me = await apiMe(request);
    if (!me) return unauthorized();

    try {
        const body = await request.json();
        const location = String(body.location || "");
        const keyword = String(body.keyword || "").trim().replace(/\s+/g, " ");
        const lat = Number(body.lat);
        const lng = Number(body.lng);
        const radiusMiles = Number(body.radiusMiles);
        const grid = Number(body.grid);

        if (!location) return json({ error: "location is required" }, 400);
        if (!me.canLocation(location)) return forbidden();
        if (keyword.length < 2 || keyword.length > 80) return json({ error: "Type a keyword of 2 to 80 characters." }, 400);
        if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
            return json({ error: "Pick the centre of the scan on the map first." }, 400);
        }
        if (!Number.isFinite(radiusMiles) || radiusMiles < 0.25 || radiusMiles > MAX_RADIUS_MILES) {
            return json({ error: `The radius must be between 0.25 and ${MAX_RADIUS_MILES} miles.` }, 400);
        }
        if (!(GRID_SIZES as readonly number[]).includes(grid)) return json({ error: "That grid size is not offered." }, 400);

        const scan = await runScan({
            locationName: location,
            keyword,
            lat,
            lng,
            radiusM: radiusMiles * METRES_PER_MILE,
            grid,
            createdBy: me.username,
        });
        // Read it back so the reply carries the competitors' names, as any later opening of it does.
        const saved = await getScan(scan.id);
        return json({ scan: saved ? await viewScan(saved) : { ...scan, competitors: [], namesLimited: false } });
    } catch (err: any) {
        return json({ error: err.message }, 500);
    }
};

export const DELETE: APIRoute = async ({ request, url }) => {
    const me = await apiMe(request);
    if (!me) return unauthorized();

    const id = url.searchParams.get("id");
    if (!id) return json({ error: "id is required" }, 400);
    const scan = await getScan(id);
    if (!scan) return json({ error: "Scan not found." }, 404);
    if (!me.canLocation(scan.location_name)) return forbidden();
    await deleteScan(id);
    return json({ message: "Scan deleted" });
};
