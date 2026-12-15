import type { APIRoute } from 'astro';
import { getAllLinks, addLink, deleteLink, updateLink, queryD1 } from '../../lib/storage';
import { v4 as uuidv4 } from 'uuid';
import { nanoid } from 'nanoid';
import { apiMe, unauthorized, forbidden } from "../../lib/access";


export const GET: APIRoute = async ({ request }) => {
    // Signed-in only: the public review page reads its own link server-side (review/[slug].astro).
    const me = await apiMe(request);
    if (!me) return unauthorized();
    try {
        const links = (await getAllLinks()).filter((l) => me.canLink(l.id));
        return new Response(JSON.stringify(links), {
            status: 200,
            headers: { 'Content-Type': 'application/json' }
        });
    } catch (error) {
        return new Response(JSON.stringify({ error: 'Failed to fetch links' }), { status: 500 });
    }
};

export const POST: APIRoute = async ({ request }) => {
    // Require auth for creating links
    const me = await apiMe(request);
    if (!me) return unauthorized();

    try {
        const body = await request.json();
        const { businessName, gmbReviewLink, logoUrl, backgroundImageUrl } = body;

        if (!businessName || !gmbReviewLink) {
            return new Response(JSON.stringify({ error: 'Business name and GMB review link are required' }), { status: 400 });
        }

        const slug = nanoid(10);
        const newLink = {
            id: uuidv4(),
            slug,
            businessName,
            gmbReviewLink,
            logoUrl: logoUrl || "",
            backgroundImageUrl: backgroundImageUrl || "",
            createdAt: new Date().toISOString(),
        };

        await addLink(newLink);
        // A client's new review page is theirs straight away.
        if (!me.isAdmin) {
            await queryD1("INSERT OR IGNORE INTO user_links (user_id, link_id) VALUES (?, ?)", [me.id, newLink.id]);
        }
        console.log("Successfully created link:", slug);
        return new Response(JSON.stringify(newLink), { status: 201 });
    } catch (error: any) {
        console.error("Link creation error:", error.message || error);
        return new Response(JSON.stringify({ error: error.message || 'Failed to create link' }), { status: 500 });
    }
};

export const DELETE: APIRoute = async ({ request, url }) => {
    // Require auth for deleting links
    const me = await apiMe(request);
    if (!me) return unauthorized();

    try {
        const id = url.searchParams.get('id');
        if (!id) return new Response(JSON.stringify({ error: 'Link ID is required' }), { status: 400 });
        if (!me.canLink(id)) return forbidden();

        console.log("Attempting to delete link:", id);
        const deleted = await deleteLink(id);
        console.log("Delete result:", deleted);

        if (!deleted) return new Response(JSON.stringify({ error: 'Link not found' }), { status: 404 });

        return new Response(JSON.stringify({ message: 'Link deleted' }), { status: 200 });
    } catch (error: any) {
        console.error("Delete API error:", error.message || error);
        return new Response(JSON.stringify({ error: error.message || 'Failed to delete link' }), { status: 500 });
    }
};

export const PATCH: APIRoute = async ({ request, url }) => {
    // Require auth for updating links
    const me = await apiMe(request);
    if (!me) return unauthorized();

    try {
        const id = url.searchParams.get('id');
        if (!id) return new Response(JSON.stringify({ error: 'Link ID is required' }), { status: 400 });
        if (!me.canLink(id)) return forbidden();

        const body = await request.json();
        const success = await updateLink(id, body);

        if (!success) {
            return new Response(JSON.stringify({ error: 'Link not found or update failed' }), { status: 404 });
        }

        return new Response(JSON.stringify({ message: 'Link updated' }), { status: 200 });
    } catch (error) {
        return new Response(JSON.stringify({ error: 'Failed to update link' }), { status: 500 });
    }
};
