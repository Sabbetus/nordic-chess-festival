// The guests the daily social media job introduces, in the order of the guests page. The Worker reads this file
// (it cannot read the content collection at run time). Only guests that have both social pictures (feed and story) are listed; the
// pictures are made by scripts/make-social-cards.mjs.
import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

export const GET: APIRoute = async () => {
  const guests = (await getCollection('guests'))
    .filter((g) => !g.data.placeholder && !g.data.socialSkip && existsSync(join(process.cwd(), 'public/social/guests', `${g.id}.jpg`)) && existsSync(join(process.cwd(), 'public/social/stories', `${g.id}.jpg`)))
    .sort((a, b) => a.data.order - b.data.order)
    .map((g) => ({
      slug: g.id,
      name: g.data.name,
      tagline: g.data.tagline?.en ?? '',
      bio: (g.data.bio?.en ?? '').trim().split(/\n\s*\n/)[0].trim(),
    }));
  return new Response(JSON.stringify({ guests }, null, 2), { headers: { 'content-type': 'application/json' } });
};
