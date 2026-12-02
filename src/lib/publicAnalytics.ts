import posthog from 'posthog-js';
import { classifyAIReferral } from './aiReferral';
import { getCookieConsent, setCookieConsent } from './cookieConsent';
let started=false;
export function initPublicAnalytics(){
 const key=import.meta.env.VITE_POSTHOG_KEY as string|undefined;
 if(!key||started)return;
 started=true;
 const capture=()=>{
  posthog.init(key,{api_host:import.meta.env.VITE_POSTHOG_HOST||'https://us.i.posthog.com',capture_pageview:false,capture_pageleave:false,autocapture:false,disable_session_recording:true,person_profiles:'never',persistence:'memory'});
  const engine=classifyAIReferral(document.referrer);
  if(engine)posthog.capture('ai_referral_landing',{ai_engine:engine,landing_path:location.pathname});
 };
 const choice=getCookieConsent();
 if(choice==='accepted'){capture();return;}
 if(choice==='declined')return;
 const panel=document.createElement('aside');
 panel.setAttribute('aria-label','Analytics privacy preferences');
 panel.style.cssText='position:fixed;bottom:16px;left:16px;right:16px;z-index:1000;max-width:640px;margin:auto;background:white;color:#172033;border:1px solid #cbd5e1;padding:16px;border-radius:8px;box-shadow:0 4px 20px #0002';
 const p=document.createElement('p');p.textContent='Allow optional analytics to help us understand website traffic?';panel.append(p);
 const link=document.createElement('a');link.href='/privacy';link.textContent='Privacy policy';panel.append(link);
 for(const [label,value] of [['Decline','declined'],['Accept','accepted']] as const){const button=document.createElement('button');button.textContent=label;button.style.cssText='margin:8px;padding:8px 12px;cursor:pointer';button.onclick=()=>{setCookieConsent(value);panel.remove();if(value==='accepted')capture();};panel.append(button);}
 document.body.append(panel);
}
if(document.querySelector('script[data-public-analytics]'))initPublicAnalytics();
