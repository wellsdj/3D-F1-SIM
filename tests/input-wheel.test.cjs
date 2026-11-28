/* A sim wheel is bound by watching it, not by assuming its layout. */
const {test}=require('node:test'), assert=require('node:assert/strict');
const W=require('../input-wheel.js');
const pad=(axes,buttons)=>({index:0,id:'Test Wheel (Vendor: 046d)',axes,buttons:(buttons||Array(16).fill(0)).map(v=>({pressed:!!v,value:v}))});
test('the wizard binds rim, inverted pedals and paddles from one press each',()=>{
  const z=new W.Wizard(); let a=[0,1,1,0];
  const feed=(axes,b,sec=0.6)=>{ let r=null; for(let t=0;t<sec;t+=0.05){ r=z.sample([pad(axes,b)],0.05)||r; } return r; };
  feed(a); feed([0.4,1,1,0]);                       // rim right
  feed([0,1,1,0]); feed([0,-1,1,0]);                // throttle rests at +1
  feed([0,1,1,0]); feed([0,1,-1,0]);                // brake
  const b=Array(16).fill(0); feed(a,b); b[5]=1; feed(a,b,0.2); b[5]=0;
  feed(a,b); b[4]=1; feed(a,b,0.2);
  assert.ok(z.done);
  const bind=W.parse(z.result());
  assert.deepEqual(bind.steer,{axis:0,sign:1});
  assert.equal(bind.thr.axis,1); assert.equal(bind.brk.axis,2);
  assert.equal(bind.up.button,5); assert.equal(bind.down.button,4);
  const r=W.read([pad([-0.5,0,1,0])],bind);
  assert.equal(r.steer,-0.5); assert.ok(Math.abs(r.thr-0.5)<0.03); assert.equal(r.brk,0);
});
test('an unbound or unplugged wheel reads as nothing',()=>{
  assert.equal(W.parse(''),null);
  const r=W.read([],{id:'x',steer:{axis:0,sign:1}});
  assert.equal(r.connected,false);
});
