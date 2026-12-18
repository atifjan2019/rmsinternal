import React, { useState } from "react";

/**
 * The few building blocks every admin screen is made of, so they all look
 * the same: one card style, one set of buttons, one way to show a message,
 * and one way to confirm something destructive (no browser alert boxes).
 */

/** Pill buttons. Every size is at least 36px tall so it is easy to tap (40px on phones). */
const pill =
    "inline-flex min-h-10 items-center justify-center gap-2 rounded-full px-4 py-1.5 text-sm font-semibold transition-[background-color,box-shadow,color,transform] duration-150 ease-glass active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 sm:min-h-9";

const smallPill =
    "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full px-3.5 py-1 text-[13px] font-semibold shadow-ctl ring-1 ring-inset transition-[background-color,box-shadow,color,transform] duration-150 ease-glass active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50";

export const btn = {
    primary: `${pill} bg-primary text-white shadow-primary hover:bg-primary-hover`,
    dark: `${pill} bg-ink text-white shadow-ctl hover:bg-black`,
    secondary: `${pill} bg-field text-ink shadow-ctl ring-1 ring-inset ring-line hover:bg-white hover:ring-line-strong`,
    ghost: `${pill} text-body hover:bg-seg hover:text-ink`,
    danger: `${pill} bg-field text-red-600 shadow-ctl ring-1 ring-inset ring-red-200 hover:bg-red-50`,
    small: `${smallPill} bg-field text-ink ring-line hover:bg-white hover:ring-line-strong`,
    smallDanger: `${smallPill} bg-field text-red-600 ring-red-200 hover:bg-red-50`,
    smallGhost: "inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full px-3.5 py-1 text-[13px] font-semibold text-muted transition-colors duration-150 hover:bg-seg hover:text-ink disabled:pointer-events-none disabled:opacity-50",
    smallDark: `${smallPill} bg-ink text-white ring-transparent hover:bg-black`,
    /** A link-style action inside a line of text, still easy to tap. */
    link: "inline-flex min-h-9 items-center rounded-full px-2 text-[13px] font-semibold text-primary-ink hover:underline disabled:opacity-50",
};

/** Text fields, selects and text areas. 16px on phones so iOS does not zoom into a focused field. */
export const input =
    "w-full rounded-xl border-0 bg-field px-3.5 py-2.5 text-base text-ink placeholder-faint shadow-ctl outline-none ring-1 ring-inset ring-line-strong transition-shadow duration-150 focus:bg-white focus:shadow-focus focus:ring-primary disabled:opacity-60 sm:text-sm";

export const label = "mb-1.5 block text-[13px] font-semibold text-ink";

/** One glass card: the surface every list, form and panel sits on. */
export const card = "overflow-hidden rounded-card border border-edge bg-card shadow-card";

export function Card({ children, className = "" }: { children: React.ReactNode; className?: string }) {
    return <div className={`${card} ${className}`}>{children}</div>;
}

export function CardHeader({ title, description, actions }: { title: string; description?: string; actions?: React.ReactNode }) {
    return (
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line px-4 py-3.5 sm:px-5">
            <div className="min-w-0">
                <h2 className="text-[15px] font-semibold text-ink">{title}</h2>
                {description && <p className="mt-0.5 text-[13px] text-muted">{description}</p>}
            </div>
            {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </div>
    );
}

export function Notice({ tone, children, onClose }: { tone: "ok" | "bad" | "info" | "warn"; children: React.ReactNode; onClose?: () => void }) {
    const tones = {
        ok: "bg-emerald-500/[0.14] text-emerald-900 ring-emerald-600/20",
        bad: "bg-red-500/[0.11] text-red-800 ring-red-600/20",
        info: "bg-card text-body ring-line",
        warn: "bg-amber-500/[0.18] text-amber-950 ring-amber-600/25",
    };
    return (
        <div role={tone === "bad" ? "alert" : "status"} className={`flex items-start justify-between gap-3 rounded-2xl px-4 py-3 text-sm font-medium ring-1 ring-inset ${tones[tone]}`}>
            <div className="min-w-0 break-words">{children}</div>
            {onClose && (
                <button type="button" onClick={onClose} aria-label="Dismiss" className="relative shrink-0 rounded-full opacity-60 after:absolute after:-inset-2.5 hover:opacity-100">
                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}><path strokeLinecap="round" d="M6 6l12 12M18 6L6 18" /></svg>
                </button>
            )}
        </div>
    );
}

export function Spinner({ label = "Loading" }: { label?: string }) {
    return (
        <div role="status" className="flex items-center justify-center gap-3 py-16 text-sm text-muted">
            <svg className="h-5 w-5 animate-spin" fill="none" viewBox="0 0 24 24" aria-hidden="true">
                <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
                <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z" />
            </svg>
            {label}
        </div>
    );
}

export function EmptyState({ title, text, action }: { title: string; text?: string; action?: React.ReactNode }) {
    return (
        <div className={`${card} px-6 py-14 text-center`}>
            <h3 className="text-base font-semibold text-ink">{title}</h3>
            {text && <p className="mx-auto mt-1 max-w-md text-sm text-muted">{text}</p>}
            {action && <div className="mt-5">{action}</div>}
        </div>
    );
}

export function Stars({ rating, className = "h-4 w-4" }: { rating: number; className?: string }) {
    return (
        <span className="inline-flex gap-0.5" aria-label={`${rating} out of 5 stars`}>
            {[1, 2, 3, 4, 5].map((i) => (
                <svg key={i} className={`${className} ${i <= rating ? "text-amber-400" : "text-slate-300"}`} fill="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path d="M11.049 2.927c.3-.921 1.603-.921 1.902 0l1.519 4.674a1 1 0 00.95.69h4.915c.969 0 1.371 1.24.588 1.81l-3.976 2.888a1 1 0 00-.363 1.118l1.518 4.674c.3.922-.755 1.688-1.538 1.118l-3.976-2.888a1 1 0 00-1.176 0l-3.976 2.888c-.783.57-1.838-.197-1.538-1.118l1.518-4.674a1 1 0 00-.363-1.118l-3.976-2.888c-.784-.57-.38-1.81.588-1.81h4.914a1 1 0 00.951-.69l1.519-4.674z" />
                </svg>
            ))}
        </span>
    );
}

/**
 * A destructive button that asks on the spot: the first press turns it into
 * "Sure? Yes / No", so a slip of the mouse does nothing and no browser alert
 * box appears.
 */
export function ConfirmButton({
    children,
    confirmLabel = "Yes, do it",
    onConfirm,
    disabled,
    className = btn.danger,
}: {
    children: React.ReactNode;
    confirmLabel?: string;
    onConfirm: () => void | Promise<void>;
    disabled?: boolean;
    className?: string;
}) {
    const [asking, setAsking] = useState(false);
    if (asking) {
        return (
            <span className="inline-flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold text-body">Are you sure?</span>
                <button
                    type="button"
                    className={btn.danger}
                    onClick={async () => {
                        setAsking(false);
                        await onConfirm();
                    }}
                >
                    {confirmLabel}
                </button>
                <button type="button" className={btn.ghost} onClick={() => setAsking(false)}>
                    No
                </button>
            </span>
        );
    }
    return (
        <button type="button" className={className} disabled={disabled} onClick={() => setAsking(true)}>
            {children}
        </button>
    );
}

/** Tabs that are real links, so each view has its own address and the Back button works. */
export function LinkTabs({ tabs, current }: { tabs: { href: string; label: string; count?: number }[]; current: string }) {
    return (
        <nav className="flex max-w-full gap-0.5 overflow-x-auto rounded-full bg-seg p-0.5 sm:inline-flex" aria-label="Sections">
            {tabs.map((t) => {
                const active = t.href === current;
                return (
                    <a
                        key={t.href}
                        href={t.href}
                        aria-current={active ? "page" : undefined}
                        className={`inline-flex min-h-9 flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-full px-4 text-[13px] font-semibold transition-colors duration-150 sm:flex-none ${
                            active ? "bg-white text-ink shadow-seg" : "text-muted hover:text-ink"
                        }`}
                    >
                        {t.label}
                        {typeof t.count === "number" && (
                            <span className={`rounded-full px-2 py-0.5 text-xs ${active ? "bg-primary-soft text-primary-ink" : "bg-seg text-muted"}`}>{t.count}</span>
                        )}
                    </a>
                );
            })}
        </nav>
    );
}
