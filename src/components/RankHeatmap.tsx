import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "leaflet/dist/leaflet.css";
import type { Map as LeafletMap, LayerGroup } from "leaflet";
import { btn, input, label, Card, CardHeader, ConfirmButton, Notice, Spinner } from "./ui";
import type { GbpLocation } from "./BusinessList";

/**
 * The rank heatmap for one business: pick a keyword, a centre, a radius and a grid, run a scan,
 * and see the business's Google rank at every point as a coloured dot on the map.
 */

interface Point {
    lat: number;
    lng: number;
    /** 1 to 20, or 0 when the business is not in the first 20 results there. */
    rank: number;
    /** The names of the top three there, when the scan recorded them. */
    top?: string[];
}

interface Competitor {
    placeId: string;
    name: string;
    avg_rank: number;
    top3: number;
    found: number;
    you: boolean;
}

interface Schedule {
    id: string;
    keyword: string;
    center_lat: number;
    center_lng: number;
    radius_m: number;
    grid: number;
    last_error: string | null;
    next_run_at: string;
}

interface ScanSummary {
    id: string;
    keyword: string;
    center_lat: number;
    center_lng: number;
    radius_m: number;
    grid: number;
    avg_rank: number;
    top3: number;
    found: number;
    total: number;
    created_by: string | null;
    created_at: string;
    schedule_id?: string | null;
}

interface Scan extends ScanSummary {
    points: Point[];
    competitors?: Competitor[];
    namesLimited?: boolean;
}

const escapeHtml = (text: string) =>
    text.replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch] as string);

function day(iso: string): string {
    return new Date(iso).toLocaleDateString("en-GB", { timeZone: "Europe/London", weekday: "short", day: "numeric", month: "short" });
}

const METRES_PER_MILE = 1609.344;
const GRIDS = [3, 5, 7, 9, 11, 13];
const RADII = [0.5, 1, 2, 3, 5, 7, 10, 15, 20];
const UK_VIEW: [number, number] = [54.3, -2.8];

const TONES = {
    top: { bg: "#16a34a", label: "1 to 3" },
    mid: { bg: "#f59e0b", label: "4 to 10" },
    low: { bg: "#ef4444", label: "11 to 20" },
    out: { bg: "#7f1d1d", label: "Not in the first 20" },
};

function tone(rank: number) {
    if (rank === 0) return TONES.out;
    if (rank <= 3) return TONES.top;
    if (rank <= 10) return TONES.mid;
    return TONES.low;
}

function miles(radiusM: number): string {
    const m = radiusM / METRES_PER_MILE;
    return `${Math.round(m * 10) / 10} mi`;
}

function when(iso: string): string {
    return new Date(iso).toLocaleString("en-GB", {
        timeZone: "Europe/London",
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
    });
}

/** The same grid the server scans, so the preview dots sit exactly where the results will. */
function gridPoints(lat: number, lng: number, radiusM: number, grid: number): { lat: number; lng: number }[] {
    const out: { lat: number; lng: number }[] = [];
    const perLat = 111_320;
    const perLng = 111_320 * Math.cos((lat * Math.PI) / 180);
    for (let row = 0; row < grid; row++) {
        for (let col = 0; col < grid; col++) {
            const north = radiusM - (2 * radiusM * row) / (grid - 1);
            const east = -radiusM + (2 * radiusM * col) / (grid - 1);
            out.push({ lat: lat + north / perLat, lng: lng + east / perLng });
        }
    }
    return out;
}

function dotSize(grid: number): number {
    if (grid <= 7) return 34;
    if (grid <= 9) return 30;
    return 24;
}

function Stat({ title, value, note }: { title: string; value: string; note?: string }) {
    return (
        <div className="rounded-2xl bg-field px-4 py-3 ring-1 ring-inset ring-line">
            <p className="text-[12px] font-semibold text-muted">{title}</p>
            <p className="mt-0.5 text-2xl font-bold leading-tight text-ink">{value}</p>
            {note && <p className="mt-0.5 text-[12px] text-muted">{note}</p>}
        </div>
    );
}

export default function RankHeatmap({ location }: { location: GbpLocation }) {
    const [loading, setLoading] = useState(true);
    const [configured, setConfigured] = useState(true);
    const [scans, setScans] = useState<ScanSummary[]>([]);
    const [shown, setShown] = useState<Scan | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [running, setRunning] = useState(false);
    const [schedules, setSchedules] = useState<Schedule[]>([]);
    const [scheduling, setScheduling] = useState(false);

    const [keyword, setKeyword] = useState("");
    const [grid, setGrid] = useState(7);
    const [radius, setRadius] = useState(3);
    const [centre, setCentre] = useState<{ lat: number; lng: number } | null>(null);
    const [town, setTown] = useState("");
    const [finding, setFinding] = useState(false);

    const mapEl = useRef<HTMLDivElement | null>(null);
    const map = useRef<LeafletMap | null>(null);
    const layer = useRef<LayerGroup | null>(null);
    const leaflet = useRef<typeof import("leaflet") | null>(null);
    const [mapReady, setMapReady] = useState(false);
    const refit = useRef<() => void>(() => {});

    // The business's scans, and where it sits on the map if Google knows.
    useEffect(() => {
        (async () => {
            try {
                const res = await fetch(`/api/rank?location=${encodeURIComponent(location.name)}`);
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || "Could not load the scans.");
                setConfigured(data.configured !== false);
                setScans(data.scans || []);
                fetch(`/api/rank-schedules?location=${encodeURIComponent(location.name)}`)
                    .then((r) => r.json())
                    .then((d) => setSchedules(d.schedules || []))
                    .catch(() => {});
                const last: ScanSummary | undefined = (data.scans || [])[0];
                if (last) {
                    setCentre({ lat: last.center_lat, lng: last.center_lng });
                    setKeyword(last.keyword);
                    setGrid(last.grid);
                    const lastMiles = last.radius_m / METRES_PER_MILE;
                    setRadius(RADII.reduce((a, b) => (Math.abs(b - lastMiles) < Math.abs(a - lastMiles) ? b : a)));
                    void open(last.id);
                } else if (data.place && typeof data.place.lat === "number" && typeof data.place.lng === "number") {
                    setCentre({ lat: data.place.lat, lng: data.place.lng });
                }
            } catch (err: any) {
                setError(err.message);
            } finally {
                setLoading(false);
            }
        })();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [location.name]);

    // The map itself. Leaflet touches `window`, so it is loaded in the browser only.
    useEffect(() => {
        let gone = false;
        let resizer: ResizeObserver | null = null;
        (async () => {
            const L = await import("leaflet");
            if (gone || !mapEl.current || map.current) return;
            leaflet.current = L;
            const m = L.map(mapEl.current, {
                zoomControl: true,
                attributionControl: true,
                // Scrolling the page must not zoom the map out from under the pointer; the buttons and pinch still zoom.
                scrollWheelZoom: false,
            }).setView(UK_VIEW, 6);
            L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
                maxZoom: 18,
                attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
            }).addTo(m);
            layer.current = L.layerGroup().addTo(m);
            m.on("click", (e) => {
                setShown(null);
                setCentre({ lat: e.latlng.lat, lng: e.latlng.lng });
            });
            map.current = m;
            // The map measures its box once; tell it whenever the box changes (cards above it appear, the window resizes).
            if (typeof ResizeObserver !== "undefined") {
                resizer = new ResizeObserver(() => refit.current());
                resizer.observe(mapEl.current);
            }
            setMapReady(true);
        })();
        return () => {
            gone = true;
            resizer?.disconnect();
            map.current?.remove();
            map.current = null;
        };
    }, []);

    const preview = useMemo(
        () => (centre && !shown ? gridPoints(centre.lat, centre.lng, radius * METRES_PER_MILE, grid) : []),
        [centre, shown, radius, grid]
    );

    // Draw either the scan being shown or the grey preview of the next one.
    useEffect(() => {
        const L = leaflet.current;
        if (!mapReady || !L || !map.current || !layer.current) return;
        layer.current.clearLayers();

        const points: { lat: number; lng: number; rank?: number; top?: string[] }[] = shown ? shown.points : preview;
        const size = dotSize(shown ? shown.grid : grid);
        for (const p of points) {
            const ranked = typeof p.rank === "number";
            const bg = ranked ? tone(p.rank as number).bg : "#94a3b8";
            const text = ranked ? ((p.rank as number) === 0 ? "20+" : String(p.rank)) : "";
            const icon = L.divIcon({
                className: "",
                iconSize: [size, size],
                iconAnchor: [size / 2, size / 2],
                html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};color:#fff;display:flex;align-items:center;justify-content:center;font:700 ${size <= 24 ? 10 : 12}px/1 system-ui,sans-serif;box-shadow:0 1px 4px rgba(0,0,0,.35);border:2px solid rgba(255,255,255,.9);opacity:${ranked ? 1 : 0.75}">${text}</div>`,
            });
            const marker = L.marker([p.lat, p.lng], { icon, interactive: !!(ranked && p.top?.length), keyboard: false });
            if (ranked && p.top?.length) {
                const rows = p.top.map((name, i) => `<li>${i + 1}. ${escapeHtml(name)}</li>`).join("");
                const here = (p.rank as number) === 0 ? "not in the first 20" : `number ${p.rank}`;
                marker.bindPopup(
                    `<div style="font:13px/1.45 system-ui,sans-serif;min-width:170px"><strong>Top three here</strong><ol style="margin:4px 0 6px;padding:0;list-style:none">${rows}</ol><span style="color:#64748b">${escapeHtml(location.title)} is ${here}.</span></div>`,
                    { closeButton: false }
                );
            }
            marker.addTo(layer.current);
        }

        const c = shown ? { lat: shown.center_lat, lng: shown.center_lng } : centre;
        if (c) {
            const pin = L.divIcon({
                className: "",
                iconSize: [14, 14],
                iconAnchor: [7, 7],
                html: '<div style="width:14px;height:14px;border-radius:9999px;background:#111827;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.5)"></div>',
            });
            L.marker([c.lat, c.lng], { icon: pin, interactive: false, keyboard: false, zIndexOffset: 1000 }).addTo(layer.current);
        }

        // Frame the grid, and frame it again whenever the map's box changes size.
        const bounds = points.length ? L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number])) : null;
        refit.current = () => {
            const m = map.current;
            if (!m) return;
            m.invalidateSize();
            if (bounds) m.fitBounds(bounds, { padding: [40, 40], animate: false });
            else if (c) m.setView([c.lat, c.lng], 12, { animate: false });
        };
        refit.current();
    }, [mapReady, shown, preview, centre, grid, location.title]);

    const open = useCallback(async (id: string) => {
        setError(null);
        try {
            const res = await fetch(`/api/rank?id=${encodeURIComponent(id)}`);
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Could not open the scan.");
            setShown(data.scan);
        } catch (err: any) {
            setError(err.message);
        }
    }, []);

    async function findTown(e: React.FormEvent) {
        e.preventDefault();
        if (!town.trim()) return;
        setFinding(true);
        setError(null);
        try {
            const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(town.trim())}`);
            const data = await res.json();
            if (!Array.isArray(data) || !data[0]) throw new Error(`Could not find "${town.trim()}". Try a town name or a full postcode.`);
            setShown(null);
            setCentre({ lat: Number(data[0].lat), lng: Number(data[0].lon) });
        } catch (err: any) {
            setError(err.message);
        } finally {
            setFinding(false);
        }
    }

    async function run(e: React.FormEvent) {
        e.preventDefault();
        if (!centre) {
            setError("Pick the centre of the scan first: find a town, or click the map.");
            return;
        }
        setRunning(true);
        setError(null);
        try {
            const res = await fetch("/api/rank", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ location: location.name, keyword, lat: centre.lat, lng: centre.lng, radiusMiles: radius, grid }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "The scan failed.");
            const scan: Scan = data.scan;
            setShown(scan);
            const { points: _points, ...summary } = scan;
            setScans((list) => [summary, ...list]);
        } catch (err: any) {
            setError(err.message);
        } finally {
            setRunning(false);
        }
    }

    async function remove(id: string) {
        setError(null);
        const res = await fetch(`/api/rank?id=${encodeURIComponent(id)}`, { method: "DELETE" });
        if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            setError(data.error || "Could not delete the scan.");
            return;
        }
        setScans((list) => list.filter((s) => s.id !== id));
        if (shown?.id === id) setShown(null);
    }

    /** The weekly scan with the same keyword, centre, radius and grid as the scan on screen, if there is one. */
    const weekly = shown
        ? schedules.find(
              (s) =>
                  s.keyword.toLowerCase() === shown.keyword.toLowerCase() &&
                  s.grid === shown.grid &&
                  s.radius_m === shown.radius_m &&
                  Math.abs(s.center_lat - shown.center_lat) < 1e-5 &&
                  Math.abs(s.center_lng - shown.center_lng) < 1e-5
          )
        : undefined;

    async function repeatWeekly() {
        if (!shown) return;
        setScheduling(true);
        setError(null);
        try {
            const res = await fetch("/api/rank-schedules", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ scanId: shown.id }),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || "Could not set up the weekly scan.");
            setSchedules((list) => (list.some((s) => s.id === data.schedule.id) ? list : [data.schedule, ...list]));
        } catch (err: any) {
            setError(err.message);
        } finally {
            setScheduling(false);
        }
    }

    async function stopWeekly(id: string) {
        setError(null);
        const res = await fetch(`/api/rank-schedules?id=${encodeURIComponent(id)}`, { method: "DELETE" });
        if (!res.ok) {
            const data = await res.json().catch(() => ({}));
            setError(data.error || "Could not stop the weekly scan.");
            return;
        }
        setSchedules((list) => list.filter((s) => s.id !== id));
    }

    const share = shown && shown.total ? Math.round((shown.top3 / shown.total) * 100) : 0;

    return (
        <div className="space-y-5">
            {error && <Notice tone="bad" onClose={() => setError(null)}>{error}</Notice>}
            {!configured && (
                <Notice tone="warn">The Google Places key is not set, so scans cannot run yet. Saved scans can still be opened.</Notice>
            )}

            <Card>
                <CardHeader
                    title="New scan"
                    description="Checks where this business ranks on Google for a keyword, from each point of a grid around the centre."
                />
                <div className="space-y-4 px-4 py-4 sm:px-5">
                    <form onSubmit={run} className="flex flex-wrap items-end gap-3">
                        <div className="min-w-0 flex-1 basis-full sm:basis-56">
                            <label className={label} htmlFor="rank-keyword">Keyword</label>
                            <input
                                id="rank-keyword"
                                className={input}
                                value={keyword}
                                onChange={(e) => setKeyword(e.target.value)}
                                placeholder="For example: mobile tyre fitting"
                                maxLength={80}
                                required
                            />
                        </div>
                        <div className="min-w-0 flex-1 sm:w-36 sm:flex-none">
                            <label className={label} htmlFor="rank-radius">Radius</label>
                            <select
                                id="rank-radius"
                                className={input}
                                value={radius}
                                onChange={(e) => {
                                    setShown(null);
                                    setRadius(Number(e.target.value));
                                }}
                            >
                                {RADII.map((r) => (
                                    <option key={r} value={r}>{r} {r === 1 ? "mile" : "miles"}</option>
                                ))}
                            </select>
                        </div>
                        <div className="min-w-0 flex-1 sm:w-52 sm:flex-none">
                            <label className={label} htmlFor="rank-grid">Grid (points)</label>
                            <select
                                id="rank-grid"
                                className={input}
                                value={grid}
                                onChange={(e) => {
                                    setShown(null);
                                    setGrid(Number(e.target.value));
                                }}
                            >
                                {GRIDS.map((g) => (
                                    <option key={g} value={g}>{g} by {g} ({g * g})</option>
                                ))}
                            </select>
                        </div>
                        <button type="submit" className={`${btn.primary} basis-full sm:basis-auto`} disabled={running || !configured}>
                            {running ? "Scanning" : "Run scan"}
                        </button>
                    </form>

                    <form onSubmit={findTown} className="flex flex-wrap items-end gap-3">
                        <div className="min-w-0 flex-1 sm:max-w-sm">
                            <label className={label} htmlFor="rank-town">Centre of the scan</label>
                            <input
                                id="rank-town"
                                className={input}
                                value={town}
                                onChange={(e) => setTown(e.target.value)}
                                placeholder="Town or postcode"
                            />
                        </div>
                        <button type="submit" className={btn.secondary} disabled={finding}>
                            {finding ? "Finding" : "Find"}
                        </button>
                        <p className="basis-full text-[13px] text-muted sm:basis-auto">
                            {centre ? "Or click the map to move the centre." : "Find a town, or click the map, to set the centre."}
                        </p>
                    </form>
                </div>
            </Card>

            {shown && (
                <div className="grid gap-3 sm:grid-cols-3">
                    <Stat title="Average rank" value={String(shown.avg_rank)} note="Not in the first 20 counts as 21" />
                    <Stat title="In the top 3" value={`${share}%`} note={`${shown.top3} of ${shown.total} points`} />
                    <Stat title="Found in the first 20" value={`${shown.found} of ${shown.total}`} note="points" />
                </div>
            )}

            <Card>
                <CardHeader
                    title={shown ? `"${shown.keyword}"` : "Map"}
                    description={
                        shown
                            ? `${when(shown.created_at)} · ${shown.grid} by ${shown.grid} · ${miles(shown.radius_m)} radius`
                            : "The grey dots show where the next scan will check."
                    }
                    actions={
                        shown ? (
                            weekly ? (
                                <span className="inline-flex min-h-9 items-center rounded-full bg-emerald-500/[0.14] px-3.5 text-[13px] font-semibold text-emerald-900 ring-1 ring-inset ring-emerald-600/20">
                                    Repeats weekly · next {day(weekly.next_run_at)}
                                </span>
                            ) : (
                                <button type="button" className={btn.small} onClick={() => void repeatWeekly()} disabled={scheduling}>
                                    {scheduling ? "Saving" : "Repeat every week"}
                                </button>
                            )
                        ) : undefined
                    }
                />
                {/* isolate: Leaflet's own layers stay under the app's menus and drawers. */}
                <div className="relative isolate">
                    <div ref={mapEl} className="h-[440px] w-full sm:h-[560px]" aria-label="Rank map" />
                    {(loading || running) && (
                        <div className="absolute inset-0 z-[1100] flex items-center justify-center bg-white/60 backdrop-blur-[1px]">
                            <Spinner label={running ? `Checking ${grid * grid} points on Google` : "Loading"} />
                        </div>
                    )}
                </div>
                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t border-line px-4 py-3 text-[13px] text-body sm:px-5">
                    {Object.values(TONES).map((t) => (
                        <span key={t.label} className="inline-flex items-center gap-2">
                            <span className="h-3 w-3 rounded-full" style={{ background: t.bg }} aria-hidden="true" />
                            {t.label}
                        </span>
                    ))}
                </div>
            </Card>

            {shown && (
                <Card>
                    <CardHeader
                        title="Who ranks here"
                        description="The businesses that rank best across this grid for the keyword. Click a dot on the map to see the top three at that point."
                    />
                    {shown.namesLimited && (
                        <p className="border-b border-line bg-amber-500/[0.12] px-4 py-2.5 text-[13px] font-medium text-amber-950 sm:px-5">
                            Some names are not shown. This month's free name lookups are used up, so new names wait until next month. Ranks are not affected.
                        </p>
                    )}
                    {shown.competitors && shown.competitors.length > 0 ? (
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[460px] text-left text-sm">
                                <thead>
                                    <tr className="border-b border-line text-[12px] font-semibold text-muted">
                                        <th className="px-4 py-2.5 font-semibold sm:px-5">Business</th>
                                        <th className="px-3 py-2.5 text-right font-semibold">Average rank</th>
                                        <th className="px-3 py-2.5 text-right font-semibold">In the top 3</th>
                                        <th className="px-4 py-2.5 text-right font-semibold sm:px-5">Found at</th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-line">
                                    {shown.competitors.map((c, i) => (
                                        <tr key={c.placeId} className={c.you ? "bg-seg" : ""}>
                                            <td className="px-4 py-2.5 sm:px-5">
                                                <span className="mr-2 text-muted">{i + 1}.</span>
                                                <span className={c.you ? "font-bold text-ink" : "font-medium text-ink"}>{c.name}</span>
                                                {c.you && <span className="ml-2 rounded-full bg-ink px-2 py-0.5 text-[11px] font-semibold text-white">This business</span>}
                                            </td>
                                            <td className="px-3 py-2.5 text-right font-semibold text-ink">{c.avg_rank}</td>
                                            <td className="px-3 py-2.5 text-right text-body">{shown.total ? Math.round((c.top3 / shown.total) * 100) : 0}%</td>
                                            <td className="px-4 py-2.5 text-right text-body sm:px-5">{c.found} of {shown.total}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    ) : (
                        <p className="px-4 py-6 text-center text-sm text-muted sm:px-5">
                            This scan was made before competitors were recorded. Run it again to see who ranks here.
                        </p>
                    )}
                </Card>
            )}

            {schedules.length > 0 && (
                <Card>
                    <CardHeader title="Weekly scans" description="These run by themselves once a week and are added to the past scans." />
                    <ul className="divide-y divide-line">
                        {schedules.map((s) => (
                            <li key={s.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
                                <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-semibold text-ink">{s.keyword}</p>
                                    <p className="text-[13px] text-muted">
                                        {s.grid} by {s.grid} · {miles(s.radius_m)} · next on {day(s.next_run_at)}
                                    </p>
                                    {s.last_error && <p className="mt-0.5 text-[13px] font-medium text-red-700">Last run failed: {s.last_error}</p>}
                                </div>
                                <ConfirmButton className={btn.smallDanger} confirmLabel="Yes, stop" onConfirm={() => stopWeekly(s.id)}>
                                    Stop
                                </ConfirmButton>
                            </li>
                        ))}
                    </ul>
                </Card>
            )}

            <Card>
                <CardHeader title="Past scans" description="Open one to see it on the map." />
                {scans.length === 0 ? (
                    <p className="px-4 py-8 text-center text-sm text-muted sm:px-5">{loading ? "Loading" : "No scans yet. Run the first one above."}</p>
                ) : (
                    <ul className="divide-y divide-line">
                        {scans.map((s) => {
                            const current = shown?.id === s.id;
                            const pct = s.total ? Math.round((s.top3 / s.total) * 100) : 0;
                            return (
                                <li key={s.id} className={`flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5 ${current ? "bg-seg" : ""}`}>
                                    <button type="button" onClick={() => void open(s.id)} className="min-w-0 flex-1 text-left">
                                        <span className="block truncate text-sm font-semibold text-ink">{s.keyword}</span>
                                        <span className="block text-[13px] text-muted">
                                            {when(s.created_at)} · {s.grid} by {s.grid} · {miles(s.radius_m)}
                                            {s.created_by ? ` · ${s.created_by}` : ""}
                                        </span>
                                    </button>
                                    <span className="flex shrink-0 items-center gap-4 text-[13px] text-body">
                                        <span>Average <strong className="text-ink">{s.avg_rank}</strong></span>
                                        <span>Top 3 <strong className="text-ink">{pct}%</strong></span>
                                        <ConfirmButton className={btn.smallDanger} confirmLabel="Yes, delete" onConfirm={() => remove(s.id)}>
                                            Delete
                                        </ConfirmButton>
                                    </span>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </Card>
        </div>
    );
}
