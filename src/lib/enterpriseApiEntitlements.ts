import { API_MODULES, type ApiModule } from './enterpriseApiPolicy';

/** Accept only server-resolved enterprise entitlements. API capability names
 * are deliberately separate from ordinary application capability names. */
export function resolveApiModules(entitlement: unknown): ApiModule[] {
 if (!entitlement || typeof entitlement !== 'object') return [];
 const e = entitlement as Record<string, unknown>;
 if (e.status !== 'active' || e.source !== 'enterprise_licence' || e.in_grace !== false) return [];
 if (!Array.isArray(e.capabilities)) return [];
 const capabilities = new Set(e.capabilities.filter((x): x is string => typeof x === 'string'));
 return API_MODULES.filter(module => capabilities.has('api:' + module));
}
