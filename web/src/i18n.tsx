import { createContext, useContext } from 'react';
export type Lang='id'|'en';
export const Language=createContext<{lang:Lang;setLang:(l:Lang)=>void}>({lang:'id',setLang:()=>{}});
export function useText(){const {lang}=useContext(Language);return (id:string,en:string)=>lang==='id'?id:en;}
