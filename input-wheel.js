/* SIM WHEEL INPUT -- a steering wheel and pedals over the Gamepad API.

   Every wheel reports itself differently: the rim is usually axis 0, but the
   pedals can be any axis, can rest at +1 or -1, can be combined into one, and
   the paddles are whatever button numbers the maker chose. So nothing here is
   assumed. A short binding wizard watches the device while you press each
   control once, and records which axis or button moved and where it rests --
   which is the calibration as well as the mapping.

   The bind is plain JSON so it lives in the settings store:
     { id, steer:{axis,sign}, thr:{axis,rest,full}, brk:{axis,rest,full},
       clutch?, up:{button}, down:{button} } */
(function(root,factory){const api=factory();if(typeof module==='object')module.exports=api;else root.WheelInput=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';
const clamp=(v,a,b)=>v<a?a:v>b?b:v;
const STEPS=[
  {key:'steer', kind:'axis',   prompt:'Turn the wheel to the right, about a quarter turn, and hold it.'},
  {key:'thr',   kind:'pedal',  prompt:'Press the throttle all the way down and hold it.'},
  {key:'brk',   kind:'pedal',  prompt:'Press the brake all the way down and hold it.'},
  {key:'up',    kind:'button', prompt:'Pull the upshift paddle (right).'},
  {key:'down',  kind:'button', prompt:'Pull the downshift paddle (left).'},
];
function parse(str){ try{ const b=JSON.parse(str||''); return b&&b.steer?b:null; }catch(e){ return null; } }
function axisVal(pad,i){ const a=pad&&pad.axes&&pad.axes[i]; return typeof a==='number'?a:0; }
function btn(pad,i){ const b=pad&&pad.buttons&&pad.buttons[i]; return !!(b&&(b.pressed||b.value>0.5)); }
function pedal(pad,p,curve){
  if(!p) return 0;
  const raw=axisVal(pad,p.axis), span=p.full-p.rest;
  if(Math.abs(span)<0.2) return 0;
  const v=clamp((raw-p.rest)/span,0,1);
  const dz=0.03, x=v<dz?0:(v-dz)/(1-dz);
  return curve&&curve!==1?Math.pow(x,curve):x;
}
/* Find the bound device among the pads the browser lists: by id first, then
   by index, so a replugged wheel that moved slot is still found. */
function findPad(pads,bind){
  if(!bind) return null;
  let p=pads.find(q=>q&&q.id===bind.id);
  if(!p && bind.index!=null) p=pads.find(q=>q&&q.index===bind.index);
  return p||null;
}
function read(pads,bind,opts){
  const pad=findPad(pads,bind);
  if(!pad) return {connected:false,steer:0,thr:0,brk:0,up:false,down:false};
  const s=bind.steer;
  const steer=clamp(axisVal(pad,s.axis)*(s.sign||1),-1,1);
  const curve=opts&&opts.pedalCurve;
  return {connected:true, pad, steer,
          thr:pedal(pad,bind.thr,curve), brk:pedal(pad,bind.brk,1),
          up:bind.up?btn(pad,bind.up.button):false, down:bind.down?btn(pad,bind.down.button):false};
}
/* The wizard. Call begin() with the pads, then sample() every frame until it
   returns a result for the current step. */
class Wizard{
  constructor(){ this.step=0; this.bind={}; this.base=null; this.held=0; this.cand=null; }
  get current(){ return STEPS[this.step]||null; }
  get done(){ return this.step>=STEPS.length; }
  snapshot(pads){ return pads.filter(Boolean).map(p=>({index:p.index,id:p.id,axes:Array.from(p.axes||[]),buttons:Array.from(p.buttons||[]).map(b=>!!(b.pressed||b.value>0.5))})); }
  begin(pads){ this.base=this.snapshot(pads); this.held=0; this.cand=null; }
  /* dt seconds. Returns null while waiting, or the bound entry. */
  sample(pads,dt){
    const st=this.current; if(!st) return null;
    if(!this.base) this.begin(pads);
    const now=this.snapshot(pads);
    let best=null;
    for(const p of now){
      if(this.bind.id && st.key!=='steer' && p.id!==this.bind.id) continue;
      const b=this.base.find(q=>q.index===p.index); if(!b) continue;
      if(st.kind==='button'){
        for(let i=0;i<p.buttons.length;i++) if(p.buttons[i]&&!b.buttons[i]){ best={pad:p,button:i,mag:1}; break; }
      } else {
        for(let i=0;i<p.axes.length;i++){
          if(st.key!=='steer' && this.bind.steer && p.id===this.bind.id && i===this.bind.steer.axis) continue;
          if(st.key==='brk' && this.bind.thr && p.id===this.bind.id && i===this.bind.thr.axis) continue;
          const d=p.axes[i]-b.axes[i];
          if(Math.abs(d)>0.35 && (!best||Math.abs(d)>best.mag)) best={pad:p,axis:i,mag:Math.abs(d),d,rest:b.axes[i],full:p.axes[i]};
        }
      }
      if(best) break;
    }
    if(!best){ this.held=0; this.cand=null; return null; }
    const same=this.cand && this.cand.pad.index===best.pad.index && this.cand.axis===best.axis && this.cand.button===best.button;
    this.held=same?this.held+dt:0; this.cand=best;
    if(st.kind==='button'?this.held<0.05:this.held<0.45) return null;
    let entry;
    if(st.kind==='button') entry={button:best.button};
    else if(st.kind==='axis'){ entry={axis:best.axis,sign:Math.sign(best.d)||1}; this.bind.id=best.pad.id; this.bind.index=best.pad.index; }
    else entry={axis:best.axis,rest:+best.rest.toFixed(3),full:+best.full.toFixed(3)};
    this.bind[st.key]=entry;
    this.step++; this.base=null; this.held=0; this.cand=null;
    return entry;
  }
  skip(){ this.step++; this.base=null; }
  result(){ return this.bind.steer?JSON.stringify(this.bind):''; }
}
return {STEPS,parse,read,pedal,findPad,Wizard};
});
