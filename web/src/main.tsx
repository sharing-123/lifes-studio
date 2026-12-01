import React, { Suspense, lazy, useEffect, useState } from 'react';
import {createRoot} from 'react-dom/client';
import {Activity, Menu, X} from 'lucide-react';
import './fonts.css';

import {Language, type Lang, useText} from './i18n';
import {Landing} from './Landing';
import './styles.css';
import './evidence.css';






const Studio=lazy(()=>import('./studio/Studio'));
function Shell(){
 const t=useText();const [route,setRoute]=useState(location.hash.startsWith('#/studio')?'studio':'home');
 const [menu,setMenu]=useState(false);const {lang,setLang}=React.useContext(Language);
 useEffect(()=>{const f=()=>{const next=location.hash.startsWith('#/studio')?'studio':'home';setRoute(next);setMenu(false);if(next==='studio'||location.hash==='#/')window.scrollTo(0,0);else requestAnimationFrame(()=>document.querySelector(location.hash.replace('#/','#'))?.scrollIntoView());};window.addEventListener('hashchange',f);return()=>window.removeEventListener('hashchange',f);},[]);
 return <><a className="skip" href="#main" onClick={e=>{e.preventDefault();document.getElementById("main")?.focus();document.getElementById("main")?.scrollIntoView();}}>{t('Lewati ke konten','Skip to content')}</a><header className={`header ${route==='studio'?'header-studio':''}`}>
  <a className="brand" href="#/" aria-label="LIFES Studio"><span className="brand-mark"><Activity size={25}/></span><span>LIFES<span className="brand-studio"> studio</span></span></a>
  <nav className={menu?'navigation open':'navigation'} aria-label={t('Navigasi utama','Main navigation')}>
   <a href="#/" aria-current={route==='home'?'page':undefined}>{t('Atlas jantung','Heart atlas')}</a><a href="#/evidence">{t('Model terbuka','Open model')}</a><a href="#/studio?mulai=validasi">{t('Validasi model','Model validation')}</a><a href="#/studio" aria-current={route==='studio'?'page':undefined}>{t('Ruang pemeriksaan','Workbench')}</a>
  </nav><div className="header-actions"><div className="language" aria-label={t('Bahasa','Language')}><button onClick={()=>setLang('id')} aria-pressed={lang==='id'}>ID</button><span>/</span><button onClick={()=>setLang('en')} aria-pressed={lang==='en'}>EN</button></div><a className="nav-cta" href={route==='home'?'#/studio':'#/'}>{route==='home'?t('Buka studio','Open studio'):t('Tentang LIFES','About LIFES')}</a><button className="menu-button icon-button" aria-expanded={menu} aria-label={t('Menu navigasi','Navigation menu')} onClick={()=>setMenu(!menu)}>{menu?<X/>:<Menu/>}</button></div>
 </header><main id="main" tabIndex={-1}>{route==='home'?<Landing/>:<Suspense fallback={<div className="loading-page">{t('Membuka ruang pemeriksaan…','Opening workbench…')}</div>}><Studio/></Suspense>}</main></>;
}
function App(){const [lang,set]=useState<Lang>(()=>{const saved=localStorage.getItem('lifes-lang');return saved==='en'||saved==='id'?saved:'id';});const setLang=(l:Lang)=>{set(l);localStorage.setItem('lifes-lang',l);};useEffect(()=>{document.documentElement.lang=lang;},[lang]);return <Language.Provider value={{lang,setLang}}><Shell/></Language.Provider>;}
createRoot(document.getElementById('root')!).render(<App/>);
