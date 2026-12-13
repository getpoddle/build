// Pure policy primitives. Server must load these facts from trusted storage,
// never from request bodies or user-editable metadata.
export const API_MODULES = ['decision_ledger','decision_governance','decision_authority','decision_assurance','outcome_intelligence','financial_impact','institutional_learning','decision_integrity','enterprise_reporting','war_room','war_room_synthesis'] as const;
export type ApiModule = typeof API_MODULES[number];
export type ApiPermission = 'read' | 'write';
export interface ApiGrant { module: ApiModule; permissions: ApiPermission[] }
export interface ApiCredentialPolicy { organizationId:string; revoked:boolean; expiresAt:string; grants:ApiGrant[] }
export interface ApiContractPolicy { organizationId:string; active:boolean; startsAt:string; endsAt:string; modules:ApiModule[] }
export function authorizeApiOperation(credential:ApiCredentialPolicy,contract:ApiContractPolicy,operation:{organizationId:string;module:ApiModule;permission:ApiPermission},now:number):boolean {
 const expiry=Date.parse(credential.expiresAt), start=Date.parse(contract.startsAt), end=Date.parse(contract.endsAt);
 if(!Number.isFinite(now)||![expiry,start,end].every(Number.isFinite)||start>=end)return false;
 if(!operation.organizationId||credential.organizationId!==operation.organizationId||contract.organizationId!==operation.organizationId)return false;
 if(credential.revoked!==false||contract.active!==true||now>=expiry||now<start||now>=end)return false;
 if(!API_MODULES.includes(operation.module)||!['read','write'].includes(operation.permission))return false;
 return contract.modules.includes(operation.module)&&credential.grants.some(g=>g.module===operation.module&&g.permissions.includes(operation.permission));
}
