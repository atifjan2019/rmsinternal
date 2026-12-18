import React, { useState } from "react";

export default function LogoutButton() {
    const [busy, setBusy] = useState(false);
    return (
        <button
            type="button"
            disabled={busy}
            onClick={async () => {
                setBusy(true);
                await fetch("/api/auth/logout", { method: "POST" }).catch(() => {});
                window.location.href = "/login";
            }}
            className="flex min-h-10 w-full items-center gap-3 rounded-xl px-3 text-sm font-medium text-body transition-colors hover:bg-red-500/[0.12] hover:text-red-600 disabled:opacity-60"
        >
            <svg className="h-[18px] w-[18px] shrink-0" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M9 21H5a2 2 0 01-2-2V5a2 2 0 012-2h4M16 17l5-5-5-5M21 12H9" />
            </svg>
            {busy ? "Signing out" : "Sign out"}
        </button>
    );
}
