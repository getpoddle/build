export type DeveloperAccount={account_id:string;company:string;products:{code:string;name:string;monthly_limit:number;requests_per_minute:number;consumed:number;available:boolean}[]};
export type DeveloperKey={account_id:string;id:string;expires_at:string;revoked_at:string|null;available:boolean;products:string[]};
