/* AUDIO FX -- everything you hear that is not the engine.

   - Tyres: a scrub that rises into a squeal as the tyres pass their peak,
     a lower howl for a locked wheel, and nothing at all while the car is
     inside its grip. Made from filtered noise, so it never loops audibly.
   - Wind: air over the halo, rising with the square of speed.
   - Gearshift: a short mechanical thump on every change.
   - Menu: a soft tick on hover and a firmer one on click.
   - Music: the menu soundtrack. It reads assets/audio/nightrun/manifest.json
     if there is one (tracks and sound effects from the NightRun folder) and
     otherwise tries assets/audio/nightrun/music/1..5 in mp3, m4a, ogg and wav.
     Whatever exists plays, in order, crossfaded; whatever does not is skipped
     without a sound or an error.

   One context, shared with the engine so nothing fights over the output. */
(function(root,factory){const api=factory(root);if(typeof module==='object')module.exports=api;else root.AudioFX=api;})(typeof globalThis!=='undefined'?globalThis:this,function(root){
'use strict';
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
let ctx=null, out=null, sfx=null, ui=null, noise=null, ready=false;
const vol={master:0.9,sfx:0.9,music:0.55};
let tyre=null, wind=null, lastShift=0;
const NR_BASE='assets/audio/nightrun/';
const custom={};           // name -> AudioBuffer, from the NightRun manifest

function noiseBuffer(c,sec){
  const n=Math.floor(c.sampleRate*sec), b=c.createBuffer(1,n,c.sampleRate), d=b.getChannelData(0);
  let p=0; for(let i=0;i<n;i++){ const w=Math.random()*2-1; p=p*0.6+w*0.4; d[i]=p; }
  return b;
}
function loopNoise(){
  const s=ctx.createBufferSource(); s.buffer=noise; s.loop=true;
  s.loopStart=Math.random()*0.5; s.start(0, Math.random()*1.5); return s;
}
function attach(c){
  if(ready||!c) return;
  ctx=c;
  out=ctx.createGain(); out.gain.value=vol.master; out.connect(ctx.destination);
  sfx=ctx.createGain(); sfx.gain.value=vol.sfx; sfx.connect(out);
  ui=ctx.createGain(); ui.gain.value=0.5; ui.connect(sfx);
  noise=noiseBuffer(ctx,3.1);
  /* Tyres: two bands. The squeal is the high, narrow one; the scrub under it
     is broad and low. A third, lower still, is the howl of a locked tyre. */
  const src=loopNoise();
  const sq=ctx.createBiquadFilter(); sq.type='bandpass'; sq.frequency.value=1150; sq.Q.value=9;
  const sq2=ctx.createBiquadFilter(); sq2.type='bandpass'; sq2.frequency.value=2300; sq2.Q.value=12;
  const sqG=ctx.createGain(); sqG.gain.value=0;
  const scr=ctx.createBiquadFilter(); scr.type='bandpass'; scr.frequency.value=420; scr.Q.value=1.2;
  const scrG=ctx.createGain(); scrG.gain.value=0;
  const lk=ctx.createBiquadFilter(); lk.type='bandpass'; lk.frequency.value=700; lk.Q.value=5;
  const lkG=ctx.createGain(); lkG.gain.value=0;
  const tLP=ctx.createBiquadFilter(); tLP.type='lowpass'; tLP.frequency.value=16000;
  const tG=ctx.createGain(); tG.gain.value=1;
  src.connect(sq); sq.connect(sq2); sq2.connect(sqG);
  src.connect(scr); scr.connect(scrG);
  src.connect(lk); lk.connect(lkG);
  sqG.connect(tLP); scrG.connect(tLP); lkG.connect(tLP); tLP.connect(tG); tG.connect(sfx);
  tyre={sq,sq2,sqG,scrG,lk,lkG,tLP,tG};
  /* Wind. */
  const ws=loopNoise();
  const wf=ctx.createBiquadFilter(); wf.type='lowpass'; wf.frequency.value=300; wf.Q.value=.7;
  const wg=ctx.createGain(); wg.gain.value=0;
  ws.connect(wf); wf.connect(wg); wg.connect(sfx);
  wind={wf,wg};
  ready=true;
  loadNightRun();
}
function smooth(param,v,tc){ const now=ctx.currentTime; param.cancelScheduledValues(now); param.setTargetAtTime(v,now,tc||0.05); }

/* Once a frame, from the car. slide: 0..~3 normalised tyre slip (1 = peak);
   lock: 0..1; speed m/s; listen: {lp, gain} from the camera. */
function update(o){
  if(!ready||ctx.state!=='running') return;
  const sp=Math.abs(o.speed||0), on=!o.silent;
  const over=clamp((o.slide-0.85)/1.2,0,1)*clamp(sp/6,0,1);
  const scrub=clamp((o.slide-0.55)/0.6,0,1)*clamp(sp/8,0,1);
  const lock=clamp(o.lock||0,0,1)*clamp(sp/5,0,1);
  smooth(tyre.sqG.gain, on? over*over*0.55 : 0, 0.04);
  smooth(tyre.scrG.gain, on? scrub*0.16 : 0, 0.05);
  smooth(tyre.lkG.gain, on? lock*0.4 : 0, 0.04);
  smooth(tyre.sq.frequency, 980+over*420+sp*2.2, 0.08);
  smooth(tyre.lk.frequency, 520+sp*4, 0.08);
  const l=o.listen||{};
  smooth(tyre.tLP.frequency, l.lp||16000, 0.1);
  smooth(tyre.tG.gain, l.gain==null?1:l.gain, 0.1);
  const w=on?clamp(sp/95,0,1.1):0;
  smooth(wind.wg.gain, w*w*0.22*(o.windScale==null?1:o.windScale), 0.15);
  smooth(wind.wf.frequency, 240+sp*14, 0.15);
}
function silence(){ if(!ready) return; update({speed:0,slide:0,lock:0,silent:true}); }

function shift(up){
  if(!ready||ctx.state!=='running') return;
  const now=ctx.currentTime; if(now-lastShift<0.06) return; lastShift=now;
  if(custom.shift){ play(custom.shift,0.7); return; }
  const s=ctx.createBufferSource(); s.buffer=noise;
  const f=ctx.createBiquadFilter(); f.type='lowpass'; f.frequency.value=up?360:260;
  const g=ctx.createGain(); g.gain.setValueAtTime(0,now);
  g.gain.linearRampToValueAtTime(0.5,now+0.004); g.gain.exponentialRampToValueAtTime(0.001,now+0.09);
  s.connect(f); f.connect(g); g.connect(sfx); s.start(now, Math.random()); s.stop(now+0.12);
  const o=ctx.createOscillator(); o.type='square'; o.frequency.setValueAtTime(up?95:70,now);
  const og=ctx.createGain(); og.gain.setValueAtTime(0.06,now); og.gain.exponentialRampToValueAtTime(0.001,now+0.05);
  o.connect(og); og.connect(sfx); o.start(now); o.stop(now+0.06);
}
function tone(freq,dur,level,type){
  const now=ctx.currentTime, o=ctx.createOscillator(), g=ctx.createGain();
  o.type=type||'sine'; o.frequency.setValueAtTime(freq,now);
  g.gain.setValueAtTime(0,now); g.gain.linearRampToValueAtTime(level,now+0.004);
  g.gain.exponentialRampToValueAtTime(0.0005,now+dur);
  o.connect(g); g.connect(ui); o.start(now); o.stop(now+dur+0.02);
}
function uiSound(kind){
  if(!ready||ctx.state!=='running') return;
  if(kind==='hover'){ if(custom.hover) return play(custom.hover,0.5,ui); tone(2400,0.035,0.05,'sine'); }
  else if(kind==='click'){ if(custom.click) return play(custom.click,0.8,ui); tone(1300,0.06,0.14,'triangle'); tone(2600,0.04,0.05,'sine'); }
  else if(kind==='back'){ if(custom.back) return play(custom.back,0.8,ui); tone(900,0.07,0.12,'triangle'); }
  else if(kind==='start'){ if(custom.start) return play(custom.start,0.9,ui); tone(660,0.12,0.12,'triangle'); setTimeout(()=>tone(990,0.18,0.12,'triangle'),90); }
}
function beep(kind){
  if(!ready||ctx.state!=='running') return;
  if(custom[kind]) return play(custom[kind],0.9,ui);
  if(kind==='best'){ tone(880,0.12,0.16,'sine'); setTimeout(()=>tone(1320,0.22,0.16,'sine'),110); }
  else if(kind==='lap'){ tone(990,0.16,0.14,'sine'); }
  else if(kind==='split'){ tone(1480,0.07,0.08,'sine'); }
  else if(kind==='bad'){ tone(240,0.25,0.14,'sawtooth'); }
}
function play(buf,level,bus){
  if(!ready||!buf) return;
  const s=ctx.createBufferSource(), g=ctx.createGain(); s.buffer=buf; g.gain.value=level==null?1:level;
  s.connect(g); g.connect(bus||sfx); s.start();
  return s;
}
/* A named effect from the NightRun set, if it is there. */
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

return {attach,update,silence,shift,uiSound,beep,effect,play,setVolumes,music,
        get ready(){return ready;}, get custom(){return Object.keys(custom);}, get context(){return ctx;}, get sfxBus(){return sfx;}};
});
