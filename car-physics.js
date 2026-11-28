/* CAR PHYSICS -- the player's car as a vehicle, not a heading with a speed.

   The old model moved a point along its own nose at a speed, turned it at a
   rate that was clamped to a grip ceiling, and then bolted a "spin" on top as
   a remembered error. It could not slide, because sideways velocity did not
   exist in it; everything that looked like a slide was painted on.

   This one is a planar two-track vehicle:

   - Three body degrees of freedom: forward speed u, sideways speed v (left is
     positive) and yaw rate r (left is positive, which is the way the game's
     heading already turns).
   - Four tyres, each with its own load, its own slip ratio and slip angle, and
     a combined-slip Pacejka-shaped force curve. Lateral and longitudinal grip
     come out of the same circle, so a rear tyre that is spinning has nothing
     left to hold the back of the car with -- which is what a power spin is.
   - Loads move: braking puts weight on the nose, accelerating on the tail,
     cornering on the outside wheels. Downforce grows with the square of
     speed, so the car has three times the grip at 300 kph that it has at 100.
   - The front wheels spin freely; the rear axle is a limited-slip pair driven
     by an engine with a torque curve through an eight-speed gearbox, and it
     has inertia, so wheelspin and lock-ups are things that happen rather than
     things that are decided.
   - Traction control and ABS are optional and act on measured slip, the way
     the real ones do.

   Wheel spin is integrated linearly-implicitly (backward Euler with the tyre
   force linearised about the current state), which is what keeps a stiff
   tyre stable at a few hundred hertz instead of needing tens of thousands.

   Units are SI throughout. Body frame: x forward, y left. */
(function(root,factory){const api=factory();if(typeof module==='object')module.exports=api;else root.CarPhysics=api;})(typeof globalThis!=='undefined'?globalThis:this,function(){
'use strict';

const G=9.81, RHO=1.225;
const TAU=Math.PI*2;

/* ------------------------------------------------------------- the car */
const DEFAULTS={
  mass:800,              // kg, car and driver
  Iz:1150,               // kg m^2, yaw inertia
  L:3.6,                 // wheelbase
  frontWeight:0.455,     // static weight on the front axle
  track:1.62,            // m between tyre centres
  hcg:0.27,              // centre of gravity height
  R:0.36,                // tyre rolling radius
  Iw:1.1,                // kg m^2 per wheel (tyre, rim, disc)
  Ie:0.035,              // engine + gearbox inertia at the crank
  CdA:1.12,              // drag area, m^2
  ClA:4.3,               // downforce area, m^2
  aeroFront:0.43,        // share of downforce on the front axle
  rollFront:0.52,        // share of lateral load transfer taken at the front
  Crr:0.012,             // rolling resistance
  mu:1.9,                // peak friction of a warm slick at the reference load
  muLoad:0.075,          // load sensitivity: friction falls as load rises
  Fz0:2400,              // reference load, N
  slipPeak:0.10,         // slip ratio of peak longitudinal force
  alphaPeak:0.105,       // slip angle (tan) of peak lateral force, ~6 deg
  shapeC:1.45,           // Pacejka C: sliding grip falls to ~76% of peak
  // engine
  idle:4200, redline:15000, limiter:15050, shiftUp:12650, shiftDown:8400,
  launch:9200,           // clutch-slip rpm when pulling away
  Tpeak:590,             // Nm at the crank
  torque:[[3000,.42],[5000,.62],[7000,.80],[9000,.93],[10500,1.0],[12000,.985],[13500,.89],[15000,.72]],
  engineBrake:62,        // Nm of drag at the crank off throttle, grows with rpm
  gears:[24.5,36,47.5,58.5,69.5,79.5,89.5,101.5], // m/s at the redline in each gear
  reverse:14,            // m/s at the redline in reverse
  revMax:35/3.6,         // reverse speed cap
  shiftTime:0.045,       // s of torque cut on an upshift
  // brakes
  brakeTorque:5600,      // Nm, whole car per front wheel at full pedal (front)
  brakeBias:0.58,        // share at the front
  diffLock:0.55,         // limited-slip: 0 open, 1 locked
};

function torqueAt(p,rpm){
  const T=p.torque;
  if(rpm<=T[0][0]) return T[0][1];
  for(let i=1;i<T.length;i++){
    if(rpm<=T[i][0]){
      const a=T[i-1],b=T[i],t=(rpm-a[0])/(b[0]-a[0]);
      return a[1]+(b[1]-a[1])*t;
    }
  }
  return T[T.length-1][1];
}
/* Gear ratio (crank revs per wheel rev) from the speed at the redline. */
function ratio(p,g){
  const v = g<0 ? p.reverse : p.gears[Math.max(0,Math.min(p.gears.length-1,g-1))];
  return (p.redline*TAU/60)*p.R/v;
}

/* The tyre. Normalised combined slip: each slip is divided by the slip at
   which it peaks, the two are combined into one magnitude, and that magnitude
   goes through one Pacejka curve whose peak sits at 1. The force is then
   shared out along the slip direction. Simple, symmetric, and it gives the
   one property that matters most for a spin: use the grip one way and there
   is less of it the other way. */
function makeShape(C){ return {C, B:Math.tan(Math.PI/(2*C))}; }
function mf(shape,s){ return Math.sin(shape.C*Math.atan(shape.B*s)); }

function create(params){
  const p=Object.assign({},DEFAULTS,params||{});
  p.a=p.L*(1-p.frontWeight);           // CG to front axle
  p.b=p.L*p.frontWeight;               // CG to rear axle
  p.shape=makeShape(p.shapeC);
  const t=p.track/2;
  const car={
    p,
    u:0, v:0, r:0,                     // body velocities
    w:[0,0,0,0],                       // wheel spin, rad/s: FL FR RL RR
    wx:[p.a,p.a,-p.b,-p.b], wy:[t,-t,t,-t],
    Fz:[0,0,0,0], Fx:[0,0,0,0], Fy:[0,0,0,0],
    kappa:[0,0,0,0], alpha:[0,0,0,0], slide:[0,0,0,0],
    ax:0, ay:0,                        // measured body accelerations (filtered)
    gear:1, rpm:p.idle, shiftT:0, revT:0,
    delta:0,                           // road-wheel steer angle, rad, left +
    tc:1, tcActive:0, abs:[1,1,1,1], absActive:0,
    thr:0, brk:0, lastShift:0,
    temp:[85,85,85,85],                // tyre surface temperature, C
  };
  return car;
}

function reset(car){
  car.u=0; car.v=0; car.r=0;
  car.w.fill(0); car.Fx.fill(0); car.Fy.fill(0); car.kappa.fill(0); car.alpha.fill(0); car.slide.fill(0);
  car.ax=0; car.ay=0; car.gear=1; car.rpm=car.p.idle; car.shiftT=0; car.revT=0;
  car.tc=1; car.abs.fill(1); car.delta=0;
  if(!car.keepTemps) car.temp=[85,85,85,85];
}
/* TYRE TEMPERATURE. A slick works in a window: cold it is hard and slides,
   in the window it bites, overheated it goes greasy. Heat comes from the work
   the tyre does sliding -- force times slip velocity -- and goes into the air
   faster the quicker the car is moving. */
function tempGrip(T){ return Math.max(0.78,Math.min(1,1-0.00025*(T-97)*(T-97))); }

/* Set the car moving at speed u in a straight line, wheels rolling. */
function launchAt(car,u){
  reset(car);
  car.u=u;
  const w=u/car.p.R;
  car.w.fill(w);
  const p=car.p;
  for(let g=1;g<=p.gears.length;g++){ car.gear=g; if(u<p.gears[g-1]*p.shiftUp/p.redline) break; }
}

/* One tyre: given the load, the friction scale, the velocity of its contact
   patch in its own frame and its spin, the force it makes. */
function tyre(p,Fz,mu,vxw,vyw,omega,out){
  if(Fz<=0){ out.fx=0; out.fy=0; out.k=0; out.a=0; out.s=0; return; }
  const den=Math.max(Math.abs(vxw),3.0);
  const k=(omega*p.R-vxw)/den;               // slip ratio
  const a=vyw/den;                           // tan of slip angle
  const sx=k/p.slipPeak, sy=a/p.alphaPeak;
  const s=Math.hypot(sx,sy);
  const muL=mu*p.mu*Math.max(0.55,1-p.muLoad*(Fz/p.Fz0-1));
  if(s<1e-9){ out.fx=0; out.fy=0; out.k=k; out.a=a; out.s=0; return; }
  const F=muL*Fz*mf(p.shape,s);
  out.fx=F*sx/s;
  out.fy=-F*sy/s;
  out.k=k; out.a=a; out.s=s;
}
const _t={fx:0,fy:0,k:0,a:0,s:0}, _t2={fx:0,fy:0,k:0,a:0,s:0};

/* One substep. */
function sub(car,inp,env,h){
  const p=car.p, m=p.mass;
  const u=car.u, v=car.v, r=car.r;
  const sp=Math.abs(u);
  /* Loads. */
  const q=0.5*RHO*u*u;
  const df=q*p.ClA*(env.downforce==null?1:env.downforce);
  const Wf=m*G*p.b/p.L, Wr=m*G*p.a/p.L;
  const dLong=m*car.ax*p.hcg/p.L;            // +ax (accelerating) moves load to the rear
  const front=Math.max(0,Wf+df*p.aeroFront-dLong);
  const rear =Math.max(0,Wr+df*(1-p.aeroFront)+dLong);
  const dLat=m*car.ay*p.hcg/p.track;         // +ay (to the left) loads the right side
  const dLf=dLat*p.rollFront, dLr=dLat*(1-p.rollFront);
  const Fz=car.Fz;
  Fz[0]=Math.max(0,front/2-dLf); Fz[1]=Math.max(0,front/2+dLf);
  Fz[2]=Math.max(0,rear/2-dLr);  Fz[3]=Math.max(0,rear/2+dLr);
  /* Kerb and bump unloading, if the caller has any. */
  if(env.bump) for(let i=0;i<4;i++) Fz[i]*=Math.max(0.15,1-env.bump[i]);

  /* Drivetrain. */
  const G_=ratio(p,car.gear);
  const wRear=(car.w[2]+car.w[3])*0.5;
  /* Signed: a car rolling backwards in a forward gear is turning the engine
     the wrong way, which a clutch will not do -- it opens. */
  let rpmW=wRear*G_*60/TAU*(car.gear<0?-1:1);
  let Tdrive=0;
  car.shiftT=Math.max(0,car.shiftT-h);
  const thr=inp.thr;
  /* Clutch: pulling away from low revs the engine holds its launch speed and
     slips the clutch, so a standing start is not an instant stall or an
     instant 15000 rpm. */
  let rpmE=rpmW;
  const clutchSlip = rpmW < p.idle+600 || (Math.abs(car.gear)===1 && rpmW<p.launch && thr>0.05);
  if(clutchSlip) rpmE=Math.max(rpmW, p.idle + thr*(p.launch-p.idle));
  car.rpm += (rpmE-car.rpm)*(1-Math.exp(-h/0.03));
  if(car.shiftT<=0){
    const Te=p.Tpeak*torqueAt(p,rpmE)*thr;
    let Tcrank=Te;
    if(rpmW>=p.limiter){ Tcrank=0; car.revT=0.02; }
    if(car.revT>0){ car.revT-=h; Tcrank=0; }
    /* Off throttle the engine drags, but only through a closed clutch. */
    if(thr<0.02 && !clutchSlip) Tcrank=-p.engineBrake*(0.6+rpmW/p.redline);
    Tdrive=Tcrank*G_*car.tc*(car.gear<0?-1:1);
  }
  /* Brakes: torque per wheel at this pedal. */
  const brk=inp.brk;
  const Tbf=p.brakeTorque*brk;                       // per front wheel
  const Tbr=p.brakeTorque*brk*(1-p.brakeBias)/p.brakeBias; // per rear wheel

  /* Per wheel: contact patch velocity, slips, forces. */
  const cd=Math.cos(car.delta), sd=Math.sin(car.delta);
  const mu=env.mu||[1,1,1,1];
  let Fxb=0, Fyb=0, Mz=0;
  const rearForce=[0,0];
  const dFdw=[0,0,0,0];
  for(let i=0;i<4;i++){
    const x=car.wx[i], y=car.wy[i];
    const vx=u-r*y, vy=v+r*x;
    let vxw=vx, vyw=vy;
    if(i<2){ vxw=vx*cd+vy*sd; vyw=-vx*sd+vy*cd; }
    const mt=mu[i]*tempGrip(car.temp[i]);
    tyre(p,Fz[i],mt,vxw,vyw,car.w[i],_t);
    // linearise for the implicit wheel solve
    const eps=0.5;
    tyre(p,Fz[i],mt,vxw,vyw,car.w[i]+eps,_t2);
    const vs=Math.hypot(car.w[i]*p.R-vxw,vyw);
    const P=Math.hypot(_t.fx,_t.fy)*vs;
    const amb=env.ambient==null?25:env.ambient;
    car.temp[i]+=h*(P*1.1e-4 + Fz[i]*sp*0.65e-5 - (car.temp[i]-amb)*0.013*(1+sp/45));
    dFdw[i]=(_t2.fx-_t.fx)/eps;
    car.Fx[i]=_t.fx; car.Fy[i]=_t.fy;
    car.kappa[i]=_t.k; car.alpha[i]=_t.a; car.slide[i]=_t.s;
  }

  /* Wheel spin, implicit. Front wheels: free, braked. Rear: driven through a
     limited-slip differential, braked. */
  const solve=(I,w,Tother,Fx,dF,Tb)=>{
    const Ieff=I+h*p.R*Math.max(0,dF);
    let wf=w+h*(Tother-Fx*p.R)/Ieff;
    if(Tb>0){
      const dw=h*Tb/Ieff;
      if(Math.abs(wf)<=dw) wf=0; else wf-=Math.sign(wf)*dw;
    }
    return wf;
  };
  /* ABS: back off any wheel that is locking, let it come back once it rolls. */
  const absOn=!!(env.assists&&env.assists.abs);
  let absAct=0;
  for(let i=0;i<4;i++){
    if(absOn && brk>0.05 && sp>3 && car.kappa[i]<-p.slipPeak*1.25){ car.abs[i]=Math.max(0.15,car.abs[i]*Math.exp(-h*55)); absAct=1; }
    else car.abs[i]=Math.min(1,car.abs[i]+h*9);
  }
  car.absActive+=(absAct-car.absActive)*(1-Math.exp(-h/0.08));
  car.w[0]=solve(p.Iw,car.w[0],0,car.Fx[0],dFdw[0],Tbf*car.abs[0]);
  car.w[1]=solve(p.Iw,car.w[1],0,car.Fx[1],dFdw[1],Tbf*car.abs[1]);
  /* Rear axle: the engine inertia is seen through the gearbox only while the
     clutch is closed. The diff splits drive equally, and the locking part
     pulls the two wheels toward one speed. */
  const Ie=clutchSlip?0:p.Ie*G_*G_;
  const Ir=p.Iw+Ie*0.5;
  const lockT=p.diffLock*(car.w[2]-car.w[3])*Ir/Math.max(h,1e-4)*0.5*Math.min(1,h*60);
  car.w[2]=solve(Ir,car.w[2],Tdrive*0.5-lockT,car.Fx[2],dFdw[2],Tbr*car.abs[2]);
  car.w[3]=solve(Ir,car.w[3],Tdrive*0.5+lockT,car.Fx[3],dFdw[3],Tbr*car.abs[3]);

  /* Traction control: measured rear slip over its target cuts torque. */
  const tcLevel=env.assists?env.assists.tc||0:0;
  if(tcLevel>0 && thr>0.05 && car.gear>0){
    const target=p.slipPeak*(tcLevel>=2?1.05:1.6);
    const slip=Math.max(car.kappa[2],car.kappa[3]);
    if(slip>target){ car.tc=Math.max(0.05,car.tc-h*(tcLevel>=2?14:8)*(slip/target)); car.tcActive=1; }
    else { car.tc=Math.min(1,car.tc+h*3.5); car.tcActive*=Math.exp(-h*8); }
  } else { car.tc=1; car.tcActive*=Math.exp(-h*8); }

  /* Back to the body frame. */
  for(let i=0;i<4;i++){
    let fx=car.Fx[i], fy=car.Fy[i];
    if(i<2){ const bx=fx*cd-fy*sd, by=fx*sd+fy*cd; fx=bx; fy=by; }
    Fxb+=fx; Fyb+=fy;
    Mz+=car.wx[i]*fy-car.wy[i]*fx;
  }
  /* Aero drag, rolling resistance, and whatever the surface takes. */
  const tow=env.tow||0;
  Fxb-=q*p.CdA*(1-0.24*tow)*Math.sign(u);
  const Ftot=Fz[0]+Fz[1]+Fz[2]+Fz[3];
  Fxb-=p.Crr*Ftot*Math.tanh(u/0.6);
  if(env.drag){
    // per-wheel surface drag (gravel, grass), opposing the patch velocity
    let d=0; for(let i=0;i<4;i++) d+=env.drag[i];
    if(d>0){
      const vmag=Math.hypot(u,v)||1;
      const F=d*m*0.25*(2.5+0.22*Math.hypot(u,v))*Math.min(1,vmag/0.8);
      Fxb-=F*u/vmag; Fyb-=F*v/vmag;
    }
  }
  /* Stability assist: a small yaw moment against excess body slip, and only
     if it is switched on. */
  if(env.assists&&env.assists.stability&&sp>6){
    const beta=Math.atan2(v,sp);
    const ex=Math.abs(beta)-0.07;
    if(ex>0) Mz+=-Math.sign(beta)*ex*p.Iz*38 - r*p.Iz*0.6*ex*10;
  }
  if(env.Mz) Mz+=env.Mz;

  const axm=Fxb/m, aym=Fyb/m;
  car.u+=h*(axm+v*r);
  car.v+=h*(aym-u*r);
  car.r+=h*(Mz/p.Iz);
  /* Suspension takes a few hundredths to move the weight. */
  const k=1-Math.exp(-h/0.06);
  car.ax+=(axm-car.ax)*k; car.ay+=(aym-car.ay)*k;

  /* At rest with nothing asked, settle rather than creep. */
  if(sp<0.25 && Math.abs(car.v)<0.25 && thr<0.02 && (brk>0.05||sp<0.05)){
    car.u*=Math.exp(-h*20); car.v*=Math.exp(-h*20); car.r*=Math.exp(-h*20);
    if(brk>0.05){ for(let i=0;i<4;i++) car.w[i]*=Math.exp(-h*30); }
  }
  /* Reverse is a recovery gear, capped. */
  if(car.gear<0 && car.u<-p.revMax){ car.u=-p.revMax; }
}

/* Gear selection, once per frame. */
function gearbox(car,inp,dt){
  const p=car.p;
  car.lastShift+=dt;
  const wRear=(car.w[2]+car.w[3])*0.5;
  const rpmW=(g)=>Math.abs(wRear)*ratio(p,g)*60/TAU;
  /* Reverse: hold the brake at a standstill and the box goes to R; throttle
     at a standstill puts it back into first. In R the brake pedal is the
     throttle, so the existing "hold S to back up" still works. */
  if(car.gear>0 && Math.abs(car.u)<0.6 && inp.brk>0.5 && inp.thr<0.05 && inp.rev){
    car.revHold=(car.revHold||0)+dt;
    if(car.revHold>0.35){ car.gear=-1; car.revHold=0; }
  } else car.revHold=0;
  if(car.gear<0 && inp.thr>0.05 && car.u>-0.8){ car.gear=1; }
  if(car.gear<0) return;
  if(inp.auto){
    const up=car.gear<p.gears.length && rpmW(car.gear)>p.shiftUp && car.lastShift>0.18
             && car.kappa[2]<p.slipPeak*2.5;
    const down=car.gear>1 && rpmW(car.gear)<p.shiftDown && car.lastShift>0.12
             && rpmW(car.gear-1)<p.shiftUp-300;
    if(up){ car.gear++; car.shiftT=p.shiftTime; car.lastShift=0; car.shifted=1; }
    else if(down){ car.gear--; car.lastShift=0; car.shifted=-1; }
  } else {
    if(inp.shiftUp && car.gear<p.gears.length){ car.gear++; car.shiftT=p.shiftTime; car.lastShift=0; car.shifted=1; }
    if(inp.shiftDown && car.gear>1){
      // refuse a downshift that would over-rev the engine
      if(rpmW(car.gear-1)<p.limiter){ car.gear--; car.lastShift=0; car.shifted=-1; }
    }
  }
}

/* One frame. dt is the frame step; it is split into substeps internally.
   inp: thr, brk (0..1), delta (road-wheel angle, rad, left +), auto, shiftUp,
        shiftDown, rev (allow reverse)
   env: mu[4], drag[4], tow, assists {tc:0|1|2, abs:bool, stability:bool}, bump[4] */
function step(car,inp,env,dt){
  car.shifted=0;
  gearbox(car,inp,dt);
  car.delta=inp.delta||0;
  /* In reverse the brake pedal drives. */
  const drive = car.gear<0 ? {thr:Math.max(inp.thr,inp.brk), brk:0} : inp;
  const n=Math.max(1,Math.ceil(dt/(1/600)));
  const h=dt/n;
  for(let i=0;i<n;i++) sub(car,drive,env,h);
  car.thr=inp.thr; car.brk=inp.brk;
  return car;
}

/* Things the rest of the game wants to read. */
function telemetry(car){
  const p=car.p;
  let slideMax=0, lock=0, spin=0;
  for(let i=0;i<4;i++){
    slideMax=Math.max(slideMax,car.slide[i]);
    if(car.kappa[i]<-0.3) lock=Math.max(lock,Math.min(1,(-car.kappa[i]-0.3)/0.5));
  }
  spin=Math.max(0,Math.min(1,(Math.max(car.kappa[2],car.kappa[3])-0.25)/0.6));
  const beta=Math.atan2(car.v,Math.max(1,Math.abs(car.u)));
  return { temps:car.temp.slice(), gear:car.gear, rpm:car.rpm, redline:p.redline, shiftUp:p.shiftUp,
           slide:slideMax, lock, spin, beta, tc:car.tcActive, abs:car.absActive,
           ax:car.ax, ay:car.ay };
}

/* Steering help for a pad or a keyboard: how much road-wheel angle full lock
   should mean at this speed. Enough to reach a little past the front tyres'
   peak slip, never so much that a full input is just a way to scrub speed. */
function steerLimit(car,u,assist){
  const p=car.p, sp=Math.abs(u);
  const max=0.36;
  if(!assist || sp<4) return max;
  const df=0.5*RHO*sp*sp*p.ClA/p.mass;
  const aMax=p.mu*0.92*(G+df);
  const geo=Math.atan(p.L*aMax/(sp*sp));
  return Math.max(0.04,Math.min(max,geo+p.alphaPeak*0.55));
}

return {DEFAULTS,create,reset,launchAt,step,telemetry,steerLimit,ratio,torqueAt,tyre};
});
