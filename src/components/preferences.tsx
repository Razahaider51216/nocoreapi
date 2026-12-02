'use client';
import { useEffect,useState } from 'react';
import { Sun,Moon,Globe } from 'lucide-react';
export function Preferences({onLanguage}:{onLanguage?:(lang:'th'|'en')=>void}){
 const [light,setLight]=useState(false);const [lang,setLang]=useState<'th'|'en'>('th');
 useEffect(()=>{const l=localStorage.getItem('ncore-theme')==='light';setLight(l);document.documentElement.dataset.theme=l?'light':'dark';const x=localStorage.getItem('ncore-language')==='en'?'en':'th';setLang(x);onLanguage?.(x);},[onLanguage]);
 function theme(){const v=!light;setLight(v);document.documentElement.dataset.theme=v?'light':'dark';localStorage.setItem('ncore-theme',v?'light':'dark');}
 function language(){const v=lang==='th'?'en':'th';setLang(v);localStorage.setItem('ncore-language',v);onLanguage?.(v);}
 return <div className="preferences"><button className="icon-button" onClick={theme} aria-label="Toggle light / dark theme">{light?<Moon size={18}/>:<Sun size={18}/>}</button><button className="quiet" onClick={language}><Globe size={16}/>{lang.toUpperCase()}</button></div>;
}
