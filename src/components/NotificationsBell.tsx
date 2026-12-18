import React, { useState, useEffect, useRef, useCallback } from "react";

interface Notification {
    id: string;
    type: string;
    title: string;
    body: string;
    location_name: string;
    location_title: string;
    star_rating: number;
    reviewer: string;
    read: number;
    created_at: string;
}

function timeAgo(iso: string): string {
    const s = Math.floor((Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return "just now";
    if (s < 3600) return `${Math.floor(s / 60)}m ago`;
    if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
    return `${Math.floor(s / 86400)}d ago`;
}

export default function NotificationsBell() {
    const [open, setOpen] = useState(false);
    const [items, setItems] = useState<Notification[]>([]);
    const [unread, setUnread] = useState(0);
    const wrapRef = useRef<HTMLDivElement>(null);

    const load = useCallback(async () => {
        try {
            const res = await fetch("/api/notifications");
            if (!res.ok) return;
            const data = await res.json();
            setItems(data.notifications || []);
            setUnread(data.unread || 0);
        } catch {
            /* transient network errors are fine */
        }
    }, []);

    useEffect(() => {
        load();
        const timer = setInterval(load, 60_000);
        const onClickAway = (e: MouseEvent) => {
            if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false);
        };
        document.addEventListener("mousedown", onClickAway);
        return () => {
            clearInterval(timer);
            document.removeEventListener("mousedown", onClickAway);
        };
    }, [load]);

    function toggle() {
        setOpen(!open);
    }

    async function markAllRead() {
        setUnread(0);
        setItems((prev) => prev.map((n) => ({ ...n, read: 1 })));
        await fetch("/api/notifications", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: "{}",
        }).catch(() => {});
    }

    async function markOneRead(id: string) {
        setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read: 1 } : n)));
        setUnread((u) => Math.max(0, u - 1));
        await fetch("/api/notifications", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ id }),
        }).catch(() => {});
    }

    return (
        <div ref={wrapRef} className="relative">
            <button
                onClick={toggle}
                aria-label="Notifications"
                className="relative flex h-10 w-10 items-center justify-center rounded-full text-body transition-colors hover:bg-seg hover:text-ink"
            >
                <svg className="h-5 w-5" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                    <path strokeLinecap="round" strokeLinejoin="round" d="M15 17h5l-1.405-1.405A2.032 2.032 0 0118 14.158V11a6.002 6.002 0 00-4-5.659V5a2 2 0 10-4 0v.341C7.67 6.165 6 8.388 6 11v3.159c0 .538-.214 1.055-.595 1.436L4 17h5m6 0v1a3 3 0 11-6 0v-1m6 0H9" />
                </svg>
                {unread > 0 && (
                    <span className="absolute -right-0.5 -top-0.5 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-white shadow-ctl ring-2 ring-white">
                        {unread > 9 ? "9+" : unread}
                    </span>
                )}
            </button>

            {open && (
                <div className="glass-panel absolute right-0 top-12 z-50 w-96 max-w-[calc(100vw-2.5rem)] origin-top-right animate-[glass-pop_260ms_cubic-bezier(0.32,0.72,0,1)] overflow-hidden rounded-card shadow-pop">
                    <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
                        <p className="text-sm font-semibold text-ink">Notifications</p>
                        {unread > 0 && (
                            <button
                                onClick={markAllRead}
                                className="relative text-xs font-semibold text-primary-ink after:absolute after:-inset-x-2 after:-inset-y-3 hover:underline"
                            >
                                Mark all as read
                            </button>
                        )}
                    </div>
                    <div className="max-h-[420px] overflow-y-auto">
                        {items.length === 0 ? (
                            <p className="px-5 py-10 text-center text-sm text-faint">No notifications yet.</p>
                        ) : (
                            items.map((n) => {
                                const locId = (n.location_name || "").split("/").pop();
                                return (
                                    <a
                                        key={n.id}
                                        href={locId ? `/business/${locId}` : "#"}
                                        className={`block border-b border-line px-5 py-4 transition-colors hover:bg-rail ${
                                            !n.read ? "bg-primary/[0.05]" : ""
                                        }`}
                                    >
                                        <span className="flex items-start gap-3">
                                            <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-amber-500/[0.18] text-amber-600">
                                                <svg className="h-4 w-4" fill="currentColor" viewBox="0 0 24 24" aria-hidden="true"><path d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" /></svg>
                                            </span>
                                            <span className="min-w-0">
                                                <span className="block text-sm font-semibold text-ink">{n.title}</span>
                                                {n.body && (
                                                    <span className="mt-0.5 block truncate text-xs text-muted">{n.body}</span>
                                                )}
                                                <span className="mt-1 block text-[11px] font-semibold uppercase tracking-wider text-faint">
                                                    {timeAgo(n.created_at)}
                                                </span>
                                            </span>
                                            {!n.read && (
                                                <button
                                                    onClick={(e) => {
                                                        e.preventDefault();
                                                        e.stopPropagation();
                                                        markOneRead(n.id);
                                                    }}
                                                    title="Mark as read"
                                                    className="ml-auto flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-primary-ink transition-colors hover:bg-primary-soft"
                                                >
                                                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                                                        <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                                                    </svg>
                                                </button>
                                            )}
                                        </span>
                                    </a>
                                );
                            })
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
