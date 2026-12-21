// Sends a notification to people's phones (iPhone through Apple, Android through Firebase).
// Callers: backend code holding the service key may notify any accounts;
// a signed-in person may only send a test to their own phones.
import { createClient } from "npm:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
const b64url = (input: Uint8Array | string) => btoa(typeof input === "string" ? input : String.fromCharCode(...input)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function pemBytes(pem: string): ArrayBuffer {
  const body = pem.replace(/\\n/g, "\n").replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
  const bytes = new Uint8Array(new ArrayBuffer(atob(body).length));
  bytes.set(Uint8Array.from(atob(body), (char) => char.charCodeAt(0)));
  return bytes.buffer;
}

async function signedJwt(header: Record<string, string>, claims: Record<string, unknown>, pem: string, algorithm: "RS256" | "ES256"): Promise<string> {
  const params = algorithm === "RS256" ? { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } : { name: "ECDSA", namedCurve: "P-256" };
  const key = await crypto.subtle.importKey("pkcs8", pemBytes(pem), params, false, ["sign"]);
  const unsigned = `${b64url(JSON.stringify({ ...header, alg: algorithm }))}.${b64url(JSON.stringify(claims))}`;
  const signature = await crypto.subtle.sign(algorithm === "RS256" ? "RSASSA-PKCS1-v1_5" : { name: "ECDSA", hash: "SHA-256" }, key, new TextEncoder().encode(unsigned));
  return `${unsigned}.${b64url(new Uint8Array(signature))}`;
}

type Outcome = "sent" | "gone" | "failed";
interface Message { title: string; body: string; data: Record<string, string> }
type Sender = (token: string, message: Message) => Promise<Outcome>;

/** Android: Firebase Cloud Messaging. Needs the FCM_SERVICE_ACCOUNT secret. */
async function firebaseSender(): Promise<Sender | null> {
  const raw = Deno.env.get("FCM_SERVICE_ACCOUNT");
  if (!raw) return null;
  const account = JSON.parse(raw);
  const now = Math.floor(Date.now() / 1000);
  const assertion = await signedJwt({ typ: "JWT" }, { iss: account.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3000 }, account.private_key, "RS256");
  const grant = await fetch("https://oauth2.googleapis.com/token", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }) });
  const access = (await grant.json().catch(() => null))?.access_token;
  if (!grant.ok || !access) throw new Error("Firebase refused the FCM_SERVICE_ACCOUNT key.");
  return async (token, message) => {
    const response = await fetch(`https://fcm.googleapis.com/v1/projects/${account.project_id}/messages:send`, {
      method: "POST", headers: { Authorization: `Bearer ${access}`, "Content-Type": "application/json" },
      body: JSON.stringify({ message: { token, notification: { title: message.title, body: message.body }, data: message.data } }),
    });
    if (response.ok) return "sent";
    const reason = JSON.stringify(await response.json().catch(() => ({})));
    return response.status === 404 || /UNREGISTERED/.test(reason) ? "gone" : "failed";
  };
}

/** iPhone: Apple Push Notification service. Needs APNS_KEY, APNS_KEY_ID, APNS_TEAM_ID and APNS_BUNDLE_ID. */
async function appleSender(): Promise<Sender | null> {
  const key = Deno.env.get("APNS_KEY"), keyId = Deno.env.get("APNS_KEY_ID"), team = Deno.env.get("APNS_TEAM_ID"), bundle = Deno.env.get("APNS_BUNDLE_ID");
  if (!key || !keyId || !team || !bundle) return null;
  const bearer = await signedJwt({ kid: keyId }, { iss: team, iat: Math.floor(Date.now() / 1000) }, key, "ES256");
  return async (token, message) => {
    const response = await fetch(`https://api.push.apple.com/3/device/${token}`, {
      method: "POST",
      headers: { authorization: `bearer ${bearer}`, "apns-topic": bundle, "apns-push-type": "alert", "content-type": "application/json" },
      body: JSON.stringify({ ...message.data, aps: { alert: { title: message.title, body: message.body }, sound: "default" } }),
    });
    if (response.ok) return "sent";
    const reason = (await response.json().catch(() => null))?.reason ?? "";
    return response.status === 410 || reason === "BadDeviceToken" || reason === "Unregistered" ? "gone" : "failed";
  };
}

Deno.serve(async (request) => {
  if (request.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (request.method !== "POST") return json({ error: "Use POST." }, 405);
  const url = Deno.env.get("SUPABASE_URL")!, serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const bearer = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!bearer) return json({ error: "Sign in first." }, 401);
  const admin = createClient(url, serviceKey, { auth: { persistSession: false } });

  let input: { userIds?: unknown; title?: unknown; body?: unknown; data?: unknown };
  try { input = await request.json(); } catch { return json({ error: "Send JSON." }, 400); }
  const title = typeof input.title === "string" ? input.title.trim().slice(0, 120) : "";
  const body = typeof input.body === "string" ? input.body.trim().slice(0, 500) : "";
  if (!title || !body) return json({ error: "A title and a body are required." }, 400);
  const data = Object.fromEntries(Object.entries(input.data && typeof input.data === "object" ? input.data as Record<string, unknown> : {})
    .slice(0, 20).map(([name, value]) => [name, String(value).slice(0, 500)]));

  // Who may be notified: anyone for backend callers, only yourself otherwise.
  let userIds: string[];
  if (bearer === serviceKey) {
    userIds = Array.isArray(input.userIds) ? [...new Set(input.userIds.filter((id): id is string => typeof id === "string" && UUID.test(id)))].slice(0, 500) : [];
    if (!userIds.length) return json({ error: "userIds must list at least one account." }, 400);
  } else {
    const { data: who, error } = await admin.auth.getUser(bearer);
    if (error || !who.user) return json({ error: "Sign in first." }, 401);
    userIds = [who.user.id];
  }

  const { data: found, error: readError } = await admin.from("push_devices").select("id, token, provider").in("user_id", userIds).order("id").limit(2000);
  if (readError) return json({ error: "The phone list could not be read." }, 500);
  const devices = (found ?? []) as Array<{ id: string; token: string; provider: string }>;

  const missing: string[] = [];
  let apple: Sender | null = null, firebase: Sender | null = null;
  try {
    if (devices.some((device) => device.provider === "apns") && !(apple = await appleSender())) missing.push("APNS_KEY", "APNS_KEY_ID", "APNS_TEAM_ID", "APNS_BUNDLE_ID");
    if (devices.some((device) => device.provider === "fcm") && !(firebase = await firebaseSender())) missing.push("FCM_SERVICE_ACCOUNT");
  } catch (error) {
    console.error("send-push setup", error);
    return json({ error: "A notification key is not valid. Check the saved Apple and Firebase keys." }, 500);
  }

  const message: Message = { title, body, data };
  const result = { phones: devices.length, sent: 0, failed: 0, removed: 0, notConfigured: 0, missingSecrets: missing };
  const gone: string[] = [];
  for (let start = 0; start < devices.length; start += 20) {
    await Promise.all(devices.slice(start, start + 20).map(async (device) => {
      const sender = device.provider === "apns" ? apple : firebase;
      if (!sender) { result.notConfigured += 1; return; }
      const outcome = await sender(device.token, message).catch(() => "failed" as const);
      if (outcome === "sent") result.sent += 1;
      else if (outcome === "gone") gone.push(device.id);
      else result.failed += 1;
    }));
  }
  // Phones that uninstalled the app are forgotten.
  if (gone.length) { await admin.from("push_devices").delete().in("id", gone); result.removed = gone.length; }
  return json(result);
});
