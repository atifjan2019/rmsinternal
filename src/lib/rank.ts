/**
 * Rank heatmap: where a business ranks on Google for a keyword, measured from a grid of points
 * around a centre. Each point is one Places text search biased to that spot; the business's
 * position in the first 20 results is its rank there.
 *
 * The search asks for place ids only, which is the Places tier Google does not charge for.
 */
import { nanoid } from "nanoid";
import { queryD1 } from "./storage";
import { getLocationPlace } from "./google";

const PLACES_API_KEY = import.meta.env.PLACES_API_KEY;
const SEARCH_URL = "https://places.googleapis.com/v1/places:searchText";

export const GRID_SIZES = [3, 5, 7, 9, 11, 13] as const;
export const MAX_RADIUS_MILES = 30;
/** How far around each grid point Google is told the searcher is. */
const POINT_BIAS_METRES = 1000;
/** Results Google returns per search; a business outside them is "not in the first 20". */
export const DEPTH = 20;
/** A guard against a runaway loop, not a budget: scans across the whole app per UTC day. */
export const DAILY_SCAN_LIMIT = 300;
/** Name lookups Google allows each month at no charge, across the whole billing account. */
export const GOOGLE_FREE_NAME_LOOKUPS = 5000;

export interface RankPoint {
    lat: number;
    lng: number;
    /** 1 to 20, or 0 when the business is not in the first 20 results there. */
    rank: number;
}

/** Who ranked at every point: `ids` is each business once, `at[i]` the point's results as indexes into it. */
export interface ScanResults {
    ids: string[];
    at: number[][];
}

export interface Competitor {
    placeId: string;
    name: string;
    /** Average rank across the grid; a point where it is not in the first 20 counts as 21. */
    avg_rank: number;
    top3: number;
    found: number;
    you: boolean;
}

export interface RankScan {
    id: string;
    location_name: string;
    place_id: string;
    keyword: string;
    center_lat: number;
    center_lng: number;
    radius_m: number;
    grid: number;
    points: RankPoint[];
    avg_rank: number;
    top3: number;
    found: number;
    total: number;
    created_by: string | null;
    created_at: string;
    /** The weekly scan that produced it, or null when someone ran it by hand. */
    schedule_id: string | null;
}

export type RankScanSummary = Omit<RankScan, "points">;

/** A scan as the map page shows it: each point with the names of its top three, and the league table. */
export interface RankScanView extends RankScan {
    points: (RankPoint & { top?: string[] })[];
    competitors: Competitor[];
    /** True when some names are missing because this month's free name lookups are used up. */
    namesLimited: boolean;
}

export interface RankSchedule {
    id: string;
    location_name: string;
    keyword: string;
    center_lat: number;
    center_lng: number;
    radius_m: number;
    grid: number;
    created_by: string | null;
    created_at: string;
    last_run_at: string | null;
    last_error: string | null;
}

export interface BusinessPlace {
    placeId: string | null;
    lat: number | null;
    lng: number | null;
}

export function rankConfigured(): boolean {
    return !!PLACES_API_KEY;
}

/** The business's place id and pin, remembered so Google is asked once per business. */
export async function getBusinessPlace(locationName: string): Promise<BusinessPlace> {
    const key = `gbp_place:${locationName}`;
    const { results } = await queryD1("SELECT value FROM kv_cache WHERE key = ? LIMIT 1", [key]);
    if (results[0]) {
        try {
            const cached = JSON.parse(results[0].value) as BusinessPlace;
            if (cached.placeId) return cached;
        } catch {
            /* fall through and ask Google again */
        }
    }

    const place: BusinessPlace = await getLocationPlace(locationName);
    // A business with no pin in its profile (service area only) may still have one on Maps.
    // One lookup per business, ever (the answer is remembered), on a tier with its own 10,000 a month at no charge.
    if (place.placeId && (place.lat === null || place.lng === null) && PLACES_API_KEY) {
        try {
            const res = await fetch(`https://places.googleapis.com/v1/places/${place.placeId}`, {
                headers: { "X-Goog-Api-Key": PLACES_API_KEY, "X-Goog-FieldMask": "location" },
            });
            const data: any = await res.json();
            if (res.ok && data.location) {
                place.lat = data.location.latitude;
                place.lng = data.location.longitude;
            }
        } catch {
            /* no pin: the person picks the centre on the map */
        }
    }
    if (place.placeId) {
        await queryD1(
            `INSERT INTO kv_cache (key, value, updated_at) VALUES (?, ?, ?)
             ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`,
            [key, JSON.stringify(place), new Date().toISOString()]
        );
    }
    return place;
}

/** The grid's points, row by row from the north-west corner. */
export function gridPoints(lat: number, lng: number, radiusM: number, grid: number): { lat: number; lng: number }[] {
    const points: { lat: number; lng: number }[] = [];
    const metresPerDegLat = 111_320;
    const metresPerDegLng = 111_320 * Math.cos((lat * Math.PI) / 180);
    for (let row = 0; row < grid; row++) {
        for (let col = 0; col < grid; col++) {
            const north = radiusM - (2 * radiusM * row) / (grid - 1);
            const east = -radiusM + (2 * radiusM * col) / (grid - 1);
            points.push({ lat: lat + north / metresPerDegLat, lng: lng + east / metresPerDegLng });
        }
    }
    return points;
}

/** The place ids of the first 20 results for the keyword, as seen from one spot, in rank order. */
async function resultsAt(keyword: string, lat: number, lng: number): Promise<string[]> {
    const body = JSON.stringify({
        textQuery: keyword,
        pageSize: DEPTH,
        // Businesses that hide their address (mobile fitters, recovery) are left out unless asked for.
        includePureServiceAreaBusinesses: true,
        locationBias: { circle: { center: { latitude: lat, longitude: lng }, radius: POINT_BIAS_METRES } },
    });
    let lastError = "";
    for (let attempt = 0; attempt < 3; attempt++) {
        const res = await fetch(SEARCH_URL, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-Goog-Api-Key": PLACES_API_KEY as string,
                // Ids only: the tier Google does not charge for. Adding any other field makes it a paid search.
                "X-Goog-FieldMask": "places.id",
            },
            body,
        });
        if (res.ok) {
            const data: any = await res.json();
            return (data.places || []).map((p: any) => p.id as string);
        }
        const text = await res.text();
        lastError = `Google Places error ${res.status}: ${text.slice(0, 200)}`;
        // Only "slow down" and server errors are worth another try.
        if (res.status !== 429 && res.status < 500) break;
        await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
    throw new Error(lastError);
}

/** Runs `worker` over `items`, at most `limit` at a time, keeping the order. */
async function mapLimit<T, R>(items: T[], limit: number, worker: (item: T) => Promise<R>): Promise<R[]> {
    const out: R[] = new Array(items.length);
    let next = 0;
    await Promise.all(
        Array.from({ length: Math.min(limit, items.length) }, async () => {
            while (next < items.length) {
                const i = next++;
                out[i] = await worker(items[i]);
            }
        })
    );
    return out;
}

export function summarise(points: RankPoint[]): { avg_rank: number; top3: number; found: number; total: number } {
    const total = points.length;
    const found = points.filter((p) => p.rank > 0).length;
    const top3 = points.filter((p) => p.rank > 0 && p.rank <= 3).length;
    // A point where the business is not in the first 20 counts as 21, the best it could be.
    const sum = points.reduce((acc, p) => acc + (p.rank > 0 ? p.rank : DEPTH + 1), 0);
    return { avg_rank: total ? Math.round((sum / total) * 10) / 10 : 0, top3, found, total };
}

export async function runScan(input: {
    locationName: string;
    keyword: string;
    lat: number;
    lng: number;
    radiusM: number;
    grid: number;
    createdBy: string;
    scheduleId?: string | null;
}): Promise<RankScan> {
    if (!PLACES_API_KEY) throw new Error("The Google Places key (PLACES_API_KEY) is not set.");

    const since = new Date().toISOString().slice(0, 10);
    const { results: counted } = await queryD1("SELECT COUNT(*) AS n FROM rank_scans WHERE created_at >= ?", [since]);
    if (Number(counted[0]?.n || 0) >= DAILY_SCAN_LIMIT) {
        throw new Error(`Today's limit of ${DAILY_SCAN_LIMIT} scans has been reached. It resets at midnight UTC.`);
    }

    const place = await getBusinessPlace(input.locationName);
    if (!place.placeId) throw new Error("Google has no Maps listing id for this business yet, so its rank cannot be checked.");
    const placeId = place.placeId;

    const coords = gridPoints(input.lat, input.lng, input.radiusM, input.grid);
    const found = await mapLimit(coords, 8, (c) => resultsAt(input.keyword, c.lat, c.lng));
    const points: RankPoint[] = coords.map((c, i) => ({
        lat: Math.round(c.lat * 1e6) / 1e6,
        lng: Math.round(c.lng * 1e6) / 1e6,
        rank: found[i].indexOf(placeId) + 1,
    }));

    // Every business is written once and each point refers to it by number, which keeps the row small.
    const ids: string[] = [];
    const indexOf = new Map<string, number>();
    const at = found.map((list) =>
        list.map((id) => {
            let n = indexOf.get(id);
            if (n === undefined) {
                n = ids.length;
                ids.push(id);
                indexOf.set(id, n);
            }
            return n;
        })
    );
    const results: ScanResults = { ids, at };

    const scan: RankScan = {
        id: nanoid(12),
        location_name: input.locationName,
        place_id: placeId,
        keyword: input.keyword,
        center_lat: input.lat,
        center_lng: input.lng,
        radius_m: Math.round(input.radiusM),
        grid: input.grid,
        points,
        ...summarise(points),
        created_by: input.createdBy,
        created_at: new Date().toISOString(),
        schedule_id: input.scheduleId || null,
    };

    const saved = await queryD1(
        `INSERT INTO rank_scans (id, location_name, place_id, keyword, center_lat, center_lng, radius_m, grid, points,
                                 avg_rank, top3, found, total, created_by, created_at, results, schedule_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            scan.id, scan.location_name, scan.place_id, scan.keyword, scan.center_lat, scan.center_lng, scan.radius_m,
            scan.grid, JSON.stringify(scan.points), scan.avg_rank, scan.top3, scan.found, scan.total, scan.created_by,
            scan.created_at, JSON.stringify(results), scan.schedule_id,
        ]
    );
    if (!saved.success) throw new Error("The scan ran but could not be saved.");
    return scan;
}

// ---------- Competitors ----------

/** How many competitors the league table lists (the business itself is always added). */
const LEAGUE_SIZE = 10;
/** Names looked up on Google in one go. Each is a paid-tier lookup the first time, then remembered for good. */
const NAME_LOOKUPS_PER_CALL = 40;
/**
 * A hard stop, so this app never costs money. Google allows 5,000 name lookups (Place Details Pro)
 * a month at no charge, counted across every project on the billing account. This app stops at
 * 2,000, which leaves room for anything else on the account. Past it, new names are simply not
 * looked up until next month; scans themselves use the unlimited ids-only search and carry on.
 */
export const NAME_LOOKUPS_PER_MONTH = 2000;

function usageMonth(): string {
    return new Date().toISOString().slice(0, 7);
}

export async function nameLookupsThisMonth(): Promise<number> {
    const { results } = await queryD1("SELECT name_lookups FROM places_usage WHERE month = ? LIMIT 1", [usageMonth()]);
    return Number(results[0]?.name_lookups || 0);
}
const UNNAMED = "Unnamed business";

/**
 * Business names for place ids. Names already seen come from the place_names table; the rest are
 * asked from Google once (a paid Place Details lookup) and remembered.
 */
async function namesFor(ids: string[]): Promise<Map<string, string>> {
    const names = new Map<string, string>();
    const unique = [...new Set(ids)];
    for (let i = 0; i < unique.length; i += 50) {
        const chunk = unique.slice(i, i + 50);
        const { results } = await queryD1(
            `SELECT place_id, name FROM place_names WHERE place_id IN (${chunk.map(() => "?").join(",")})`,
            chunk
        );
        results.forEach((r: any) => names.set(r.place_id, r.name));
    }

    const wanted = unique.filter((id) => !names.has(id));
    if (!wanted.length || !PLACES_API_KEY) return names;

    // Count the lookups before making them: Google bills a lookup whether or not it comes back usable.
    const left = NAME_LOOKUPS_PER_MONTH - (await nameLookupsThisMonth());
    const missing = wanted.slice(0, Math.max(0, Math.min(NAME_LOOKUPS_PER_CALL, left)));
    if (!missing.length) return names;
    const counted = await queryD1(
        `INSERT INTO places_usage (month, name_lookups) VALUES (?, ?)
         ON CONFLICT(month) DO UPDATE SET name_lookups = name_lookups + excluded.name_lookups`,
        [usageMonth(), missing.length]
    );
    // If the count cannot be written, do not spend: an uncounted lookup is how a limit gets passed.
    if (!counted.success) return names;

    const fetched = await mapLimit(missing, 8, async (id) => {
        try {
            const res = await fetch(`https://places.googleapis.com/v1/places/${id}`, {
                headers: { "X-Goog-Api-Key": PLACES_API_KEY as string, "X-Goog-FieldMask": "displayName" },
            });
            if (!res.ok) return null;
            const data: any = await res.json();
            const name = data.displayName?.text;
            return typeof name === "string" && name ? { id, name } : null;
        } catch {
            return null;
        }
    });
    const now = new Date().toISOString();
    for (const f of fetched) {
        if (!f) continue;
        names.set(f.id, f.name);
        await queryD1(
            `INSERT INTO place_names (place_id, name, updated_at) VALUES (?, ?, ?)
             ON CONFLICT(place_id) DO UPDATE SET name = excluded.name, updated_at = excluded.updated_at`,
            [f.id, f.name, now]
        );
    }
    return names;
}

/** Every business in the scan with its average rank, best first. No names yet. */
function league(results: ScanResults, placeId: string): Omit<Competitor, "name">[] {
    const points = results.at.length;
    const sum = new Array(results.ids.length).fill(0);
    const seen = new Array(results.ids.length).fill(0);
    const top3 = new Array(results.ids.length).fill(0);
    for (const list of results.at) {
        list.forEach((n, position) => {
            sum[n] += position + 1;
            seen[n] += 1;
            if (position < 3) top3[n] += 1;
        });
    }
    return results.ids
        .map((id, n) => ({
            placeId: id,
            // Points where the business is not in the first 20 count as 21.
            avg_rank: points ? Math.round(((sum[n] + (points - seen[n]) * (DEPTH + 1)) / points) * 10) / 10 : 0,
            top3: top3[n],
            found: seen[n],
            you: id === placeId,
        }))
        .sort((a, b) => a.avg_rank - b.avg_rank || b.top3 - a.top3);
}

/** A scan with the league table and each point's top three by name, for the map page. */
export async function viewScan(scan: RankScan & { results?: ScanResults | null }): Promise<RankScanView> {
    const { results, ...rest } = scan;
    if (!results || !results.ids?.length) return { ...rest, competitors: [], namesLimited: false };

    const table = league(results, scan.place_id);
    const listed = table.filter((c) => !c.you).slice(0, LEAGUE_SIZE);
    const you = table.find((c) => c.you);
    const rows = you ? [...listed, you].sort((a, b) => a.avg_rank - b.avg_rank || b.top3 - a.top3) : listed;

    const tops = results.at.map((list) => list.slice(0, 3).map((n) => results.ids[n]));
    // The table's names matter most, so they are asked for first if the lookup limit bites.
    const names = await namesFor([...rows.map((c) => c.placeId), ...tops.flat()]);
    const nameOf = (id: string) => names.get(id) || UNNAMED;
    const unnamed = [...rows.map((c) => c.placeId), ...tops.flat()].some((id) => !names.has(id));
    const namesLimited = unnamed && (await nameLookupsThisMonth()) >= NAME_LOOKUPS_PER_MONTH;

    return {
        ...rest,
        points: scan.points.map((p, i) => ({ ...p, top: (tops[i] || []).map(nameOf) })),
        competitors: rows.map((c) => ({ ...c, name: nameOf(c.placeId) })),
        namesLimited,
    };
}

const SUMMARY_COLUMNS =
    "id, location_name, place_id, keyword, center_lat, center_lng, radius_m, grid, avg_rank, top3, found, total, created_by, created_at, schedule_id";

/** A business's scans, newest first, without the points. */
export async function listScans(locationName: string, limit = 50): Promise<RankScanSummary[]> {
    const { results } = await queryD1(
        `SELECT ${SUMMARY_COLUMNS} FROM rank_scans WHERE location_name = ? ORDER BY created_at DESC LIMIT ?`,
        [locationName, limit]
    );
    return results as RankScanSummary[];
}

/** The newest scan of every business, for the overview page. */
export async function latestScans(): Promise<RankScanSummary[]> {
    const { results } = await queryD1(
        `SELECT ${SUMMARY_COLUMNS} FROM rank_scans
         WHERE created_at = (SELECT MAX(created_at) FROM rank_scans r2 WHERE r2.location_name = rank_scans.location_name)`
    );
    return results as RankScanSummary[];
}

export async function getScan(id: string): Promise<(RankScan & { results: ScanResults | null }) | null> {
    const { results } = await queryD1("SELECT * FROM rank_scans WHERE id = ? LIMIT 1", [id]);
    const row: any = results[0];
    if (!row) return null;
    let points: RankPoint[] = [];
    let who: ScanResults | null = null;
    try {
        points = JSON.parse(row.points);
    } catch {
        points = [];
    }
    try {
        who = row.results ? JSON.parse(row.results) : null;
    } catch {
        who = null;
    }
    return { ...row, points, results: who };
}

export async function deleteScan(id: string): Promise<void> {
    await queryD1("DELETE FROM rank_scans WHERE id = ?", [id]);
}

// ---------- Weekly scans ----------

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** The daily job runs at about the same time each day, so "a week ago" needs a little slack. */
const DUE_AFTER_MS = WEEK_MS - 6 * 60 * 60 * 1000;
export const MAX_SCHEDULES_PER_BUSINESS = 10;

export async function listSchedules(locationName: string): Promise<RankSchedule[]> {
    const { results } = await queryD1("SELECT * FROM rank_schedules WHERE location_name = ? ORDER BY created_at DESC", [
        locationName,
    ]);
    return results as RankSchedule[];
}

export async function getSchedule(id: string): Promise<RankSchedule | null> {
    const { results } = await queryD1("SELECT * FROM rank_schedules WHERE id = ? LIMIT 1", [id]);
    return (results[0] as RankSchedule) || null;
}

/** Repeats a scan every week with the same keyword, centre, radius and grid. The first repeat is a week after it. */
export async function scheduleFromScan(scan: RankScan, createdBy: string): Promise<RankSchedule> {
    const existing = await listSchedules(scan.location_name);
    const same = existing.find(
        (s) =>
            s.keyword.toLowerCase() === scan.keyword.toLowerCase() &&
            s.grid === scan.grid &&
            s.radius_m === scan.radius_m &&
            Math.abs(s.center_lat - scan.center_lat) < 1e-5 &&
            Math.abs(s.center_lng - scan.center_lng) < 1e-5
    );
    if (same) return same;
    if (existing.length >= MAX_SCHEDULES_PER_BUSINESS) {
        throw new Error(`A business can have at most ${MAX_SCHEDULES_PER_BUSINESS} weekly scans. Stop one first.`);
    }
    const schedule: RankSchedule = {
        id: nanoid(12),
        location_name: scan.location_name,
        keyword: scan.keyword,
        center_lat: scan.center_lat,
        center_lng: scan.center_lng,
        radius_m: scan.radius_m,
        grid: scan.grid,
        created_by: createdBy,
        created_at: new Date().toISOString(),
        last_run_at: scan.created_at,
        last_error: null,
    };
    const saved = await queryD1(
        `INSERT INTO rank_schedules (id, location_name, keyword, center_lat, center_lng, radius_m, grid, created_by, created_at, last_run_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            schedule.id, schedule.location_name, schedule.keyword, schedule.center_lat, schedule.center_lng,
            schedule.radius_m, schedule.grid, schedule.created_by, schedule.created_at, schedule.last_run_at,
        ]
    );
    if (!saved.success) throw new Error("The weekly scan could not be saved.");
    return schedule;
}

export async function deleteSchedule(id: string): Promise<void> {
    await queryD1("DELETE FROM rank_schedules WHERE id = ?", [id]);
}

/** When a weekly scan runs next. */
export function nextRun(schedule: RankSchedule): string {
    const last = schedule.last_run_at ? new Date(schedule.last_run_at).getTime() : 0;
    return new Date(Math.max(last + WEEK_MS, 0)).toISOString();
}

/**
 * Runs the weekly scans that are due, oldest first, until `budgetMs` is used up. What is left over
 * runs on the next daily pass. A failed scan is still marked as run, so one broken business cannot
 * hold up the rest or be retried every day; its error is kept on the schedule.
 */
export async function runDueSchedules(budgetMs: number): Promise<{ ran: number; failed: number; left: number }> {
    const started = Date.now();
    const cutoff = new Date(started - DUE_AFTER_MS).toISOString();
    const { results } = await queryD1(
        "SELECT * FROM rank_schedules WHERE last_run_at IS NULL OR last_run_at <= ? ORDER BY COALESCE(last_run_at, '') ASC",
        [cutoff]
    );
    const due = results as RankSchedule[];
    let ran = 0;
    let failed = 0;
    let done = 0;
    for (const s of due) {
        if (Date.now() - started > budgetMs) break;
        done++;
        let error: string | null = null;
        try {
            await runScan({
                locationName: s.location_name,
                keyword: s.keyword,
                lat: s.center_lat,
                lng: s.center_lng,
                radiusM: s.radius_m,
                grid: s.grid,
                createdBy: "weekly scan",
                scheduleId: s.id,
            });
            ran++;
        } catch (err: any) {
            failed++;
            error = String(err?.message || err).slice(0, 300);
        }
        await queryD1("UPDATE rank_schedules SET last_run_at = ?, last_error = ? WHERE id = ?", [
            new Date().toISOString(),
            error,
            s.id,
        ]);
    }
    return { ran, failed, left: due.length - done };
}

// ---------- Usage, for the limit meter ----------

export interface RankUsage {
    /** Paid-tier name lookups made this month, and where this app stops. */
    nameLookups: number;
    nameLimit: number;
    /** What Google allows at no charge; the app's stop sits well under it. */
    googleFree: number;
    scansToday: number;
    scanLimit: number;
}

export async function rankUsage(): Promise<RankUsage> {
    const since = new Date().toISOString().slice(0, 10);
    const [names, scans] = await Promise.all([
        nameLookupsThisMonth(),
        queryD1("SELECT COUNT(*) AS n FROM rank_scans WHERE created_at >= ?", [since]),
    ]);
    return {
        nameLookups: names,
        nameLimit: NAME_LOOKUPS_PER_MONTH,
        googleFree: GOOGLE_FREE_NAME_LOOKUPS,
        scansToday: Number(scans.results[0]?.n || 0),
        scanLimit: DAILY_SCAN_LIMIT,
    };
}
