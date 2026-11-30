import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

// Enterprise licensing: public Stripe price data is no longer exposed.
// Pricing is quoted per organization by the enterprise sales team.
Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  return new Response(JSON.stringify({ error: "Payment service unavailable." }), {
    status: 403,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
