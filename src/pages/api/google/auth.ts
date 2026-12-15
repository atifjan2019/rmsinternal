import type { APIRoute } from "astro";
import { meFromToken } from "../../../lib/access";
import { getAuthUrl } from "../../../lib/google";

export const GET: APIRoute = async ({ request, url, cookies, redirect }) => {
    const me = await meFromToken(cookies.get("admin_session")?.value);
    if (!me) return redirect("/login");
    // Connecting the Google account is an admin job: it serves every business.
    if (!me.isAdmin) return redirect("/dashboard");

    const state = crypto.randomUUID();
    cookies.set("google_oauth_state", state, {
        path: "/",
        httpOnly: true,
        secure: url.protocol === "https:",
        maxAge: 600,
        sameSite: "lax",
    });

    const redirectUri = `${url.origin}/api/google/callback`;
    return redirect(getAuthUrl(redirectUri, state));
};
