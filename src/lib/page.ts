import type { AstroGlobal } from "astro";
import { meFromToken, type Me } from "./access";

/**
 * The signed-in user for a page, or null. Every admin page calls this and
 * redirects to /login on null, so the check lives in one place. The result is
 * kept on Astro.locals so the layout can read it without asking again.
 */
export async function pageUser(Astro: AstroGlobal): Promise<Me | null> {
    const locals = Astro.locals as { me?: Me | null };
    if (locals.me !== undefined) return locals.me;
    const cookie = Astro.cookies.get("admin_session")?.value;
    locals.me = await meFromToken(cookie);
    return locals.me;
}

/** Where to send someone back to after signing in. */
export function loginUrl(Astro: AstroGlobal): string {
    const next = Astro.url.pathname + Astro.url.search;
    return next && next !== "/" ? `/login?next=${encodeURIComponent(next)}` : "/login";
}
