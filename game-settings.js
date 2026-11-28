/* GAME SETTINGS -- one store for everything the player can change.

   Kept under f1sim.* so the account layer carries it between machines with
   the rest of the save. Anything that reads a setting reads it from here, live,
   so a change in the menu takes effect on the next frame rather than the next
   session. */
(function(root,factory){const api=factory(root);if(typeof module==='object')module.exports=api;else root.GameSettings=api;})(typeof globalThis!=='undefined'?globalThis:this,function(root){
'use strict';
const KEY='f1sim.settings.v1';
const DEFAULTS={
  // driving
  physics:'sim',          // 'sim' (full vehicle model) or 'arcade' (the old car)
  tc:1,                   // traction control: 0 off, 1 low, 2 high
  abs:true,
  stability:false,
  autoGears:true,
  steerAssist:true,       // speed-sensitive steering for pads and keys
  steerLinearity:1.35,    // analog stick curve: 1 linear, higher = calmer centre
  steerSpeed:1.0,         // keyboard steering speed multiplier
  brakeBias:58,           // % at the front
  // controller
  controller:true,
  inputDevice:'auto',     // 'auto' | 'gamepad' | 'wheel'
  wheelBind:'',           // JSON: which device, axes and buttons are the wheel
  wheelRotation:900,      // degrees lock-to-lock of the physical wheel
  wheelLock:360,          // degrees lock-to-lock the car's own wheel uses
  pedalCurve:1.0,         // 1 linear; above 1 softer at the top of the travel
  deadzone:0.08,
  vibration:true,
  // camera
  camera:'cockpit',       // which view a session starts in
  fov:0,                  // degrees added to every in-car view
  headMotion:1.0,         // 0..1.5, how much the head moves with the car
  // audio
  master:0.9, engine:1.0, music:0.55, sfx:0.9,
  // hud
  gearHud:true,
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
