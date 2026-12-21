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
const DAILY_SCAN_LIMIT = 300;

export interface RankPoint {
    lat: number;
    lng: number;
    /** 1 to 20, or 0 when the business is not in the first 20 results there. */
    rank: number;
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
}

export type RankScanSummary = Omit<RankScan, "points">;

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

async function rankAt(placeId: string, keyword: string, lat: number, lng: number): Promise<number> {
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
            const ids: string[] = (data.places || []).map((p: any) => p.id);
            const at = ids.indexOf(placeId);
            return at === -1 ? 0 : at + 1;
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
    const ranks = await mapLimit(coords, 8, (c) => rankAt(placeId, input.keyword, c.lat, c.lng));
    const points: RankPoint[] = coords.map((c, i) => ({
        lat: Math.round(c.lat * 1e6) / 1e6,
        lng: Math.round(c.lng * 1e6) / 1e6,
        rank: ranks[i],
    }));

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
    };

    const saved = await queryD1(
        `INSERT INTO rank_scans (id, location_name, place_id, keyword, center_lat, center_lng, radius_m, grid, points,
                                 avg_rank, top3, found, total, created_by, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
            scan.id, scan.location_name, scan.place_id, scan.keyword, scan.center_lat, scan.center_lng, scan.radius_m,
            scan.grid, JSON.stringify(scan.points), scan.avg_rank, scan.top3, scan.found, scan.total, scan.created_by,
            scan.created_at,
        ]
    );
    if (!saved.success) throw new Error("The scan ran but could not be saved.");
    return scan;
}

const SUMMARY_COLUMNS =
    "id, location_name, place_id, keyword, center_lat, center_lng, radius_m, grid, avg_rank, top3, found, total, created_by, created_at";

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

export async function getScan(id: string): Promise<RankScan | null> {
    const { results } = await queryD1("SELECT * FROM rank_scans WHERE id = ? LIMIT 1", [id]);
    const row: any = results[0];
    if (!row) return null;
    let points: RankPoint[] = [];
    try {
        points = JSON.parse(row.points);
    } catch {
        points = [];
    }
    return { ...row, points };
}

export async function deleteScan(id: string): Promise<void> {
    await queryD1("DELETE FROM rank_scans WHERE id = ?", [id]);
}
