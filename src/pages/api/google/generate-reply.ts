import type { APIRoute } from "astro";
import { generateReviewReply, aiConfigured } from "../../../lib/ai";
import { apiMe, unauthorized, forbidden } from "../../../lib/access";


/** Generates an AI reply draft for a review (does not post it). */
export const POST: APIRoute = async ({ request }) => {
    const me = await apiMe(request);
    if (!me) return unauthorized();

    if (!(await aiConfigured())) {
        return new Response(JSON.stringify({ error: "No AI connection is set up. Add a key on the Settings page." }), { status: 400 });
    }

    try {
        const { reviewerName, starRating, comment, businessName, instructions } = await request.json();

        if (!starRating || !businessName) {
            return new Response(JSON.stringify({ error: "starRating and businessName are required" }), { status: 400 });
        }

        const reply = await generateReviewReply({
            reviewerName: reviewerName || "",
            starRating: Number(starRating),
            comment,
            businessName,
            instructions,
        });

        return new Response(JSON.stringify({ reply }), {
            status: 200,
            headers: { "Content-Type": "application/json" },
        });
    } catch (err: any) {
        console.error("Generate reply error:", err.message);
        return new Response(JSON.stringify({ error: err.message }), { status: 500 });
    }
};
