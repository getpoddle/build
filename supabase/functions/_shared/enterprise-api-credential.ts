// Generate credentials in trusted server memory only. Never log the result.
export async function generateEnterpriseApiCredential() {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  const raw = "pdl_live_" + Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("");
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(raw));
  const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
  return { raw, digest };
}
