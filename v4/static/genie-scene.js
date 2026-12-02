/* Genie hero scenes (v4): clouds video -> fields of gold -> sunset -> blue hour -> Milky Way, looping.
 * One WebGL canvas (live fragment shader) + one 2D canvas for the frame lines/circle, layered over the
 * existing cover video. The line/circle/panel keyframes are a port of notes/tools/media/hero_render.py
 * overlay_state(), in the video's own coordinate space, mapped with the same object-fit:cover transform,
 * so they coincide with the lines baked into hero.mp4.
 * Query params: ?scene=clouds|field-day|golden|blue-hour|night|galaxies  ?t=<sec>  &freeze=1  &q=<0.25..1>
 */
(function () {
  'use strict';

  // ------------------------------------------------------------------ timeline (tune here)
  var TL = {
    clouds: 8,          // clouds video alone
    xfadeIn: 2,         // clouds -> field crossfade
    fieldDay: 8,        // field, high sun
    dusk: 10,           // sun lowers -> golden hour -> blue hour -> first stars
    night: 10,          // milky way / galaxies
    xfadeOut: 2         // night -> clouds crossfade
  };
  var T0 = 0, T1 = TL.clouds, T2 = T1 + TL.xfadeIn, T3 = T2 + TL.fieldDay, T4 = T3 + TL.dusk,
      T5 = T4 + TL.night, CYCLE = T5 + TL.xfadeOut; // 40 s, a multiple of the 10 s overlay loop
  var SCENES = { 'clouds': 4, 'field-day': 13, 'golden': 22.6, 'sunset': 24.2, 'blue-hour': 26.3, 'night': 30, 'galaxies': 34 };
  var OVERLAY_T = 10;

  var qs = new URLSearchParams(location.search);
  var startT = qs.has('scene') && SCENES.hasOwnProperty(qs.get('scene')) ? SCENES[qs.get('scene')]
             : (qs.has('t') ? (parseFloat(qs.get('t')) || 0) : 0);
  var freeze = qs.get('freeze') === '1';
  var forcedQ = qs.has('q') ? Math.max(0.25, Math.min(1, parseFloat(qs.get('q')) || 0.75)) : 0;

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function smooth(a, b, x) { x = clamp((x - a) / (b - a), 0, 1); return x * x * (3 - 2 * x); }
  function ease(x) { x = clamp(x, 0, 1); return x * x * x * (x * (6 * x - 15) + 10); }
  function kf(t, keys) {
    for (var i = 0; i < keys.length - 1; i++) {
      var a = keys[i], b = keys[i + 1];
      if (t >= a[0] && t <= b[0]) return b[0] === a[0] ? b[1] : a[1] + (b[1] - a[1]) * ease((t - a[0]) / (b[0] - a[0]));
    }
    return keys[keys.length - 1][1];
  }

  // ------------------------------------------------------------------ overlay keyframes (port of overlay_state)
  function overlayState(t) {
    var T = OVERLAY_T;
    var h1 = 0.103;
    var h2 = kf(t, [[0, .180], [2.6, .180], [3.8, .277], [7.4, .277], [8.6, .180], [T, .180]]);
    var h3 = kf(t, [[0, .732], [5.0, .732], [6.0, .712], [9.0, .712], [9.9, .732], [T, .732]]);
    var h4 = 0.798;
    var v1 = kf(t, [[0, .087], [1.2, .087], [2.4, .256], [6.2, .256], [7.6, .087], [T, .087]]);
    var v2 = kf(t, [[0, .537], [3.0, .537], [4.2, .371], [8.0, .371], [9.2, .537], [T, .537]]);
    var v3 = 0.605, v4 = 0.817;
    var v5 = kf(t, [[0, .898], [4.4, .898], [5.6, .935], [8.8, .935], [9.8, .898], [T, .898]]);
    var v6 = kf(t, [[0, .710], [1.5, .710], [2.5, .680], [5.5, .680], [6.5, .710], [T, .710]]);
    var cx = kf(t, [[0, .500], [3.5, .490], [7.0, .510], [T, .500]]);
    var cy = kf(t, [[0, .497], [5.0, .507], [T, .497]]);
    var lines = [
      ['h', h1, 0, 1, 1], ['h', h2, 0, 1, 1], ['h', h3, 0, 1, 1], ['h', h4, 0, 1, 1],
      ['v', v1, 0, 1, 1], ['v', v3, h2, h3, 1], ['v', v4, 0, 1, 1],
      ['v', v5, 0, 1, kf(t, [[0, 1], [4.4, 1], [5.2, 0], [9.2, 0], [9.9, 1], [T, 1]])],
      ['v', v2, h1, h2, 1], ['v', v2, h3, 1, 1],
      ['v', v6, h1, h2, kf(t, [[0, 1], [5.5, 1], [6.3, 0], [9.0, 0], [9.8, 1], [T, 1]])]
    ];
    // x0,x1,y0,y1, dx,dy,zoom,boost(0..255), alpha
    var panels = [
      [v1, 1.0, h1, h2, .05, -.04, 1.10, 5, 1.0],
      [0.0, v1, h1, h2, -.02, .62, 1.0, 16, kf(t, [[0, 1], [1.0, 1], [1.6, 0], [7.6, 0], [8.4, 1], [T, 1]])],
      [v1, v2, h3, h4, 0.0, -.26, 1.30, 2, 1.0],
      [v3, v4, h2, h3, .03, .22, 1.0, 48, 1.0],                       // outside_circle
      [v1, v1 + .075, h4, h4 + .13, .02, -.30, 1.0, -10, kf(t, [[0, 0], [4.8, 0], [5.4, 1], [8.0, 1], [8.6, 0], [T, 0]])],
      [v4, v5, 0.0, h1, 0.0, .80, 1.0, 40, kf(t, [[0, 0], [2.0, 0], [2.6, 1], [6.6, 1], [7.2, 0], [T, 0]])]
    ];
    return { lines: lines, panels: panels, circle: [cx, cy, 0.48] };
  }

  // ------------------------------------------------------------------ scene parameters over the cycle
  function sceneParams(t) {
    var sunDeg;
    if (t < T3) sunDeg = 34;
    else if (t < T3 + 6) sunDeg = 34 + (1.5 - 34) * ease((t - T3) / 6);          // -> golden hour
    else if (t < T4) sunDeg = 1.5 + (-15 - 1.5) * ease((t - T3 - 6) / (TL.dusk - 6)); // -> blue hour -> night
    else sunDeg = -15 + (-19 + 15) * ease((t - T4) / 4);
    var stars = smooth(-3.0, -11.0, sunDeg);
    var milky = smooth(-8.0, -17.5, sunDeg) * (0.65 + 0.35 * smooth(T4, T4 + 5, t));
    var opacity = t < T1 ? 0 : t < T2 ? ease((t - T1) / TL.xfadeIn) : t < T5 ? 1 : 1 - ease((t - T5) / TL.xfadeOut);
    return { sunElev: sunDeg * Math.PI / 180, stars: stars, milky: milky, opacity: opacity };
  }

  // ------------------------------------------------------------------ shaders
  var VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';

  // Sky LUT: single-scattering Rayleigh + Mie (after Nishita / O'Neil), parametrised by
  // (azimuth relative to sun, sqrt(elevation)). Stored Reinhard-compressed in RGBA8.
  var FS_SKY = [
    'precision highp float;',
    'uniform vec2 uSize; uniform float uSunElev;',
    'const float PI=3.14159265;',
    'vec2 rsi(vec3 r0, vec3 rd, float sr){float a=dot(rd,rd);float b=2.0*dot(rd,r0);float c=dot(r0,r0)-sr*sr;float d=b*b-4.0*a*c;',
    ' if(d<0.0) return vec2(1e5,-1e5);return vec2((-b-sqrt(d))/(2.0*a),(-b+sqrt(d))/(2.0*a));}',
    'vec3 atmo(vec3 r, vec3 pSun){',
    ' vec3 r0=vec3(0.0,6372e3,0.0); float rP=6371e3, rA=6471e3; vec3 kR=vec3(5.5e-6,13.0e-6,22.4e-6); float kM=21e-6; float shR=8e3, shM=1.2e3; float g=0.76;',
    ' vec2 p=rsi(r0,r,rA); if(p.x>p.y) return vec3(0.0); p.y=min(p.y,rsi(r0,r,rP).x);',
    ' float iS=(p.y-p.x)/16.0; float iT=0.0; vec3 tR=vec3(0.0), tM=vec3(0.0); float oR=0.0, oM=0.0;',
    ' float mu=dot(r,pSun); float mumu=mu*mu; float gg=g*g;',
    ' float pR=3.0/(16.0*PI)*(1.0+mumu); float pM=3.0/(8.0*PI)*((1.0-gg)*(mumu+1.0))/(pow(1.0+gg-2.0*mu*g,1.5)*(2.0+gg));',
    ' for(int i=0;i<16;i++){ vec3 iP=r0+r*(iT+iS*0.5); float iH=length(iP)-rP; float odR=exp(-iH/shR)*iS; float odM=exp(-iH/shM)*iS; oR+=odR; oM+=odM;',
    '  float jS=rsi(iP,pSun,rA).y/8.0; float jT=0.0; float jR=0.0, jM=0.0; float shadow=1.0;',
    '  for(int j=0;j<8;j++){ vec3 jP=iP+pSun*(jT+jS*0.5); float jH=length(jP)-rP; if(jH<0.0){shadow=0.0;} jR+=exp(-jH/shR)*jS; jM+=exp(-jH/shM)*jS; jT+=jS; }',
    '  vec3 att=exp(-(kM*(oM+jM)+kR*(oR+jR))); tR+=odR*att*shadow; tM+=odM*att*shadow; iT+=iS; }',
    ' return 22.0*(pR*kR*tR+pM*kM*tM);}',
    'void main(){ vec2 uv=gl_FragCoord.xy/uSize; float az=(uv.x*2.0-1.0)*PI; float el=uv.y*uv.y*0.5*PI;',
    ' vec3 d=vec3(sin(az)*cos(el),sin(el),cos(az)*cos(el)); vec3 s=vec3(0.0,sin(uSunElev),cos(uSunElev));',
    ' vec3 c=atmo(d,s); gl_FragColor=vec4(c/(1.0+c),1.0);}'
  ].join('\n');

  var FS_MAIN = [
    'precision highp float;',
    'uniform vec2 uRes; uniform vec4 uCover; uniform float uTime; uniform float uSunElev; uniform float uStars; uniform float uMilky;',
    'uniform sampler2D uSky; uniform vec4 uPA[6]; uniform vec4 uPB[6]; uniform float uPAl[6]; uniform vec3 uCirc;',
    'const float PI=3.14159265; const float HZ=0.385; const float F=1.25; const float SUNX=0.47;',
    // ---- noise
    'float h12(vec2 p){vec3 p3=fract(vec3(p.xyx)*0.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}',
    'vec2 h22(vec2 p){vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.xx+p3.yz)*p3.zy);}',
    'float vn(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.0-2.0*f);',
    ' return mix(mix(h12(i),h12(i+vec2(1,0)),u.x),mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),u.x),u.y);}',
    'float fbm(vec2 p){float s=0.0,a=0.5;mat2 m=mat2(1.6,1.2,-1.2,1.6);for(int i=0;i<5;i++){s+=a*vn(p);p=m*p;a*=0.5;}return s;}',
    'float fbm3(vec2 p){float s=0.0,a=0.5;mat2 m=mat2(1.6,1.2,-1.2,1.6);for(int i=0;i<3;i++){s+=a*vn(p);p=m*p;a*=0.5;}return s;}',
    // ---- sky helpers
    'vec3 skyLut(vec3 d, vec3 sd){ float el=asin(clamp(d.y,0.0,1.0)); float az=atan(d.x,d.z)-atan(sd.x,sd.z);',
    ' az=mod(az+PI,2.0*PI)-PI; vec2 uv=vec2(az/(2.0*PI)+0.5, sqrt(el/(0.5*PI))); vec3 c=texture2D(uSky,uv).rgb; c=min(c,vec3(0.985)); return c/(1.0-c);}',
    'vec3 sunCol(float e){ float deg=max(e*57.2958,-1.0); float m=1.0/(sin(max(e,0.0))+0.15*pow(max(deg+3.885,0.01),-1.253)); return exp(-vec3(0.11,0.29,0.62)*min(m,38.0)*0.6);}',
    'vec3 rotY(vec3 v,float a){float c=cos(a),s=sin(a);return vec3(c*v.x+s*v.z,v.y,-s*v.x+c*v.z);}',
    'vec3 rotX(vec3 v,float a){float c=cos(a),s=sin(a);return vec3(v.x,c*v.y-s*v.z,s*v.y+c*v.z);}',
    // ---- stars + milky way
    'vec3 starLayer(vec2 q, float sc, float dens, float tw){ q*=sc; vec2 id=floor(q); vec2 f=fract(q); vec3 acc=vec3(0.0);',
    ' for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 o=vec2(float(i),float(j)); vec2 cid=id+o; float r=h12(cid*1.37+sc);',
    '  if(r>dens) continue; vec2 pos=o+h22(cid+sc)-f; float d=length(pos)*sc*0.012; float b=pow(h12(cid*2.11+7.0),9.0)*2.2+0.05;',
    '  float temp=h12(cid*3.3+1.0); vec3 c=mix(vec3(0.62,0.75,1.0),vec3(1.0,0.84,0.62),temp);',
    '  float twk=0.72+0.28*sin(tw*(2.0+5.0*h12(cid+3.1))+6.28*r); acc+=c*b*twk*(exp(-d*d*18000.0)+0.06*exp(-d*d*900.0)); }',
    ' return acc; }',
    'vec3 night(vec3 d){ vec3 sd=rotX(rotY(d,0.004*uTime),-0.35);',
    ' vec2 q=sd.xy/(1.0+sd.z+0.0001); vec3 col=vec3(0.0);',
    // milky way band: plane through origin with normal n
    ' vec3 n=normalize(vec3(-0.62,0.76,-0.18)); float b=dot(d,n); vec3 t1=normalize(cross(n,vec3(0.0,1.0,0.0))); vec3 t2=cross(n,t1);',
    ' float along=atan(dot(d,t1),dot(d,t2)); vec2 gc=vec2(along*4.5,b*7.5);',
    ' vec3 dC=normalize(vec3(-0.62,0.06,1.0)); float cdist=length(d-dC); float core=exp(-cdist*cdist*7.0); float w=0.12+0.09*core; float band=exp(-b*b/(w*w));',
    ' float cl=fbm(gc*1.3+vec2(3.1,1.7)+0.6*vec2(fbm3(gc*2.0),fbm3(gc*2.0+4.0))); float cl2=fbm(gc*4.3-vec2(1.2,0.4)); float grain=fbm(gc*14.0);',
    ' float glow=band*(0.06+1.4*cl*cl*cl)*(0.45+1.0*core)*(0.55+0.9*grain);',
    ' float rb=b+0.010-0.04*(fbm3(gc*2.0)-0.5); float rift=exp(-rb*rb/0.0030)*smoothstep(0.30,0.80,fbm(gc*3.1+7.0))*0.75;',
    ' float dust=smoothstep(0.42,0.78,fbm(gc*5.5+2.0))*band;',
    ' glow*=max(0.0,1.0-1.0*rift-0.65*dust);',
    ' vec3 mwc=mix(vec3(0.55,0.66,1.0),vec3(1.0,0.80,0.58),clamp(core*1.1+0.2*cl2-0.1,0.0,1.0));',
    ' col+=mwc*min(glow,1.2)*(0.30+0.55*core)*uMilky;',
    // nebulae
    ' float neb=fbm(gc*2.4+vec2(fbm3(gc*1.5),fbm3(gc*1.5+5.0))*2.5);',
    ' col+=vec3(1.0,0.40,0.55)*smoothstep(0.66,0.95,neb)*band*(0.2+core)*0.07*uMilky;',
    ' col+=vec3(0.30,0.70,0.85)*smoothstep(0.65,0.92,fbm(gc*1.9-3.0))*exp(-b*b/0.05)*0.035*uMilky;',
    // dense micro stars in band + general stars
    ' col+=starLayer(q,700.0,0.80,uTime)*(0.12+band*3.0*(0.4+cl))*uStars*0.55; col+=starLayer(q,1100.0,0.85,uTime*0.6)*band*2.0*cl*uMilky*0.5;',
    ' col+=starLayer(q,170.0,0.55,uTime*1.3)*uStars*1.2;',
    ' col+=starLayer(q,60.0,0.35,uTime*0.8)*uStars*1.3;',
    // a distant spiral galaxy
    ' vec2 gp=q-vec2(-0.30,0.30); gp=mat2(0.82,0.57,-0.57,0.82)*gp; gp.y*=3.2; float gr=length(gp);',
    ' col+=vec3(0.95,0.88,1.0)*(exp(-gr*gr*9000.0)*0.9+exp(-gr*gr*900.0)*0.18*(0.7+0.3*sin(atan(gp.y,gp.x)*2.0-gr*60.0)))*uMilky;',
    ' return col; }',
    // ---- clouds (planar layer, sunlit)
    'vec4 clouds(vec3 d, vec3 sd, vec3 sc, vec3 amb, float t){ if(d.y<0.004) return vec4(0.0);',
    ' vec2 cp=d.xz/d.y*0.9+vec2(t*0.012,0.0); float n=fbm(cp*1.4+vec2(0.0,fbm3(cp*0.7)*0.8)); float cov=smoothstep(0.52,0.78,n);',
    ' float thin=smoothstep(0.55,0.95,fbm(vec2(cp.x*0.6,cp.y*3.5)+3.0))*0.45; cov=max(cov,thin*smoothstep(0.15,0.5,d.y));',
    ' float fade=smoothstep(0.004,0.07,d.y); float shade=fbm3(cp*3.0+1.7);',
    ' float fw=pow(max(dot(d,sd),0.0),6.0); vec3 lit=sc*(0.55+0.45*shade)*(1.0+1.8*fw)+amb*0.6;',
    ' return vec4(lit,cov*fade*(1.0-uStars*0.85)); }',
    // ---- field ground plane
    'vec3 fieldPlane(vec2 p, vec3 sd, vec3 sc, vec3 amb, vec3 hzc, float t, out float zOut){',
    ' float z=0.11*F/max(HZ-p.y,1e-4); zOut=z; float X=p.x*z/F;',
    ' vec2 w=vec2(X,z); float var=fbm(w*0.35); vec3 alb=mix(vec3(0.62,0.42,0.16),vec3(0.95,0.76,0.40),var);',
    ' float gust=fbm3(w*0.12-vec2(0.0,t*0.22)); float wave=sin(z*1.15+X*0.35-t*1.5+gust*5.0);',
    ' float sheen=smoothstep(0.1,1.0,wave)*0.45; float trough=smoothstep(-0.2,-1.0,wave)*0.25;',
    ' float det=fbm(vec2(X*6.0,z*1.2+t*0.05)); float stalks=fbm3(vec2(X*14.0,z*3.0))*(1.0-smoothstep(0.8,3.0,z))*0.4;',
    ' float sunUp=max(sd.y,0.0); vec3 vdir=normalize(vec3(p.x,0.0,F)); float back=pow(max(dot(vdir,normalize(vec3(sd.x,0.0,sd.z))),0.0),3.0);',
    ' vec3 c=alb*(sc*(0.35+0.9*sunUp)*(1.0+sheen*0.9-trough)+amb*0.55)*(0.6+0.5*det)*(1.0-0.45*stalks);',
    ' c+=sc*back*(1.0-sunUp)*(0.55+0.6*sheen)*alb;',
    ' float fog=1.0-exp(-z*0.028); c=mix(c,hzc,fog*0.70);',
    ' return c; }',
    // ---- foreground wheat ears (screen space layers)
    'vec4 wheatLayer(vec2 p, float L, vec3 sc, vec3 amb, float back, float t, float px){',
    ' float s=0.15*pow(1.75,L); float cw=0.0105*s; float tipY=HZ+0.006-0.055*L-0.03*L*L*0.12;',
    // coherent wind: the whole layer leans with a travelling gust wave (no per-cell clipping)
    ' float wv=0.0; float lean=0.0;',
    ' float blur=L>3.5?0.0042*s*(L-3.2):(L>2.5?0.0012*s:px*1.2);',
    ' vec4 acc=vec4(0.0);',
    ' for(int k=-2;k<=2;k++){',
    '  float c=floor((p.x)/cw)+float(k); vec2 r=h22(vec2(c,L*17.0+3.0)); float r3=h12(vec2(c*1.7,L+9.0)); if(r3<(L>2.5?0.50:0.22)) continue;',
    '  float ty=tipY+(r.y-0.5)*0.16*s+0.05*s*(fbm3(vec2(c*0.13,L))-0.5); float yb=ty-p.y; if(yb<-0.08*s) continue;',
    '  float x0=(c+0.5+0.95*(r.x-0.5))*cw; wv=fbm3(vec2(x0*1.6/s-t*0.35,L*2.0)); lean=((wv-0.45)*0.018+0.004*sin(t*1.3+x0*4.0/s+r3*6.0))*s;',
    '  float dep=clamp(yb/(0.30*s),0.0,1.0); float xr=x0+lean*(1.0-dep)*(1.0-dep);',
    '  float dx=p.x-xr; float eL=(0.06+0.03*r.y)*s; float tilt=(r3-0.6)*0.6;',
    '  float ek=clamp(yb/eL,0.0,1.0); float exx=dx+ek*ek*tilt*eL*0.5;',
    '  float ew=0.0052*s*pow(max(sin(PI*min(ek*1.05+0.04,0.999)),0.0),0.6)*(0.9+0.1*sin(ek*PI*10.0+r.x*6.0));',
    '  float ear=(1.0-smoothstep(ew-blur,ew+blur,abs(exx)))*smoothstep(-blur,blur,yb)*(1.0-smoothstep(eL-blur,eL+blur,yb));',
    '  float sw=0.0008*s+blur*0.5; float stem=(1.0-smoothstep(sw*0.5,sw,abs(dx)))*smoothstep(eL*0.9,eL*1.1,yb)*step(2.5,L)*0.85;',
    '  float awn=0.0; for(int q=0;q<3;q++){ float fq=float(q); float ay=ty-eL*(0.12+0.28*fq); float ax=x0+lean*pow(1.0-clamp((ty-ay)/(0.30*s),0.0,1.0),2.0)+(fq-1.0)*0.0012*s;',
    '   float ang=(fq-1.0)*0.15+tilt*0.5; vec2 dir=normalize(vec2(sin(ang),1.0)); float len=0.05*s; vec2 rel=p-vec2(ax,ay); float tt=dot(rel,dir);',
    '   float dd=length(rel-dir*clamp(tt,0.0,len)); float aw=0.00032*s+blur*0.5;',
    '   awn=max(awn,(1.0-smoothstep(aw*0.3,aw,dd))*smoothstep(len,len*0.4,tt)*step(0.0,tt)*0.6); }',
    '  float a=max(max(stem,ear),awn); if(a<=0.001) continue;',
    '  float edge=ear>0.0?clamp(abs(exx)/max(ew,1e-5),0.0,1.0):1.0;',
    '  vec3 alb=mix(vec3(0.66,0.47,0.20),vec3(0.93,0.76,0.44),r.y);',
    '  float ao=mix(0.30,1.0,smoothstep(0.40*s,0.0,yb));',
    '  vec3 col=alb*(sc*(0.5+0.55*(1.0-edge))+amb*0.8)*ao;',
    '  col+=sc*back*(0.85*edge*edge*ear+awn*2.0+stem*0.2)*vec3(1.0,0.86,0.62);',
    '  acc.rgb=mix(acc.rgb,col,a*(1.0-acc.a)); acc.a+=a*(1.0-acc.a); }',
    ' return acc; }',
    // ---- full scene at frame point p (p.x in [-0.889,0.889], p.y in [0,1] bottom-up)
    'vec3 scene(vec2 p, float px){',
    ' vec3 sd=vec3(0.0,sin(uSunElev),cos(uSunElev)); sd=normalize(vec3(SUNX*cos(uSunElev),sin(uSunElev),F*cos(uSunElev)));',
    ' vec3 sc=sunCol(uSunElev)*smoothstep(-0.10,0.02,uSunElev);',
    ' float dayAmt=smoothstep(-0.12,0.15,uSunElev);',
    ' vec3 zen=skyLut(vec3(0.0,1.0,0.0),sd); vec3 amb=zen*1.2+vec3(0.006,0.008,0.016)+vec3(0.010,0.012,0.022)*uMilky;',
    ' vec3 hzc=skyLut(normalize(vec3(p.x,0.002,F)),sd)+vec3(0.003,0.004,0.009)+vec3(0.05,0.06,0.09)*uStars*0.25;',
    ' float back=1.0-smoothstep(0.0,0.6,uSunElev);',
    ' vec3 col;',
    ' if(p.y>=HZ){',
    '  vec3 d=normalize(vec3(p.x,p.y-HZ,F)); col=skyLut(d,sd);',
    '  col+=vec3(0.0012,0.0022,0.0065)*(1.0-dayAmt)*(1.0+2.5*exp(-d.y*8.0));',          // night sky base + horizon airglow
    '  float mu=dot(d,sd); col+=sc*(smoothstep(0.99988,0.99995,mu)*28.0+pow(max(mu,0.0),900.0)*2.0+pow(max(mu,0.0),60.0)*0.25);',
    '  vec4 cl=clouds(d,sd,sc*1.6,amb,uTime); col=mix(col,cl.rgb,cl.a*0.9);',
    '  if(uStars>0.001){ col+=night(d)*smoothstep(0.0,0.06,d.y)*(1.0-cl.a*0.9); }',
    // distant tree line / hills
    '  float tl=HZ+0.0035+0.010*smoothstep(0.45,0.8,fbm3(vec2(p.x*9.0,1.0)))+0.003*fbm(vec2(p.x*40.0,2.0));',
    '  if(p.y<tl){ col=mix(hzc*0.55+vec3(0.02,0.025,0.02)*dayAmt, hzc, 0.55); }',
    ' } else {',
    '  float z; col=fieldPlane(p,sd,sc,amb,hzc,uTime,z);',
    ' }',
    // foreground wheat layers
    ' if(p.y<HZ+0.05){ for(int l=1;l<5;l++){ vec4 w=wheatLayer(p,float(l),sc,amb,back,uTime,px); col=mix(col,w.rgb,w.a); } }',
    // golden motes
    ' vec2 mq=p*vec2(22.0,22.0)+vec2(uTime*0.10,-uTime*0.05); vec2 mid=floor(mq); vec2 mf=fract(mq)-0.5;',
    ' float mr=h12(mid); vec2 mo=(h22(mid)-0.5)*0.7+0.12*vec2(sin(uTime*0.7+mr*6.0),cos(uTime*0.5+mr*5.0));',
    ' float md=length(mf-mo); float mtw=0.5+0.5*sin(uTime*(1.5+2.0*mr)+mr*20.0);',
    ' float mot=step(0.86,mr)*exp(-md*md*260.0)*mtw*smoothstep(HZ+0.25,HZ-0.1,p.y);',
    ' col+=(sc*1.3+vec3(1.0,0.75,0.35)*0.05*(1.0-dayAmt))*mot*0.55;',
    // sun bloom, rays & ghosts in screen space
    ' vec2 sp=vec2(SUNX*cos(uSunElev)/cos(uSunElev), HZ+tan(uSunElev)*F/ max(0.2,1.0)); sp=vec2(SUNX, HZ+tan(uSunElev)*F);',
    ' float sdist=length(p-sp); float vis=smoothstep(-0.08,0.03,uSunElev);',
    ' col+=sc*vis*(0.55*exp(-sdist*9.0)+0.16*exp(-sdist*2.6))*(1.0+0.6*back);',
    ' float ang=atan(p.y-sp.y,p.x-sp.x); float rays=fbm3(vec2(ang*7.0,uTime*0.05))*exp(-sdist*3.5)*0.22*back*vis;',
    ' col+=sc*rays;',
    ' for(int g=1;g<4;g++){ vec2 gpos=mix(sp,vec2(0.0,0.5),0.55*float(g)); float gd=length(p-gpos); col+=sc*vis*back*vec3(0.5,0.7,1.0)*0.035*exp(-gd*gd*260.0/float(g)); }',
    ' return col; }',
    'vec3 aces(vec3 x){return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0);}',
    'void main(){',
    ' vec2 fc=gl_FragCoord.xy; float vx=(fc.x-uCover.x)/uCover.z; float vy=1.0-(fc.y-uCover.y)/uCover.w; float px=1.0/uCover.w;',
    // panels (video coords, y from top)
    ' vec2 uvA=vec2(vx,vy); vec2 uvB=uvA; float m=0.0; float boost=0.0;',
    ' for(int i=0;i<6;i++){ vec4 A=uPA[i]; vec4 B=uPB[i]; float al=uPAl[i];',
    '  if(al>0.002 && vx>=A.x && vx<A.y && vy>=A.z && vy<A.w){ vec2 c=vec2(A.x+A.y,A.z+A.w)*0.5;',
    '   uvB=(uvA-c)/B.z+c+B.xy; boost=B.w/255.0; m=al;',
    '   if(i==3){ float dd=length(vec2((vx-uCirc.x)*16.0/9.0,vy-uCirc.y))-uCirc.z; m*=clamp(dd/(1.2/1080.0)+0.5,0.0,1.0);} } }',
    ' vec2 pA=vec2((uvA.x-0.5)*16.0/9.0,1.0-uvA.y); vec2 pB=vec2((uvB.x-0.5)*16.0/9.0,1.0-uvB.y);',
    ' float expo=mix(1.15,2.1,smoothstep(0.05,-0.25,uSunElev));',
    ' vec3 c;',
    ' if(m<=0.001){ c=aces(scene(pA,px)*expo); }',
    ' else if(m>=0.999){ c=aces(scene(pB,px)*expo*(1.0+boost*1.4)); }',
    ' else { c=mix(aces(scene(pA,px)*expo),aces(scene(pB,px)*expo*(1.0+boost*1.4)),m); }',
    // dreamy grade + text scrim + grain
    ' c=pow(max(c,vec3(0.0)),vec3(1.0/2.2)); float lum=dot(c,vec3(0.299,0.587,0.114)); c=mix(vec3(lum),c,1.18+0.22*smoothstep(0.2,0.5,uSunElev)); c=mix(c,c*c*(3.0-2.0*c),0.35); c+=vec3(0.006,0.004,0.012);',
    ' float scr=exp(-((vx-0.5)*1.7)*((vx-0.5)*1.7)*3.0-((vy-0.47)*3.0)*((vy-0.47)*3.0)); c*=1.0-scr*mix(0.30,0.42,smoothstep(-0.05,0.3,uSunElev));',
    ' c+=(h12(fc+fract(uTime)*91.7)-0.5)*0.018;',
    ' gl_FragColor=vec4(clamp(c,0.0,1.0),1.0);}'
  ].join('\n');

  // ------------------------------------------------------------------ setup
  var root = document.getElementById('cover');
  if (!root) return;
  var wrapper = root.querySelector('.video-wrapper') || root.querySelector('.cover__media');
  var video = root.querySelector('.cover__media video');
  var reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  var layer = document.createElement('div');
  layer.className = 'genie-scene';
  layer.setAttribute('aria-hidden', 'true');
  var glc = document.createElement('canvas'); glc.className = 'genie-scene__gl';
  var lnc = document.createElement('canvas'); lnc.className = 'genie-scene__lines';
  layer.appendChild(glc); layer.appendChild(lnc);
  wrapper.appendChild(layer);

  function showPoster() {
    var img = document.createElement('img');
    img.className = 'genie-scene__poster'; img.alt = ''; img.src = 'media/field-golden.jpg';
    layer.innerHTML = ''; layer.appendChild(img); layer.appendChild(lnc); layer.style.opacity = '1';
    if (video) { try { video.pause(); } catch (e) {} video.removeAttribute('autoplay'); }
    // static frame lines + circle (same geometry as the live overlay at t=0)
    function paint() {
      var r = layer.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
      lnc.width = Math.round(r.width * dpr); lnc.height = Math.round(r.height * dpr);
      var ctx = lnc.getContext('2d'), st = overlayState(0);
      var sc = Math.max(lnc.width / 1920, lnc.height / 1080), fw = 1920 * sc, fh = 1080 * sc, x0 = (lnc.width - fw) / 2, y0 = (lnc.height - fh) / 2;
      ctx.clearRect(0, 0, lnc.width, lnc.height); ctx.lineWidth = Math.max(1.1 * fh / 1080, 0.75);
      st.lines.forEach(function (L) {
        if (L[4] <= 0.002) return; ctx.strokeStyle = 'rgba(255,255,255,' + (0.8 * L[4]) + ')'; ctx.beginPath();
        if (L[0] === 'h') { ctx.moveTo(x0 + L[2] * fw, y0 + L[1] * fh); ctx.lineTo(x0 + L[3] * fw, y0 + L[1] * fh); }
        else { ctx.moveTo(x0 + L[1] * fw, y0 + L[2] * fh); ctx.lineTo(x0 + L[1] * fw, y0 + L[3] * fh); }
        ctx.stroke();
      });
      ctx.strokeStyle = 'rgba(255,255,255,0.68)'; ctx.beginPath(); ctx.arc(x0 + st.circle[0] * fw, y0 + st.circle[1] * fh, st.circle[2] * fh, 0, Math.PI * 2); ctx.stroke();
    }
    paint(); window.addEventListener('resize', paint);
  }

  var gl = null;
  if (!reduce) {
    try { gl = glc.getContext('webgl', { antialias: false, alpha: false, premultipliedAlpha: false, preserveDrawingBuffer: false, powerPreference: 'high-performance' }); } catch (e) { gl = null; }
  }
  if (!gl) { showPoster(); return; }

  function compile(type, src) {
    var s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) { var log = gl.getShaderInfoLog(s); gl.deleteShader(s); throw new Error(log); }
    return s;
  }
  function program(fs) {
    var p = gl.createProgram(); gl.attachShader(p, compile(gl.VERTEX_SHADER, VS)); gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    return p;
  }
  var pSky, pMain;
  try { pSky = program(FS_SKY); pMain = program(FS_MAIN); } catch (e) { window.__genieSceneError = String(e); showPoster(); return; }

  var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  var SKY_W = 128, SKY_H = 64;
  var skyTex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, skyTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SKY_W, SKY_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  var fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, skyTex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);

  function U(p, n) { return gl.getUniformLocation(p, n); }
  var uS = { size: U(pSky, 'uSize'), sun: U(pSky, 'uSunElev') };
  var uM = { res: U(pMain, 'uRes'), cover: U(pMain, 'uCover'), time: U(pMain, 'uTime'), sun: U(pMain, 'uSunElev'), stars: U(pMain, 'uStars'),
             milky: U(pMain, 'uMilky'), sky: U(pMain, 'uSky'), pa: U(pMain, 'uPA'), pb: U(pMain, 'uPB'), pal: U(pMain, 'uPAl'), circ: U(pMain, 'uCirc') };

  // ------------------------------------------------------------------ sizing + quality
  var mobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || (matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 820);
  var q = forcedQ || (mobile ? 0.5 : 0.75), qMin = 0.3, qMax = forcedQ || (mobile ? 0.6 : 0.85);
  var W = 0, H = 0, LW = 0, LH = 0, ldpr = 1;
  function resize() {
    var r = layer.getBoundingClientRect(); var cw = Math.max(1, r.width), ch = Math.max(1, r.height);
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var nw = Math.round(cw * Math.min(dpr, 1.5) * q), nh = Math.round(ch * Math.min(dpr, 1.5) * q);
    if (nw !== W || nh !== H) { W = glc.width = nw; H = glc.height = nh; }
    ldpr = dpr; var lw = Math.round(cw * dpr), lh = Math.round(ch * dpr);
    if (lw !== LW || lh !== LH) { LW = lnc.width = lw; LH = lnc.height = lh; }
  }
  function cover(w, h) { var s = Math.max(w / 1920, h / 1080); var fw = 1920 * s, fh = 1080 * s; return [(w - fw) / 2, (h - fh) / 2, fw, fh]; }

  // ------------------------------------------------------------------ draw
  var lastSun = 1e9;
  var PA = new Float32Array(24), PB = new Float32Array(24), PAL = new Float32Array(6);
  function drawGL(t, P, ot) {
    if (Math.abs(P.sunElev - lastSun) > 0.0008) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, SKY_W, SKY_H); gl.useProgram(pSky);
      gl.uniform2f(uS.size, SKY_W, SKY_H); gl.uniform1f(uS.sun, P.sunElev); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); lastSun = P.sunElev;
    }
    var st = overlayState(ot);
    for (var i = 0; i < 6; i++) {
      var p = st.panels[i];
      PA[i * 4] = p[0]; PA[i * 4 + 1] = p[1]; PA[i * 4 + 2] = p[2]; PA[i * 4 + 3] = p[3];
      PB[i * 4] = p[4]; PB[i * 4 + 1] = p[5]; PB[i * 4 + 2] = p[6]; PB[i * 4 + 3] = p[7]; PAL[i] = p[8];
    }
    var cv = cover(W, H);
    gl.viewport(0, 0, W, H); gl.useProgram(pMain);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, skyTex); gl.uniform1i(uM.sky, 0);
    gl.uniform2f(uM.res, W, H); gl.uniform4f(uM.cover, cv[0], cv[1], cv[2], cv[3]);
    gl.uniform1f(uM.time, t); gl.uniform1f(uM.sun, P.sunElev); gl.uniform1f(uM.stars, P.stars); gl.uniform1f(uM.milky, P.milky);
    gl.uniform4fv(uM.pa, PA); gl.uniform4fv(uM.pb, PB); gl.uniform1fv(uM.pal, PAL);
    gl.uniform3f(uM.circ, st.circle[0], st.circle[1], st.circle[2]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return st;
  }
  var lctx = lnc.getContext('2d');
  function drawLines(st) {
    var cv = cover(LW, LH), x0 = cv[0], y0 = cv[1], fw = cv[2], fh = cv[3];
    lctx.clearRect(0, 0, LW, LH);
    var lw = 1.1 * fh / 1080;  // same physical width as the 1px lines in the 1920x1080 video
    lctx.lineWidth = Math.max(lw, 0.75);
    for (var i = 0; i < st.lines.length; i++) {
      var L = st.lines[i]; if (L[4] <= 0.002) continue;
      lctx.strokeStyle = 'rgba(255,255,255,' + (0.80 * L[4]).toFixed(3) + ')';
      lctx.beginPath();
      if (L[0] === 'h') { var y = y0 + L[1] * fh; lctx.moveTo(x0 + L[2] * fw, y); lctx.lineTo(x0 + L[3] * fw, y); }
      else { var x = x0 + L[1] * fw; lctx.moveTo(x, y0 + L[2] * fh); lctx.lineTo(x, y0 + L[3] * fh); }
      lctx.stroke();
    }
    lctx.strokeStyle = 'rgba(255,255,255,0.68)';
    lctx.beginPath(); lctx.arc(x0 + st.circle[0] * fw, y0 + st.circle[1] * fh, st.circle[2] * fh, 0, Math.PI * 2); lctx.stroke();
  }

  // ------------------------------------------------------------------ clock + loop
  var epoch = performance.now() - startT * 1000;
  var visible = true, raf = 0, frames = [];
  window.__genieScene = { fps: function () { return frames.length > 1 ? (frames.length - 1) * 1000 / (frames[frames.length - 1] - frames[0]) : 0; },
                          quality: function () { return q; }, renderer: function () { var e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; },
                          cycle: CYCLE, scenes: SCENES, timeline: TL,
                          snapshot: function (tt) { var P = sceneParams(tt); resize(); drawGL(tt, P, (tt + ovOff) % OVERLAY_T); return glc.toDataURL('image/jpeg', 0.86); } };
  if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { visible = es[0].isIntersecting; }).observe(layer);

  // Overlay clock = cycle clock + offset. While the clouds video plays, the offset is re-anchored to the
  // video's own currentTime, so the drawn lines coincide with the lines baked into hero.mp4 during crossfades.
  var ovOff = 0, seekedForReturn = false;
  function videoReady() { return video && video.readyState >= 2 && !video.seeking && isFinite(video.duration) && video.duration > 0; }
  function playVideo() { if (!video || freeze) return; if (video.paused) { var pr = video.play(); if (pr && pr.catch) pr.catch(function () {}); } }
  var slow = 0, fast = 0, lastNow = 0;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!visible || document.hidden) { lastNow = 0; return; }
    var t = freeze ? startT : (now - epoch) / 1000;
    var ct = ((t % CYCLE) + CYCLE) % CYCLE;
    var P = sceneParams(ct);
    var inClouds = ct < T2 || ct > T5;
    if (inClouds) {
      playVideo();
      if (videoReady() && !video.paused) ovOff = ((video.currentTime - ct) % OVERLAY_T + OVERLAY_T) % OVERLAY_T;
      if (freeze && videoReady()) { try { if (Math.abs(video.currentTime - ((ct + ovOff) % OVERLAY_T)) > 0.05) video.currentTime = (ct + ovOff) % OVERLAY_T; video.pause(); } catch (e) {} }
      seekedForReturn = false;
    } else {
      if (video && !video.paused && ct > T2 + 0.5 && ct < T5 - 1.5) { try { video.pause(); } catch (e) {} }
      if (!seekedForReturn && ct >= T5 - 1.5 && videoReady()) {   // pre-seek so the video resumes exactly where the overlay is
        try { video.currentTime = (T5 + ovOff) % OVERLAY_T; } catch (e) {}
        seekedForReturn = true;
      }
      if (ct >= T5 - 0.05) playVideo();
    }
    var ot = ((ct + ovOff) % OVERLAY_T + OVERLAY_T) % OVERLAY_T;
    layer.style.opacity = P.opacity.toFixed(3);
    if (P.opacity > 0.001) {
      resize();
      var st = drawGL(t, P, ot);
      drawLines(st);
    }
    // fps + adaptive resolution
    frames.push(now); if (frames.length > 120) frames.shift();
    if (lastNow && !forcedQ && P.opacity > 0.001) {
      var dt = now - lastNow;
      if (dt > 22) { slow++; fast = 0; } else if (dt < 14) { fast++; slow = 0; } else { slow = fast = 0; }
      if (slow > 20 && q > qMin) { q = Math.max(qMin, q - 0.08); slow = 0; }
      if (fast > 120 && q < qMax) { q = Math.min(qMax, q + 0.05); fast = 0; }
    }
    lastNow = now;
  }
  raf = requestAnimationFrame(frame);
})();
