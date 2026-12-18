import { runtimeOverrideAllows } from "./enterprise-api-release.ts";
Deno.test("unset overrides defer to DB, explicit shutdown and invalid settings fail closed",()=>{
 if(!runtimeOverrideAllows(undefined)||!runtimeOverrideAllows("true")||runtimeOverrideAllows("false")||runtimeOverrideAllows("")||runtimeOverrideAllows("TRUE"))throw Error("Invalid runtime override behavior");
});
