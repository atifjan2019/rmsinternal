import React, { useEffect, useMemo, useState } from "react";
import { btn, input, label, Card, CardHeader, ConfirmButton, Notice, Spinner } from "./ui";

interface User {
    id: string;
    username: string;
    role: "admin" | "client";
    active: boolean;
    links: string[];
    locations: string[];
}
interface Link {
    id: string;
    businessName: string;
    slug: string;
}
interface Location {
    name: string;
    title: string;
    address?: string;
}

/**
 * Users and what each one can see. Admins see everything; a client sees only the review pages
 * and Google businesses ticked here, and can fully manage those.
 */
export default function UsersManager() {
    const [users, setUsers] = useState<User[] | null>(null);
    const [meId, setMeId] = useState("");
    const [links, setLinks] = useState<Link[]>([]);
    const [locations, setLocations] = useState<Location[]>([]);
    const [message, setMessage] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
    const [open, setOpen] = useState<string | null>(null);

    const load = async () => {
        const [u, l, g] = await Promise.all([fetch("/api/users"), fetch("/api/links"), fetch("/api/google/locations")]);
        const ud = await u.json();
        if (!u.ok) {
            setMessage({ tone: "bad", text: ud.error || "Could not load users." });
            setUsers([]);
            return;
        }
        setUsers(ud.users);
        setMeId(ud.me);
        if (l.ok) setLinks(await l.json());
        if (g.ok) setLocations(((await g.json()).locations || []) as Location[]);
    };

    useEffect(() => {
        load();
    }, []);

    if (!users) return <Spinner label="Loading users" />;

    return (
        <div className="space-y-6">
            {message && (
                <Notice tone={message.tone} onClose={() => setMessage(null)}>
                    {message.text}
                </Notice>
            )}

            <NewUser
                onCreated={async (id, name) => {
                    setMessage({ tone: "ok", text: `${name} was added. Now tick what they can see.` });
                    await load();
                    setOpen(id);
                }}
                onError={(text) => setMessage({ tone: "bad", text })}
            />

            <Card>
                <CardHeader title="Users" description="Admins see everything. Clients only see the businesses and review pages ticked for them." />
                <ul className="divide-y divide-slate-200">
                    {users.map((u) => (
                        <li key={u.id}>
                            <button
                                type="button"
                                onClick={() => setOpen(open === u.id ? null : u.id)}
                                aria-expanded={open === u.id}
                                className="flex w-full items-center justify-between gap-3 px-5 py-4 text-left hover:bg-slate-50"
                            >
                                <span className="min-w-0">
                                    <span className="block truncate font-semibold text-slate-900">
                                        {u.username}
                                        {u.id === meId && <span className="ml-2 text-xs font-medium text-slate-400">you</span>}
                                    </span>
                                    <span className="mt-0.5 block text-sm text-slate-500">
                                        {u.role === "admin"
                                            ? "Admin, sees everything"
                                            : `Client, ${u.locations.length} ${u.locations.length === 1 ? "business" : "businesses"}, ${u.links.length} review ${u.links.length === 1 ? "page" : "pages"}`}
                                        {!u.active && <span className="font-semibold text-red-600">, switched off</span>}
                                    </span>
                                </span>
                                <svg className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${open === u.id ? "rotate-180" : ""}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 9l6 6 6-6" />
                                </svg>
                            </button>
                            {open === u.id && (
                                <UserEditor
                                    user={u}
                                    isMe={u.id === meId}
                                    links={links}
                                    locations={locations}
                                    onSaved={async (text) => {
                                        setMessage({ tone: "ok", text });
                                        await load();
                                    }}
                                    onDeleted={async () => {
                                        setMessage({ tone: "ok", text: `${u.username} was deleted.` });
                                        setOpen(null);
                                        await load();
                                    }}
                                    onError={(text) => setMessage({ tone: "bad", text })}
                                />
                            )}
                        </li>
                    ))}
                </ul>
            </Card>
        </div>
    );
}

async function post(body: Record<string, unknown>) {
    const res = await fetch("/api/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Something went wrong.");
    return data;
}

function NewUser({ onCreated, onError }: { onCreated: (id: string, name: string) => void; onError: (text: string) => void }) {
    const [username, setUsername] = useState("");
    const [password, setPassword] = useState("");
    const [role, setRole] = useState<"client" | "admin">("client");
    const [busy, setBusy] = useState(false);

    const submit = async (e: React.FormEvent) => {
        e.preventDefault();
        setBusy(true);
        try {
            const { id } = await post({ action: "create", username, password, role });
            onCreated(id, username);
            setUsername("");
            setPassword("");
            setRole("client");
        } catch (err: any) {
            onError(err.message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <Card>
            <CardHeader title="Add a user" description="They sign in at rms.webspires.co.uk with this username and password." />
            <form onSubmit={submit} className="grid gap-4 px-5 py-5 sm:grid-cols-[1fr_1fr_10rem_auto] sm:items-end">
                <div>
                    <label htmlFor="nu-name" className={label}>Username or email</label>
                    <input id="nu-name" className={input} value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" required />
                </div>
                <div>
                    <label htmlFor="nu-pass" className={label}>Password</label>
                    <input id="nu-pass" className={input} type="text" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" minLength={8} placeholder="At least 8 characters" required />
                </div>
                <div>
                    <label htmlFor="nu-role" className={label}>Role</label>
                    <select id="nu-role" className={input} value={role} onChange={(e) => setRole(e.target.value as "client" | "admin")}>
                        <option value="client">Client</option>
                        <option value="admin">Admin</option>
                    </select>
                </div>
                <button type="submit" className={btn.primary} disabled={busy}>
                    {busy ? "Adding" : "Add user"}
                </button>
            </form>
        </Card>
    );
}

function UserEditor({
    user,
    isMe,
    links,
    locations,
    onSaved,
    onDeleted,
    onError,
}: {
    user: User;
    isMe: boolean;
    links: Link[];
    locations: Location[];
    onSaved: (text: string) => void;
    onDeleted: () => void;
    onError: (text: string) => void;
}) {
    const [role, setRole] = useState(user.role);
    const [active, setActive] = useState(user.active);
    const [password, setPassword] = useState("");
    const [pickedLinks, setPickedLinks] = useState(new Set(user.links));
    const [pickedLocations, setPickedLocations] = useState(new Set(user.locations));
    const [busy, setBusy] = useState(false);

    // Assignments that point at something no longer listed (deleted page, removed business) stay saved but are shown.
    const unknownLocations = useMemo(() => user.locations.filter((n) => !locations.some((l) => l.name === n)), [user, locations]);

    const toggle = (set: Set<string>, value: string, update: (s: Set<string>) => void) => {
        const next = new Set(set);
        next.has(value) ? next.delete(value) : next.add(value);
        update(next);
    };

    const save = async () => {
        setBusy(true);
        try {
            await post({
                action: "update",
                id: user.id,
                role,
                active,
                ...(password ? { password } : {}),
                links: [...pickedLinks],
                locations: [...pickedLocations],
            });
            setPassword("");
            onSaved(`${user.username} was saved.`);
        } catch (err: any) {
            onError(err.message);
        } finally {
            setBusy(false);
        }
    };

    return (
        <div className="space-y-6 border-t border-slate-100 bg-slate-50/60 px-5 py-5">
            <div className="grid gap-4 sm:grid-cols-3">
                <div>
                    <label htmlFor={`role-${user.id}`} className={label}>Role</label>
                    <select id={`role-${user.id}`} className={input} value={role} disabled={isMe} onChange={(e) => setRole(e.target.value as "client" | "admin")}>
                        <option value="client">Client</option>
                        <option value="admin">Admin</option>
                    </select>
                </div>
                <div>
                    <label htmlFor={`pw-${user.id}`} className={label}>New password</label>
                    <input id={`pw-${user.id}`} className={input} type="text" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Leave empty to keep" autoComplete="new-password" />
                </div>
                <label className="flex items-center gap-3 self-end rounded-lg border border-slate-300 bg-white px-3.5 py-2.5 text-sm font-semibold text-slate-700">
                    <input type="checkbox" className="h-4 w-4" checked={active} disabled={isMe} onChange={(e) => setActive(e.target.checked)} />
                    Can sign in
                </label>
            </div>

            {role === "client" ? (
                <div className="grid gap-6 lg:grid-cols-2">
                    <Picker
                        title="Google businesses"
                        hint="Their reviews, replies, auto-reply and auto posts."
                        empty="No Google businesses are loaded yet. Open Google Reviews first."
                        items={[
                            ...locations.map((l) => ({ value: l.name, label: l.title, sub: l.address })),
                            ...unknownLocations.map((n) => ({ value: n, label: "Business no longer listed", sub: n })),
                        ]}
                        picked={pickedLocations}
                        onToggle={(v) => toggle(pickedLocations, v, setPickedLocations)}
                    />
                    <Picker
                        title="Review pages"
                        hint="The page, its settings and its private feedback."
                        empty="There are no review pages yet."
                        items={links.map((l) => ({ value: l.id, label: l.businessName, sub: `/review/${l.slug}` }))}
                        picked={pickedLinks}
                        onToggle={(v) => toggle(pickedLinks, v, setPickedLinks)}
                    />
                </div>
            ) : (
                <p className="text-sm text-slate-500">Admins see every business and review page, and can change settings and users.</p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
                <button type="button" className={btn.primary} onClick={save} disabled={busy}>
                    {busy ? "Saving" : "Save"}
                </button>
                {!isMe && (
                    <ConfirmButton
                        confirmLabel="Yes, delete"
                        onConfirm={async () => {
                            try {
                                await post({ action: "delete", id: user.id });
                                onDeleted();
                            } catch (err: any) {
                                onError(err.message);
                            }
                        }}
                    >
                        Delete user
                    </ConfirmButton>
                )}
            </div>
        </div>
    );
}

function Picker({
    title,
    hint,
    empty,
    items,
    picked,
    onToggle,
}: {
    title: string;
    hint: string;
    empty: string;
    items: { value: string; label: string; sub?: string }[];
    picked: Set<string>;
    onToggle: (value: string) => void;
}) {
    const [q, setQ] = useState("");
    const shown = items.filter((i) => `${i.label} ${i.sub || ""}`.toLowerCase().includes(q.trim().toLowerCase()));

    return (
        <div className="min-w-0 rounded-lg border border-slate-200 bg-white">
            <div className="border-b border-slate-200 px-4 py-3">
                <p className="font-semibold text-slate-900">
                    {title} <span className="font-normal text-slate-500">({picked.size} ticked)</span>
                </p>
                <p className="text-sm text-slate-500">{hint}</p>
                {items.length > 8 && (
                    <input className={`${input} mt-3`} placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label={`Search ${title}`} />
                )}
            </div>
            {items.length === 0 ? (
                <p className="px-4 py-6 text-sm text-slate-500">{empty}</p>
            ) : (
                <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                    {shown.map((i) => (
                        <li key={i.value}>
                            <label className="flex cursor-pointer items-start gap-3 px-4 py-2.5 hover:bg-slate-50">
                                <input type="checkbox" className="mt-0.5 h-4 w-4 shrink-0" checked={picked.has(i.value)} onChange={() => onToggle(i.value)} />
                                <span className="min-w-0">
                                    <span className="block truncate text-sm font-medium text-slate-900">{i.label}</span>
                                    {i.sub && <span className="block truncate text-xs text-slate-500">{i.sub}</span>}
                                </span>
                            </label>
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}
