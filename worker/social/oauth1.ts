// OAuth 1.0a request signing (HMAC-SHA1), which X's API accepts for posting as our own account. The access token does not expire.

const enc = (s: string) => encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

const b64 = (bytes: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(bytes)));

export interface OAuth1Keys { consumerKey: string; consumerSecret: string; token: string; tokenSecret: string }

/** The signature for a request. `params` are the query and form fields that take part (JSON and file bodies do not). */
export async function signature(method: string, url: string, params: Record<string, string>, consumerSecret: string, tokenSecret: string): Promise<string> {
  const pairs = Object.entries(params).map(([k, v]) => [enc(k), enc(v)] as const).sort((a, b) => (a[0] === b[0] ? (a[1] < b[1] ? -1 : 1) : a[0] < b[0] ? -1 : 1));
  const base = [method.toUpperCase(), enc(url), enc(pairs.map(([k, v]) => `${k}=${v}`).join('&'))].join('&');
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(`${enc(consumerSecret)}&${enc(tokenSecret)}`), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(base)));
}

/** The Authorization header for a request to `url` (without query string) with optional extra signed fields. */
export async function authHeader(method: string, url: string, keys: OAuth1Keys, extra: Record<string, string> = {}, nonce?: string, timestamp?: string): Promise<string> {
  const oauth: Record<string, string> = {
    oauth_consumer_key: keys.consumerKey,
    oauth_nonce: nonce ?? crypto.randomUUID().replace(/-/g, ''),
    oauth_signature_method: 'HMAC-SHA1',
    oauth_timestamp: timestamp ?? String(Math.floor(Date.now() / 1000)),
    oauth_token: keys.token,
    oauth_version: '1.0',
  };
  oauth.oauth_signature = await signature(method, url, { ...oauth, ...extra }, keys.consumerSecret, keys.tokenSecret);
  return `OAuth ${Object.entries(oauth).map(([k, v]) => `${enc(k)}="${enc(v)}"`).join(', ')}`;
}
