import {createClient} from "npm:@supabase/supabase-js@2.57.4";
import {createConsoleHandler} from "./handler.mjs";
const enabled=Deno.env.get("ENTERPRISE_DEVELOPER_CONSOLE_ENABLED")==="true" && !!Deno.env.get("RESEND_API_KEY");
const client=createClient(Deno.env.get("SUPABASE_URL")!,Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,{auth:{persistSession:false,autoRefreshToken:false}});
Deno.serve(createConsoleHandler({enabled,keyIssuance:Deno.env.get("ENTERPRISE_DEVELOPER_SELF_SERVICE_KEYS_ENABLED")==="true",
 rpc:async(name:string,args:Record<string,unknown>)=>{const {data,error}=await client.rpc(name,args);if(error)throw Error("Console RPC failed");return data;},
 send:async(email:string,link:string)=>{
  const response=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+Deno.env.get("RESEND_API_KEY"),"Content-Type":"application/json"},body:JSON.stringify({from:"Poddle <notifications@poddleme.com>",to:[email],subject:"Your Poddle Developer Console sign-in link",text:"Open and confirm this link to access your developer account. It expires in 15 minutes. If you did not request this, ignore this email.\n\n"+link})});
  if(!response.ok)throw Error("Email submission failed");
 }
}));
