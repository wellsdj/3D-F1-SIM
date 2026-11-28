/* AUDIO FX -- the sounds that are not the engine.

   - Music: the menu soundtrack. It reads assets/audio/nightrun/manifest.json
     if there is one and otherwise tries assets/audio/nightrun/music/1..5 in
     mp3, m4a, ogg and wav. Whatever exists plays, in order, crossfaded.
   - Effects: menu clicks, lap and best-lap stings, gear and crash layers --
     only from recordings named in the NightRun manifest. Nothing is
     synthesised.

   One context, shared with the engine so nothing fights over the output. */
(function(root,factory){const api=factory(root);if(typeof module==='object')module.exports=api;else root.AudioFX=api;})(typeof globalThis!=='undefined'?globalThis:this,function(root){
'use strict';
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
let ctx=null, out=null, sfx=null, ui=null, noise=null, ready=false;
const vol={master:0.9,sfx:0.9,music:0.55};
const NR_BASE='assets/audio/nightrun/';
const custom={};           // name -> AudioBuffer, from the NightRun manifest

function attach(c){
  if(ready||!c) return;
  ctx=c;
  out=ctx.createGain(); out.gain.value=vol.master; out.connect(ctx.destination);
  sfx=ctx.createGain(); sfx.gain.value=vol.sfx; sfx.connect(out);
  ui=ctx.createGain(); ui.gain.value=0.6; ui.connect(sfx);
  ready=true;
  loadNightRun();
}
function smooth(param,v,tc){ const now=ctx.currentTime; param.cancelScheduledValues(now); param.setTargetAtTime(v,now,tc||0.05); }
/* Only real recordings: a menu or lap sound plays when the NightRun set
   provides one, and nothing plays otherwise. */
function uiSound(kind){ if(ready&&ctx.state==='running'&&custom[kind]) play(custom[kind],0.8,ui); }
function beep(kind){ if(ready&&ctx.state==='running'&&custom[kind]) play(custom[kind],0.9,ui); }
function play(buf,level,bus){
  if(!ready||!buf) return;
  const s=ctx.createBufferSource(), g=ctx.createGain(); s.buffer=buf; g.gain.value=level==null?1:level;
  s.connect(g); g.connect(bus||sfx); s.start();
  return s;
}
function effect(name,level){ if(custom[name]) { play(custom[name],level); return true; } return false; }

/* ------------------------------------------------------------- volumes */
function setVolumes(v){
  Object.assign(vol,v||{});
  if(ready){ smooth(out.gain,vol.master,0.05); smooth(sfx.gain,vol.sfx,0.05); }
  music.setVolume();
}

/* ------------------------------------------------------------- music */
const EXT=['mp3','m4a','ogg','wav'];
const music={
  el:null, list:null, i:0, want:false, fading:0, vol:1, probing:null,
  async discover(){
    if(this.list) return this.list;
    if(this.probing) return this.probing;
    this.probing=(async()=>{
      let list=[];
      try{
        const r=await fetch(NR_BASE+'manifest.json',{cache:'no-cache'});
        if(r.ok){ const m=await r.json(); if(m&&Array.isArray(m.music)) list=m.music.map(f=>/^(https?:|\/)/.test(f)?f:NR_BASE+f); }
      }catch(e){}
      if(!list.length){
        for(let n=1;n<=5;n++){
          for(const e of EXT){
            const url=NR_BASE+'music/'+n+'.'+e;
            try{ const r=await fetch(url,{method:'HEAD'}); if(r.ok){ list.push(url); break; } }catch(err){}
          }
        }
      }
      this.list=list; return list;
    })();
    return this.probing;
  },
  target(){ return vol.music*vol.master; },
  setVolume(){ if(this.el && !this.fading) this.el.volume=clamp(this.target(),0,1); },
  async start(){
    this.want=true;
    const list=await this.discover();
    if(!list.length||!this.want) return false;
    if(this.el && !this.el.paused){ this.fade(this.target(),0.8); return true; }
    if(!this.el){
      this.el=new Audio(); this.el.preload='auto';
      this.el.addEventListener('ended',()=>{ this.i=(this.i+1)%this.list.length; this.load(); this.el.play().catch(()=>{}); });
      this.el.addEventListener('error',()=>{ this.list.splice(this.i,1); if(this.list.length){ this.i%=this.list.length; this.load(); this.el.play().catch(()=>{}); } });
      this.load();
    }
    this.el.volume=0;
    try{ await this.el.play(); }catch(e){ return false; }
    this.fade(this.target(),1.6);
    return true;
  },
  load(){ if(this.el&&this.list.length) this.el.src=this.list[this.i%this.list.length]; },
  stop(sec){ this.want=false; if(!this.el||this.el.paused) return; this.fade(0,sec==null?1.0:sec,()=>{ if(!this.want) this.el.pause(); }); },
  next(){ if(!this.el||!this.list||!this.list.length) return; this.i=(this.i+1)%this.list.length; this.load(); this.el.play().catch(()=>{}); },
  fade(to,sec,done){
    const el=this.el; if(!el) return;
    const from=el.volume, t0=performance.now(), id=++this.fading;
    const tick=()=>{
      if(id!==this.fading) return;
      const k=clamp((performance.now()-t0)/(sec*1000),0,1);
      el.volume=clamp(from+(to-from)*k,0,1);
      if(k<1) requestAnimationFrame(tick); else { this.fading=0; if(done) done(); }
    };
    tick();
  },
  get playing(){ return !!(this.el&&!this.el.paused); },
  get tracks(){ return this.list?this.list.slice():null; },
};

/* The NightRun sound set: a manifest that names files for the effects this
   game knows how to use. Every key is optional. */
async function loadNightRun(){
  let m=null;
  try{ const r=await fetch(NR_BASE+'manifest.json',{cache:'no-cache'}); if(r.ok) m=await r.json(); }catch(e){}
  if(!m||!m.sfx) return;
  await Promise.all(Object.entries(m.sfx).map(async([name,file])=>{
    try{
      const url=/^(https?:|\/)/.test(file)?file:NR_BASE+file;
      const r=await fetch(url); if(!r.ok) return;
      custom[name]=await ctx.decodeAudioData(await r.arrayBuffer());
    }catch(e){}
  }));
}

return {attach,uiSound,beep,effect,play,setVolumes,music,
        get ready(){return ready;}, get custom(){return Object.keys(custom);}, get context(){return ctx;}, get sfxBus(){return sfx;}};
});
