// Server-only primitives. Never log the returned secret or persist it.
const PREFIX = 'pdl_live_';
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
export async function hashEnterpriseApiKey(secret: string): Promise<string> {
 if (!/^pdl_live_[0-9a-f]{64}$/.test(secret)) throw new Error('Invalid API credential format');
 return hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(secret))));
}
export async function generateEnterpriseApiKey(): Promise<{secret:string;digest:string;displayPrefix:string}> {
 const secret = PREFIX + hex(crypto.getRandomValues(new Uint8Array(32)));
 return {secret,digest:await hashEnterpriseApiKey(secret),displayPrefix:secret.slice(0,17)};
}
export function parseEnterpriseBearer(header:string|null):string|null {
 const match = header?.match(/^Bearer (pdl_live_[0-9a-f]{64})$/i);
 if (!match || !/^pdl_live_[0-9a-f]{64}$/.test(match[1])) return null;
 return match[1];
}
