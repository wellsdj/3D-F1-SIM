/* GAME SETTINGS -- one store for everything the player can change.

   Kept under f1sim.* so the account layer carries it between machines with
   the rest of the save. Anything that reads a setting reads it from here, live,
   so a change in the menu takes effect on the next frame rather than the next
   session. */
(function(root,factory){const api=factory(root);if(typeof module==='object')module.exports=api;else root.GameSettings=api;})(typeof globalThis!=='undefined'?globalThis:this,function(root){
'use strict';
const KEY='f1sim.settings.v2';
const DEFAULTS={
  // driving
  aids:true,              // steering aids (T on track)
  steerSpeed:1.0,         // keyboard: how quickly a key winds the lock on
  steerReturn:1.0,        // keyboard: how quickly it comes back to centre
  steerCalm:0.34,         // keyboard: how much calmer the steering is at top speed
  ffb:true,               // force feedback (rumble)
  ffbStrength:0.8,
  // controller and wheel
  controller:true,
  inputDevice:'auto',     // 'auto' | 'gamepad' | 'wheel'
  wheelBind:'',           // JSON: which device, axes and buttons are the wheel
  wheelRotation:900,      // degrees lock-to-lock of the physical wheel
  pedalCurve:1.0,
  deadzone:0.12,
  // camera
  camera:'cockpit',
  fov:0,
  headMotion:1.0,
  // audio
  master:0.9, engine:1.0, music:0.55, sfx:0.9,
  // hud
  showInputs:true,
};
let state=Object.assign({},DEFAULTS);
const listeners=[];
function load(){
  try{
    const raw=root.localStorage&&root.localStorage.getItem(KEY);
    if(raw){ const o=JSON.parse(raw); if(o&&typeof o==='object') for(const k in DEFAULTS) if(k in o && typeof o[k]===typeof DEFAULTS[k]) state[k]=o[k]; }
  }catch(e){}
}
function save(){ try{ root.localStorage&&root.localStorage.setItem(KEY,JSON.stringify(state)); }catch(e){} }
function get(k){ return state[k]; }
function set(k,v){
  if(!(k in DEFAULTS)) return;
  if(typeof v!==typeof DEFAULTS[k]) return;
  if(state[k]===v) return;
  state[k]=v; save();
  for(const f of listeners){ try{ f(k,v); }catch(e){} }
}
function reset(){ state=Object.assign({},DEFAULTS); save(); for(const f of listeners){ try{ f('*'); }catch(e){} } }
function on(f){ listeners.push(f); }
load();
return {KEY,DEFAULTS,get,set,reset,on,all:()=>Object.assign({},state)};
});
