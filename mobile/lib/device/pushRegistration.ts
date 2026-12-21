import { backend } from "@/lib/backend";
import { pushToken } from "@/lib/device/notifications";

export type PushRegistration =
  | { ok: true }
  | { ok: false; reason: "no-backend" | "signed-out" | "denied" | "simulator" | "not-configured" | "not-saved" };

let registered: string | null = null;

/**
 * Lets the shared backend send notifications to this phone for the signed-in
 * account. Call it after sign-in, from a screen that explains why.
 */
export async function registerForPush(): Promise<PushRegistration> {
  if (!backend) return { ok: false, reason: "no-backend" };
  const { data } = await backend.auth.getSession();
  if (!data.session) return { ok: false, reason: "signed-out" };
  const issued = await pushToken();
  if (!issued.ok) return { ok: false, reason: issued.reason };
  const { error } = await backend.rpc("register_push_device", { p_token: issued.token, p_provider: issued.provider });
  if (error) return { ok: false, reason: "not-saved" };
  registered = issued.token;
  return { ok: true };
}

/** Stops backend notifications to this phone. Call it before signing out. */
export async function unregisterPush(): Promise<void> {
  if (!backend || !registered) return;
  await backend.from("push_devices").delete().eq("token", registered);
  registered = null;
}
