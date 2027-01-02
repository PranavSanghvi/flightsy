// Cancels someone's Sign in with Apple when they delete their account in the iPhone app. Apple requires this.
// The app sends a one-time code it just got from Apple. Nothing is stored.
// Needs three secrets: APPLE_TEAM_ID, APPLE_KEY_ID and APPLE_KEY (the text of the .p8 file). Never commit them.
const APPLE = 'https://appleid.apple.com', APP = 'com.pranavsanghvi.flightsy';
const env = (name: string) => { const v = Deno.env.get(name); if (!v) throw Error(`${name} is not set`); return v; };
const url64 = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=/g, '');
const part = (o: unknown) => url64(new TextEncoder().encode(JSON.stringify(o)));

// Apple wants a short-lived token signed with our key in place of a password.
async function secret() {
  const der = Uint8Array.from(atob(env('APPLE_KEY').replace(/-----[^-]+-----|\\n|\s/g, '')), c => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const text = `${part({ alg: 'ES256', kid: env('APPLE_KEY_ID').trim() })}.${part({ iss: env('APPLE_TEAM_ID').trim(), iat: now, exp: now + 300, aud: APPLE, sub: APP })}`;
  return `${text}.${url64(new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(text))))}`;
}
async function apple(path: string, fields: Record<string, string>) {
  const r = await fetch(`${APPLE}/auth/${path}`, { method: 'POST', body: new URLSearchParams({ client_id: APP, ...fields }) });
  const text = await r.text();
  if (!r.ok) throw Error(`Apple ${path}: ${r.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : {};
}
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

export async function handle(req: Request) {
  if (req.method !== 'POST') return reply(405, { message: 'Use POST' });
  // Only people who are signed in may use this.
  const me = await fetch(`${env('SUPABASE_URL')}/auth/v1/user`, { headers: { apikey: req.headers.get('apikey') ?? '', Authorization: req.headers.get('Authorization') ?? '' } });
  await me.body?.cancel();
  if (!me.ok) return reply(401, { message: 'Sign in again' });
  const code = (await req.json().catch(() => null))?.code;
  if (typeof code !== 'string' || !code || code.length > 2000) return reply(400, { message: 'No code from Apple' });
  try {
    const client_secret = await secret();
    const { refresh_token } = await apple('token', { client_secret, code, grant_type: 'authorization_code' });
    if (!refresh_token) throw Error('Apple token: no refresh token');
    await apple('revoke', { client_secret, token: refresh_token, token_type_hint: 'refresh_token' });
    return reply(200, { done: true });
  } catch (e) {
    console.error(e instanceof Error ? e.message : e);
    return reply(502, { message: 'Apple did not answer properly' });
  }
}
Deno.serve(handle);
