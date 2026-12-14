import { parsePackageBCapability, permitsPackageBCapability } from "./enterprise-api-package-b.ts";
function assert(value: boolean) { if (!value) throw new Error("Assertion failed"); }
Deno.test("trail and replay are independent capabilities", () => {
  const grants = [{account_id:"a",product_code:"decision_trail",enabled:true,runtime_ready:true}];
  assert(permitsPackageBCapability("a","decision_trail",grants));
  assert(!permitsPackageBCapability("a","decision_replay",grants));
  assert(!permitsPackageBCapability("b","decision_trail",grants));
});
Deno.test("disabled or unready grants fail closed", () => {
  for (const [enabled,runtime_ready] of [[false,true],[true,false],[false,false]]) {
    assert(!permitsPackageBCapability("a","decision_trail",[{account_id:"a",product_code:"decision_trail",enabled,runtime_ready}]));
  }
  assert(!permitsPackageBCapability("a","decision_trail",[]));
});
Deno.test("route parser rejects unknown and malformed input", () => {
  assert(parsePackageBCapability("decision_trail")==="decision_trail");
  for (const value of [null,{},[],42,"Decision Trail","decision_trail/../decision_replay","__proto__"]) {
    assert(parsePackageBCapability(value)===null);
  }
});
