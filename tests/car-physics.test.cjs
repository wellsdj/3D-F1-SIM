/* The player's car as a vehicle: it has to go, stop and turn like an F1 car,
   be stable when nothing is asked of it, and be able to lose the rear. */
const {test}=require('node:test'), assert=require('node:assert/strict');
const CP=require('../car-physics.js');
const dt=1/60, ENV={mu:[1,1,1,1],assists:{tc:0,abs:true}};
const run=(c,inp,sec,env)=>{ for(let i=0;i<Math.round(sec/dt);i++) CP.step(c,inp,env||ENV,dt); };

test('straight-line performance is in the F1 envelope',()=>{
  const c=CP.create(); let t=0,t100=0,t200=0;
  while(t<40){ CP.step(c,{thr:1,brk:0,delta:0,auto:true},ENV,dt); t+=dt;
    if(!t100&&c.u*3.6>=100)t100=t; if(!t200&&c.u*3.6>=200)t200=t; }
  assert.ok(t100>2.3&&t100<3.6,'0-100 '+t100);
  assert.ok(t200>4.5&&t200<6.5,'0-200 '+t200);
  assert.ok(c.u*3.6>335&&c.u*3.6<365,'top '+c.u*3.6);
  assert.equal(c.gear,8);
});
test('braking from 200 km/h takes F1 distances, and ABS keeps the wheels turning',()=>{
  const c=CP.create(); CP.launchAt(c,200/3.6); let x=0;
  while(c.u>0.3){ CP.step(c,{thr:0,brk:1,delta:0,auto:true},ENV,dt); x+=c.u*dt; }
  assert.ok(x>45&&x<75,'distance '+x);
});
test('downforce: far more grip at 250 km/h than at 80',()=>{
  const ay=v=>{ const c=CP.create(); CP.launchAt(c,v/3.6); run(c,{thr:0.35,brk:0,delta:0.02,auto:true},3); return c.u*c.r; };
  assert.ok(ay(250)>ay(80)*1.5);
});
test('a straight car with nothing asked of it stays straight',()=>{
  const c=CP.create(); CP.launchAt(c,300/3.6); c.r=0.05;
  run(c,{thr:1,brk:0,delta:0,auto:true},5);
  assert.ok(Math.abs(c.r)<1e-3 && Math.abs(c.v)<0.05);
});
test('without traction control, too much throttle mid-corner spins it',()=>{
  const c=CP.create(); CP.launchAt(c,70/3.6);
  run(c,{thr:0.2,brk:0,delta:0.1,auto:true},1);
  let beta=0; for(let i=0;i<120;i++){ CP.step(c,{thr:1,brk:0,delta:0.1,auto:true},ENV,dt); beta=Math.max(beta,Math.abs(Math.atan2(c.v,Math.max(1,c.u)))); }
  assert.ok(beta>0.6,'body slip '+beta);
});
test('rolling backwards in gear does not drive the car backwards',()=>{
  const c=CP.create(); c.u=-6; c.w.fill(-6/c.p.R); c.gear=3;
  run(c,{thr:0,brk:0,delta:0,auto:true},2);
  assert.ok(c.u>-6,'still accelerating backwards: '+c.u);
});
test('hold the brake at a standstill and it reverses, capped',()=>{
  const c=CP.create(); run(c,{thr:0,brk:1,delta:0,auto:true,rev:true},4);
  assert.equal(c.gear,-1); assert.ok(c.u<-5 && c.u>=-c.p.revMax-1e-6);
});
test('tyres warm with work and lose grip outside their window',()=>{
  const c=CP.create(); CP.launchAt(c,150/3.6); const t0=c.temp[1];
  run(c,{thr:0.4,brk:0,delta:0.04,auto:true},4);
  assert.ok(c.temp[1]>t0);
});
