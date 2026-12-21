import React, { useEffect, useState } from "react";
import { Card, CardHeader, ConfirmButton, EmptyState, Notice, Spinner, btn } from "./ui";
import type { GbpLocation } from "./BusinessList";

interface Latest {
    location_name: string;
    keyword: string;
    center_lat: number;
    center_lng: number;
    radius_m: number;
    grid: number;
    avg_rank: number;
    top3: number;
    total: number;
    created_at: string;
}

interface Usage {
    nameLookups: number;
    nameLimit: number;
    googleFree: number;
    scansToday: number;
    scanLimit: number;
}

/** One limit as a bar: how much is used, where the app stops, and what that protects. */
function LimitBar({ title, used, limit, note }: { title: string; used: number; limit: number; note: string }) {
    const pct = limit ? Math.min(100, Math.round((used / limit) * 100)) : 0;
    const colour = pct >= 90 ? "bg-red-500" : pct >= 60 ? "bg-amber-500" : "bg-emerald-500";
    return (
        <div className="min-w-0 flex-1 basis-64">
            <div className="flex items-baseline justify-between gap-3">
                <p className="text-[13px] font-semibold text-ink">{title}</p>
                <p className="shrink-0 text-[13px] text-body">
                    <strong className="text-ink">{used.toLocaleString("en-GB")}</strong> of {limit.toLocaleString("en-GB")}
                </p>
            </div>
            <div
                role="meter"
                aria-label={title}
                aria-valuemin={0}
                aria-valuemax={limit}
                aria-valuenow={Math.min(used, limit)}
                className="mt-2 h-2.5 w-full overflow-hidden rounded-full bg-seg ring-1 ring-inset ring-line"
            >
                <div className={`h-full rounded-full ${colour}`} style={{ width: `${Math.max(pct, used > 0 ? 2 : 0)}%` }} />
            </div>
            <p className="mt-1.5 text-[12px] text-muted">{note}</p>
        </div>
    );
}

const locationId = (name: string) => name.split("/").pop() || "";

function when(iso: string): string {
    return new Date(iso).toLocaleDateString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric" });
}

/** The Rank Heatmap page: every business, with its newest scan and a way in to its map. */
export default function RankingsOverview() {
    const [locations, setLocations] = useState<GbpLocation[]>([]);
    const [latest, setLatest] = useState<Latest[]>([]);
    const [usage, setUsage] = useState<Usage | null>(null);
    const [connected, setConnected] = useState(true);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    /** "Scan all" in progress: which business it is on, and what went wrong along the way. */
    const [bulk, setBulk] = useState<{ done: number; total: number; current: string } | null>(null);
    const [bulkResult, setBulkResult] = useState<{ ran: number; failed: string[] } | null>(null);

    useEffect(() => {
        (async () => {
            try {
                const [statusRes, rankRes] = await Promise.all([fetch("/api/google/status"), fetch("/api/rank?overview=1")]);
                const status = await statusRes.json();
                setConnected(!!status.connected);
                const rank = await rankRes.json();
                if (!rankRes.ok) throw new Error(rank.error || "Could not load the scans.");
                setLatest(rank.latest || []);
                setUsage(rank.usage || null);
                if (status.connected) {
                    const [locRes, allowedRes] = await Promise.all([fetch("/api/google/locations"), fetch("/api/google/allowed")]);
                    const locData = await locRes.json();
                    const allowed = (await allowedRes.json().catch(() => ({})))?.allowed;
                    const all: GbpLocation[] = locData.locations || [];
                    setLocations(Array.isArray(allowed) ? all.filter((l) => allowed.includes(l.name)) : all);
                }
            } catch (err: any) {
                setError(err.message);
            } finally {
                setLoading(false);
            }
        })();
    }, []);

    const scannable = locations.filter((loc) => latest.some((s) => s.location_name === loc.name));

    /** Runs every business's latest scan again, one after another, with the same keyword, centre, radius and grid. */
    async function scanAll() {
        setBulkResult(null);
        setError(null);
        const failed: string[] = [];
        let ran = 0;
        for (let i = 0; i < scannable.length; i++) {
            const loc = scannable[i];
            const last = latest.find((s) => s.location_name === loc.name);
            if (!last) continue;
            setBulk({ done: i, total: scannable.length, current: loc.title });
            try {
                const res = await fetch("/api/rank", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({
                        location: loc.name,
                        keyword: last.keyword,
                        lat: last.center_lat,
                        lng: last.center_lng,
                        radiusMiles: last.radius_m / 1609.344,
                        grid: last.grid,
                    }),
                });
                const data = await res.json();
                if (!res.ok) throw new Error(data.error || "The scan failed.");
                const { points: _points, competitors: _competitors, ...summary } = data.scan;
                setLatest((list) => [summary, ...list.filter((s) => s.location_name !== loc.name)]);
                ran++;
            } catch (err: any) {
                failed.push(`${loc.title}: ${err.message}`);
            }
        }
        setBulk(null);
        setBulkResult({ ran, failed });
        fetch("/api/rank?overview=1")
            .then((r) => r.json())
            .then((d) => d.usage && setUsage(d.usage))
            .catch(() => {});
    }

    if (loading) return <Spinner />;

    return (
        <div className="space-y-6">
            {error && <Notice tone="bad">{error}</Notice>}
            {bulk && (
                <Notice tone="info">
                    Scanning {bulk.done + 1} of {bulk.total}: {bulk.current}. Keep this page open until it finishes.
                </Notice>
            )}
            {bulkResult && (
                <Notice tone={bulkResult.failed.length ? "warn" : "ok"} onClose={() => setBulkResult(null)}>
                    {bulkResult.ran === 1 ? "1 business scanned." : `${bulkResult.ran} businesses scanned.`}
                    {bulkResult.failed.length > 0 && (
                        <ul className="mt-1 list-disc pl-5">
                            {bulkResult.failed.map((f) => (
                                <li key={f}>{f}</li>
                            ))}
                        </ul>
                    )}
                </Notice>
            )}
            {usage && (
                <Card>
                    <CardHeader
                        title="Google free allowance"
                        description="Scans use Google's free search, with no monthly limit. Only looking up a competitor's name counts, and this stops by itself long before Google would charge."
                    />
                    <div className="flex flex-wrap gap-x-8 gap-y-5 px-4 py-4 sm:px-5">
                        <LimitBar
                            title="Name lookups this month"
                            used={usage.nameLookups}
                            limit={usage.nameLimit}
                            note={`Stops at ${usage.nameLimit.toLocaleString("en-GB")}. Google allows ${usage.googleFree.toLocaleString("en-GB")} a month at no charge.`}
                        />
                        <LimitBar
                            title="Scans today"
                            used={usage.scansToday}
                            limit={usage.scanLimit}
                            note="A safety stop only. Scans themselves are free."
                        />
                    </div>
                </Card>
            )}
            {!connected ? (
                <EmptyState
                    title="Google is not connected"
                    text="Connect the Google account that manages the Business Profiles to check their rankings."
                    action={<a href="/reviews" className={btn.primary}>Go to Google Reviews</a>}
                />
            ) : locations.length === 0 ? (
                <EmptyState title="No businesses yet" text="Choose the businesses to manage on the Google Reviews page." />
            ) : (
                <Card>
                    <CardHeader
                        title="Businesses"
                        description={
                            scannable.length
                                ? "Open a business to scan where it ranks. Scan all runs each business's latest scan again with the same keyword and area."
                                : "Open a business to scan where it ranks on Google across its area."
                        }
                        actions={
                            scannable.length > 0 ? (
                                <ConfirmButton
                                    className={btn.primary}
                                    confirmLabel={`Yes, scan ${scannable.length === 1 ? "it" : `all ${scannable.length}`}`}
                                    onConfirm={scanAll}
                                    disabled={!!bulk}
                                >
                                    {bulk ? "Scanning" : "Scan all"}
                                </ConfirmButton>
                            ) : undefined
                        }
                    />
                    <ul className="divide-y divide-line">
                        {locations.map((loc) => {
                            const last = latest.find((s) => s.location_name === loc.name);
                            const pct = last && last.total ? Math.round((last.top3 / last.total) * 100) : 0;
                            return (
                                <li key={loc.name} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 sm:px-5">
                                    <div className="min-w-0 flex-1">
                                        <p className="truncate text-sm font-semibold text-ink">{loc.title}</p>
                                        <p className="mt-0.5 text-[13px] text-muted">
                                            {last
                                                ? `"${last.keyword}" on ${when(last.created_at)} · average ${last.avg_rank} · top 3 at ${pct}% of points`
                                                : "Not scanned yet"}
                                        </p>
                                    </div>
                                    <a href={`/business/${locationId(loc.name)}/rankings`} className={btn.small}>
                                        {last ? "Open heatmap" : "Run a scan"}
                                    </a>
                                </li>
                            );
                        })}
                    </ul>
                </Card>
            )}
        </div>
    );
}
