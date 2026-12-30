// In-app playground client. Mirrors public/developers/explorer.js: real requests,
// pasted keys used for a single request and never stored, real responses only.
import type { ApiOperation } from '../../lib/enterpriseApiEndpoints';

export const API_BASE='https://api.poddleme.com';
export const OPENAPI_URL=API_BASE+'/developers/openapi.json';
export const PORTAL_URL=API_BASE+'/developers/';

export type ApiResult={ok:boolean;status:number;body:unknown;raw:string;durationMs:number;retryAfter?:string};

const safeJson=(raw:string):unknown=>{try{return JSON.parse(raw);}catch{return null;}};

export const statusHint=(status:number):string=>({
 200:'Success',201:'Created',202:'Processing — poll again',
 400:'Check request fields',401:'Check API key',404:'Record or access unavailable',405:'Method not allowed',
 409:'Duplicate request',413:'Payload too large',415:'Use application/json',429:'Rate or quota limit',502:'Upstream unavailable',503:'Service unavailable',
}[status]||'Request unsuccessful');

export const buildUrl=(op:ApiOperation,query:Record<string,string>):string=>{
 const url=new URL(API_BASE+op.path);
 for(const [k,v] of Object.entries(query)){
  if(!v.trim())continue;
  url.searchParams.set(k,v.trim());
 }
 return url.toString();
};

export const sendRequest=async(op:ApiOperation,args:{key:string;body:string;query:Record<string,string>}):Promise<ApiResult>=>{
 const started=performance.now();
 const headers:Record<string,string>={Authorization:'Bearer '+args.key.trim(),Accept:'application/json'};
 let body: string|undefined;
 if(op.method==='POST'){
  headers['Content-Type']='application/json';
  headers['Idempotency-Key']=crypto.randomUUID();
  body=args.body;
 }
 const response=await fetch(buildUrl(op,args.query),{method:op.method,headers,body,redirect:'error',cache:'no-store'});
 const raw=await response.text();
 const parsed:unknown=raw?safeJson(raw):null;
 return {ok:response.ok,status:response.status,body:parsed,raw,durationMs:Math.round(performance.now()-started),retryAfter:response.headers.get('retry-after')||undefined};
};

export const defaultQueryFor=(op:ApiOperation):Record<string,string>=>{
 const q:Record<string,string>={};
 for(const p of op.params||[])if(p.in==='query')q[p.name]='';
 if(op.path==='/v1/session')q.product='war_room';
 return q;
};

export const defaultBodyFor=(op:ApiOperation):string=>op.bodySample?JSON.stringify(op.bodySample,null,2):'';

// Code samples. The placeholder is a shell-style variable; the real key is
// never interpolated into any sample.
const PLACEHOLDER='$PODDLE_API_KEY';
const shellQuote=(v:string):string=>"'" + v.split("'").join("'\\''") + "'";
const curlSample=(url:string,op:ApiOperation,body:string):string=>{
 let s="curl -X "+op.method+" '"+url+"' \\\n  -H \"Authorization: Bearer "+PLACEHOLDER+"\"";
 if(op.method==='POST')s+=" \\\n  -H 'Content-Type: application/json' \\\n  -H 'Idempotency-Key: YOUR_REQUEST_UUID' \\\n  -d "+shellQuote(body||'{}');
 return s;
};

const pyString=(v:string):string=>JSON.stringify(v);

export const samplesFor=(op:ApiOperation,url:string,body:string):{language:string;label:string;code:string}[]=>{
 if(op.method==='GET'){
  return [
   {language:'curl',label:'cURL',code:curlSample(url,op,'')},
   {language:'python',label:'Python',code:"import os, requests\n\nresponse = requests.get(\n    "+pyString(url)+",\n    headers={\"Authorization\": \"Bearer \" + os.environ[\"PODDLE_API_KEY\"]},\n)\nresponse.raise_for_status()\nprint(response.json())"},
   {language:'typescript',label:'TypeScript',code:"const response = await fetch("+JSON.stringify(url)+", {\n  headers: { Authorization: `Bearer ${process.env.PODDLE_API_KEY}` },\n});\nif (!response.ok) throw new Error('HTTP ' + response.status);\nconsole.log(await response.json());"},
   {language:'javascript',label:'JavaScript',code:"const response = await fetch("+JSON.stringify(url)+", {\n  headers: { Authorization: 'Bearer ' + process.env.PODDLE_API_KEY },\n});\nif (!response.ok) throw new Error('HTTP ' + response.status);\nconsole.log(await response.json());"},
  ];
 }
 return [
  {language:'curl',label:'cURL',code:curlSample(url,op,body)},
  {language:'python',label:'Python',code:"import json, os, uuid, requests\n\nresponse = requests.post(\n    "+pyString(url)+",\n    headers={\n        \"Authorization\": \"Bearer \" + os.environ[\"PODDLE_API_KEY\"],\n        \"Idempotency-Key\": str(uuid.uuid4()),\n    },\n    json="+JSON.stringify(safeJson(body)||{},null,4).split('\n').join('\n    ')+",\n)\nresponse.raise_for_status()\nprint(response.json())"},
  {language:'typescript',label:'TypeScript',code:"const response = await fetch("+JSON.stringify(url)+", {\n  method: 'POST',\n  headers: {\n    Authorization: `Bearer ${process.env.PODDLE_API_KEY}`,\n    'Content-Type': 'application/json',\n    'Idempotency-Key': crypto.randomUUID(),\n  },\n  body: JSON.stringify(requestBody),\n});\nif (!response.ok) throw new Error('HTTP ' + response.status);\nconsole.log(await response.json());"},
  {language:'javascript',label:'JavaScript',code:"const response = await fetch("+JSON.stringify(url)+", {\n  method: 'POST',\n  headers: {\n    Authorization: 'Bearer ' + process.env.PODDLE_API_KEY,\n    'Content-Type': 'application/json',\n    'Idempotency-Key': crypto.randomUUID(),\n  },\n  body: JSON.stringify(requestBody),\n});\nif (!response.ok) throw new Error('HTTP ' + response.status);\nconsole.log(await response.json());"},
 ];
};
