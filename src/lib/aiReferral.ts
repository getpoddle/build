const hosts: Record<string,string> = {'chatgpt.com':'ChatGPT','chat.openai.com':'ChatGPT','perplexity.ai':'Perplexity','www.perplexity.ai':'Perplexity','copilot.microsoft.com':'Copilot','gemini.google.com':'Gemini','claude.ai':'Claude'};
export function classifyAIReferral(referrer:string):string|null {
 try {const u=new URL(referrer);return u.protocol==='https:'&&Object.prototype.hasOwnProperty.call(hosts,u.hostname)?hosts[u.hostname]:null;}catch{return null;}
}
