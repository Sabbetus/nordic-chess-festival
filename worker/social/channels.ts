// Posting one picture with a text to each network. Each function returns the id of what was published.
import type { Env } from '../types.ts';
import type { Post } from './text.ts';
import { getToken } from './store.ts';
import type { Channel } from './store.ts';
import { ApiError, GRAPH, THREADS, api, xAccessToken } from './tokens.ts';

export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Tests turn the waiting off. */
/** Threads allows one topic tag per post, sent in its own field. */
export const THREADS_TOPIC = 'Chess';
export const timing = { poll: 3000, tries: 20, /** Threads sometimes cannot find a post it has just reported as ready: wait this long and publish it again. */ publishWait: 30_000, /** Pause before Instagram and Threads, so Meta's calls are not all made in one burst. */ gap: 20_000 };

const form = (o: Record<string, string>) => ({ method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(o).toString() });

async function facebook(env: Env, post: Post): Promise<string> {
  const token = await getToken(env.DB!, 'facebook_page'); const page = await getToken(env.DB!, 'facebook_page_id');
  if (!token || !page) throw new ApiError('not set up (run setup)');
  const r = await api(`${GRAPH}/${page.value}/photos`, form({ url: post.image, caption: post.long, alt_text_custom: post.alt, access_token: token.value }));
  const id = String(r.post_id ?? r.id);
  // The page story. The feed post is already out, so a story failure is reported but does not fail the channel.
  try { return `${id}, story ${await facebookStory(env, post)}`; } catch (e) { return `${id}, story FAILED: ${(e as Error).message}`; }
}

/** Publishes the guest's 9:16 picture as a Facebook page story: first as an unpublished photo, then as a story; returns the story's id. */
export async function facebookStory(env: Env, post: Post): Promise<string> {
  const token = await getToken(env.DB!, 'facebook_page'); const page = await getToken(env.DB!, 'facebook_page_id');
  if (!token || !page) throw new ApiError('not set up (run setup)');
  const photo = await api(`${GRAPH}/${page.value}/photos`, form({ url: post.story, published: 'false', access_token: token.value }));
  const s = await api(`${GRAPH}/${page.value}/photo_stories`, form({ photo_id: String(photo.id), access_token: token.value }));
  return String(s.post_id ?? s.id ?? 'ok');
}

async function instagram(env: Env, post: Post): Promise<string> {
  const token = await getToken(env.DB!, 'facebook_page'); const ig = await getToken(env.DB!, 'instagram_id');
  if (!token || !ig) throw new ApiError('not set up (run setup)');
  const c = await api(`${GRAPH}/${ig.value}/media`, form({ image_url: post.image, caption: post.instagram, alt_text: post.alt, access_token: token.value }));
  let ready = false;
  for (let i = 0; i < timing.tries && !ready; i++) {
    const s = await api(`${GRAPH}/${c.id}?${new URLSearchParams({ fields: 'status_code', access_token: token.value })}`);
    if (s.status_code === 'FINISHED') { ready = true; continue; }
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new ApiError(`Instagram could not process the picture (${s.status_code})`);
    await sleep(timing.poll);
  }
  if (!ready) throw new ApiError('Instagram did not finish processing the picture in time (not published)');
  const r = await api(`${GRAPH}/${ig.value}/media_publish`, form({ creation_id: c.id, access_token: token.value }));
  // The story (disappears after 24 hours). The feed post is already out, so a story failure is reported but does not fail the channel.
  try { return `${r.id}, story ${await instagramStory(env, post)}`; } catch (e) { return `${r.id}, story FAILED: ${(e as Error).message}`; }
}

/** Publishes the guest's picture as an Instagram story; returns the story's id. */
export async function instagramStory(env: Env, post: Post): Promise<string> {
  const token = await getToken(env.DB!, 'facebook_page'); const ig = await getToken(env.DB!, 'instagram_id');
  if (!token || !ig) throw new ApiError('not set up (run setup)');
  const sc = await api(`${GRAPH}/${ig.value}/media`, form({ image_url: post.story, media_type: 'STORIES', access_token: token.value }));
  let ready = false;
  for (let i = 0; i < timing.tries && !ready; i++) {
    const s = await api(`${GRAPH}/${sc.id}?${new URLSearchParams({ fields: 'status_code', access_token: token.value })}`);
    if (s.status_code === 'FINISHED') { ready = true; continue; }
    if (s.status_code === 'ERROR' || s.status_code === 'EXPIRED') throw new ApiError(`Instagram could not process the story (${s.status_code})`);
    await sleep(timing.poll);
  }
  if (!ready) throw new ApiError('Instagram did not finish processing the story in time (not published)');
  const sr = await api(`${GRAPH}/${ig.value}/media_publish`, form({ creation_id: sc.id, access_token: token.value }));
  return String(sr.id);
}

/** Names the step in an API error, since Meta's messages alone do not say which call was refused. */
async function step<T>(name: string, call: Promise<T>): Promise<T> {
  try { return await call; } catch (e) { throw e instanceof ApiError ? new ApiError(`${name}: ${e.message}`) : e; }
}

/** Publishes a prepared Threads post. Publishing the same prepared post again cannot make a second one. */
async function threadsPublish(user: string, id: string, token: string): Promise<string> {
  for (let attempt = 0; ; attempt++) {
    try {
      return String((await api(`${THREADS}/v1.0/${user}/threads_publish`, form({ creation_id: id, access_token: token }))).id);
    } catch (e) {
      if (attempt >= 2 || !(e instanceof ApiError) || !e.message.includes('requested resource does not exist')) throw e instanceof ApiError ? new ApiError(`Threads publish: ${e.message}`) : e;
      await sleep(timing.publishWait);
    }
  }
}

async function threads(env: Env, post: Post): Promise<string> {
  const token = await getToken(env.DB!, 'threads'); const user = await getToken(env.DB!, 'threads_id');
  if (!token || !user) throw new ApiError('not set up (run setup)');
  const c = await step('Threads create', api(`${THREADS}/v1.0/${user.value}/threads`, form({ media_type: 'IMAGE', image_url: post.image, text: post.threads, alt_text: post.alt, topic_tag: THREADS_TOPIC, access_token: token.value })));
  let ready = false;
  for (let i = 0; i < timing.tries && !ready; i++) {
    const s = await step('Threads status', api(`${THREADS}/v1.0/${c.id}?${new URLSearchParams({ fields: 'status,error_message', access_token: token.value })}`));
    if (s.status === 'FINISHED') { ready = true; continue; }
    if (s.status === 'ERROR' || s.status === 'EXPIRED') throw new ApiError(`Threads could not process the post (${s.status}${s.error_message ? `: ${s.error_message}` : ''})`);
    await sleep(timing.poll);
  }
  if (!ready) throw new ApiError('Threads did not finish processing the post in time (not published)');
  return threadsPublish(user.value, c.id, token.value);
}

/** Read through the assets binding: the Worker cannot fetch its own public address (Cloudflare answers 522). */
async function picture(env: Env, post: Post): Promise<Blob> {
  const res = env.ASSETS ? await env.ASSETS.fetch(new Request(post.image)) : await fetch(post.image);
  if (!res.ok) throw new ApiError(`picture not found (${res.status}): ${post.image}`);
  return new Blob([await res.arrayBuffer()], { type: 'image/jpeg' });
}

async function x(env: Env, post: Post): Promise<string> {
  const bearer = `Bearer ${await xAccessToken(env, new Date())}`;
  const upload = 'https://api.x.com/2/media/upload';
  const body = new FormData();
  body.set('media', await picture(env, post), `${post.slug}.jpg`);
  body.set('media_category', 'tweet_image');
  body.set('media_type', 'image/jpeg');
  const media = await api(upload, { method: 'POST', headers: { authorization: bearer }, body });
  const mediaId = media.data?.id ?? media.media_id_string;
  if (!mediaId) throw new ApiError('X gave no media id');
  const tweets = 'https://api.x.com/2/tweets';
  const r = await api(tweets, {
    method: 'POST',
    headers: { authorization: bearer, 'content-type': 'application/json' },
    body: JSON.stringify({ text: post.x, media: { media_ids: [String(mediaId)] } }),
  });
  return String(r.data?.id);
}

/** LinkedIn's "little text" format treats these characters as markup. */
const linkedinText = (s: string) => s.replace(/[\\|{}@[\]()<>*_~]/g, (c) => `\\${c}`);

async function linkedin(env: Env, post: Post): Promise<string> {
  const token = env.LINKEDIN_ACCESS_TOKEN; const org = env.LINKEDIN_ORG_ID;
  if (!token || !org) throw new ApiError('LinkedIn is not set up');
  const headers = { authorization: `Bearer ${token}`, 'linkedin-version': env.LINKEDIN_VERSION ?? '202606', 'x-restli-protocol-version': '2.0.0' };
  const owner = `urn:li:organization:${org}`;
  const init = await api('https://api.linkedin.com/rest/images?action=initializeUpload', { method: 'POST', headers: { ...headers, 'content-type': 'application/json' }, body: JSON.stringify({ initializeUploadRequest: { owner } }) });
  const put = await fetch(init.value.uploadUrl, { method: 'PUT', headers: { authorization: `Bearer ${token}`, 'content-type': 'image/jpeg' }, body: await picture(env, post) });
  if (!put.ok) throw new ApiError(`LinkedIn picture upload failed (${put.status})`);
  const res = await fetch('https://api.linkedin.com/rest/posts', {
    method: 'POST', headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify({
      author: owner, commentary: linkedinText(post.long), visibility: 'PUBLIC',
      distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
      content: { media: { title: post.name, altText: post.alt, id: init.value.image } },
      lifecycleState: 'PUBLISHED', isReshareDisabledByAuthor: false,
    }),
  });
  if (!res.ok) throw new ApiError(`LinkedIn ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.headers.get('x-restli-id') ?? 'ok';
}

export const PUBLISH: Record<Channel, (env: Env, post: Post) => Promise<string>> = { facebook, instagram, threads, x, linkedin };

/** Whether the channel has what it needs to post. */
export async function configured(env: Env, channel: Channel): Promise<boolean> {
  const has = async (n: string) => !!(await getToken(env.DB!, n));
  switch (channel) {
    case 'facebook': return (await has('facebook_page')) && (await has('facebook_page_id'));
    case 'instagram': return (await has('facebook_page')) && (await has('instagram_id'));
    case 'threads': return (await has('threads')) && (await has('threads_id'));
    case 'x': return !!(env.X_CLIENT_ID && env.X_CLIENT_SECRET) && (await has('x_refresh'));
    case 'linkedin': return !!(env.LINKEDIN_ACCESS_TOKEN && env.LINKEDIN_ORG_ID);
  }
}

/** Facebook page post of a text with a link (Facebook shows the link's own preview card). */
export async function facebookLink(env: Env, message: string, link: string): Promise<string> {
  const token = await getToken(env.DB!, 'facebook_page'); const page = await getToken(env.DB!, 'facebook_page_id');
  if (!token || !page) throw new ApiError('not set up (run setup)');
  const r = await api(`${GRAPH}/${page.value}/feed`, form({ message, link, access_token: token.value }));
  return String(r.id);
}

/** Threads post of a text with a link, shown as a link card. */
export async function threadsLink(env: Env, text: string, link: string): Promise<string> {
  const token = await getToken(env.DB!, 'threads'); const user = await getToken(env.DB!, 'threads_id');
  if (!token || !user) throw new ApiError('not set up (run setup)');
  const c = await step('Threads create', api(`${THREADS}/v1.0/${user.value}/threads`, form({ media_type: 'TEXT', text, link_attachment: link, topic_tag: THREADS_TOPIC, access_token: token.value })));
  let ready = false;
  for (let i = 0; i < timing.tries && !ready; i++) {
    const s = await step('Threads status', api(`${THREADS}/v1.0/${c.id}?${new URLSearchParams({ fields: 'status,error_message', access_token: token.value })}`));
    if (s.status === 'FINISHED') { ready = true; continue; }
    if (s.status === 'ERROR' || s.status === 'EXPIRED') throw new ApiError(`Threads could not process the post (${s.status}${s.error_message ? `: ${s.error_message}` : ''})`);
    await sleep(timing.poll);
  }
  if (!ready) throw new ApiError('Threads did not finish processing the post in time (not published)');
  return threadsPublish(user.value, c.id, token.value);
}
