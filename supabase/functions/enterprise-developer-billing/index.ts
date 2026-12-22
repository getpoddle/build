import Stripe from "npm:stripe@17.7.0";
import {createClient} from "npm:@supabase/supabase-js@2.57.4";
import {createBillingHandler} from "./handler.mjs";
const enabled=Deno.env.get("ENTERPRISE_DEVELOPER_BILLING_ENABLED")==="true" && !!Deno.env.get("STRIPE_SECRET_KEY");
const stripe=new Stripe(Deno.env.get("STRIPE_SECRET_KEY")||"sk_disabled",{apiVersion:"2024-12-18.acacia" as Stripe.LatestApiVersion,httpClient:Stripe.createFetchHttpClient()});
const live=Deno.env.get("STRIPE_ENTERPRISE_API_LIVE_MODE")==="true";
const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
const returnUrl="https://api.poddleme.com/developers/console.html";
Deno.serve(createBillingHandler({enabled,
 rpc:async(name:string,args:Record<string,unknown>)=>{const {data,error}=await client.rpc(name,args);if(error)throw Error("Billing RPC failed");return data;},
 checkout:async(a:{price:string;currency:string;amount_minor:number;interval:string;attempt_id:string;email:string;expires_at:string})=>{
  const price=await stripe.prices.retrieve(a.price);
  if(!price.active||price.livemode!==live||price.currency!==a.currency.toLowerCase()||price.unit_amount!==a.amount_minor||price.billing_scheme!=="per_unit"||price.recurring?.interval!==a.interval||price.recurring?.interval_count!==1||price.recurring?.usage_type!=="licensed")throw Error("Configured price is unavailable");
  const expires=Math.floor(Date.parse(a.expires_at)/1000);
  if(expires<Math.floor(Date.now()/1000)+1800)throw Error("Checkout attempt expired");
  const metadata={poddle_api_attempt:a.attempt_id};
  const session=await stripe.checkout.sessions.create({mode:"subscription",customer_email:a.email,client_reference_id:a.attempt_id,metadata,subscription_data:{metadata},line_items:[{price:a.price,quantity:1}],success_url:returnUrl+"?checkout=returned",cancel_url:returnUrl+"?checkout=cancelled",expires_at:expires,payment_method_types:["card"]},{idempotencyKey:"poddle-api-checkout-"+a.attempt_id});
  if(!session.url||new URL(session.url).hostname!=="checkout.stripe.com")throw Error("Checkout unavailable");
  return session.url;
 },
 portal:async(customer:string)=>{
  const configuration=Deno.env.get("STRIPE_ENTERPRISE_API_PORTAL_CONFIGURATION");
  if(!configuration)throw Error("Billing portal not configured");
  const session=await stripe.billingPortal.sessions.create({customer,configuration,return_url:returnUrl});
  if(new URL(session.url).hostname!=="billing.stripe.com")throw Error("Billing portal unavailable");
  return session.url;
 }
}));
