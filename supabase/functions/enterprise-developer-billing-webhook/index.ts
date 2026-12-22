import Stripe from "npm:stripe@17.7.0";
import {createClient} from "npm:@supabase/supabase-js@2.57.4";
import {createWebhookHandler} from "./handler.mjs";
const secret=Deno.env.get("STRIPE_ENTERPRISE_API_WEBHOOK_SECRET")||"";
const enabled=Deno.env.get("ENTERPRISE_DEVELOPER_BILLING_WEBHOOK_ENABLED")==="true" && !!secret && !!Deno.env.get("STRIPE_SECRET_KEY");
const stripe=new Stripe(Deno.env.get("STRIPE_SECRET_KEY")||"sk_disabled",{apiVersion:"2024-12-18.acacia" as Stripe.LatestApiVersion,httpClient:Stripe.createFetchHttpClient()});
const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
Deno.serve(createWebhookHandler({enabled,live:Deno.env.get("STRIPE_ENTERPRISE_API_LIVE_MODE")==="true",
 verify:(body:string,signature:string)=>stripe.webhooks.constructEventAsync(body,signature,secret,undefined,Stripe.createSubtleCryptoProvider()),
 retrieve:(id:string)=>stripe.subscriptions.retrieve(id,{expand:["latest_invoice"]}),
 rpc:async(name:string,args:Record<string,unknown>)=>{const {data,error}=await client.rpc(name,args);if(error)throw Error("Billing RPC failed");return data;}
}));
