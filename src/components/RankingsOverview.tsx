import React, { useEffect, useState } from "react";
import { Card, CardHeader, EmptyState, Notice, Spinner, btn } from "./ui";
import type { GbpLocation } from "./BusinessList";

interface Latest {
    location_name: string;
    keyword: string;
    grid: number;
    avg_rank: number;
    top3: number;
    total: number;
    created_at: string;
}

const locationId = (name: string) => name.split("/").pop() || "";

function when(iso: string): string {
    return new Date(iso).toLocaleDateString("en-GB", { timeZone: "Europe/London", day: "numeric", month: "short", year: "numeric" });
}

/** The Rank Heatmap page: every business, with its newest scan and a way in to its map. */
export default function RankingsOverview() {
    const [locations, setLocations] = useState<GbpLocation[]>([]);
    const [latest, setLatest] = useState<Latest[]>([]);
    const [connected, setConnected] = useState(true);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);

    useEffect(() => {
        (async () => {
            try {
                const [statusRes, rankRes] = await Promise.all([fetch("/api/google/status"), fetch("/api/rank?overview=1")]);
                const status = await statusRes.json();
                setConnected(!!status.connected);
                const rank = await rankRes.json();
                if (!rankRes.ok) throw new Error(rank.error || "Could not load the scans.");
                setLatest(rank.latest || []);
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

    if (loading) return <Spinner />;

    return (
        <div className="space-y-6">
            {error && <Notice tone="bad">{error}</Notice>}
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
                    <CardHeader title="Businesses" description="Open a business to scan where it ranks on Google across its area." />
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
