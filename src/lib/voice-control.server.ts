export async function hangupProviderCall(callId: string) {
  const base = process.env["VOICE_GATEWAY_BASE_URL"];
  const key = process.env["VOICE_GATEWAY_API_KEY"];
  if (!base || !key) throw new Error("Phone service is not connected.");
  const url = new URL(base);
  if (url.protocol !== "https:" || url.username || url.password) throw new Error("Phone service configuration is invalid.");
  const response = await fetch(new URL("/api/voice/hangup", url), { method: "POST", headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, body: JSON.stringify({ callId }), redirect: "error", signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw new Error("Hangup was not accepted. Check the phone provider before retrying.");
}