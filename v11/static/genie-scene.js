/* Genie hero (v6): ONE continuous shot.
 * A single photographed wheat field (keyed from its sky, alpha in a second JPEG) stays fixed in front.
 * Behind it, ONE sky dome rotates: the sun arcs across and sets, a physically based Rayleigh/Mie sky
 * (computed into a small LUT each frame the sun moves) carries day -> golden hour -> sunset -> blue hour;
 * photo cloud texture rides the dome; a photographed Milky Way star field is mapped onto the dome and
 * wheels about a celestial pole below the horizon. Starlight vs scattered light is purely a function of
 * sun elevation, so nothing ever dissolves between photographs. The same field is relit continuously from
 * the sky (key, rim on awns when backlit, exposure, cool moonless night).
 * Visual picker (top-right of the hero): Rotating sky (default) | Golden hour | Sunset | Night | Clouds (v3 video).
 * Query params: ?scene=rotating|golden|sunset|night|clouds  ?t=<sec into the cycle>  &freeze=1  &q=<0.25..1>
 */
(function () {
  'use strict';

  // ------------------------------------------------------------------ cycle (tune here)
  var CYCLE = 60;                        // seconds per full day/night loop
  // sun elevation (deg) keyed over the cycle: a smooth periodic curve, so t=0 and t=CYCLE are identical
  // v8: physical sky. Observer at LAT 32N (Israel), camera facing due WEST (+z = west, +x = north = right, y = up).
  // One celestial rotation (hour angle) moves the sun, the stars and the Milky Way together about the celestial pole,
  // which sits 32 deg above the NORTH horizon (off-frame right). Sun declination +12 deg (late April / mid August).
  var LAT = 32 * Math.PI / 180, SUN_DEC = 12 * Math.PI / 180;
  var PRESET_ALT = { golden: 6, sunset: 0.4, night: -38 };   // preset moments, solved on the setting branch below
  var PRESETS = {};
  var OVERLAY_T = 10;
  var STORE_KEY = 'genie-hero-visual';

  var qs = new URLSearchParams(location.search);
  var freeze = qs.get('freeze') === '1';
  var clean = qs.get('clean') === '1';
  var calm = qs.get('calm') === '1';     // verification: freeze wind/motes (star-trail captures)   // render without the frame overlay (used to bake the poster)
  // ------------------------------------------------------------------ star twinkle / scintillation (tune here, or via URL)
  //  ratio        fraction of stars that twinkle (the rest are steady)                  ?twRatio=0.25
  //  intensity    twinkle depth (0..1); overhead gets ~45% of it, the horizon 100%       ?twInt=0.6
  //  speed        twinkle rate multiplier                                               ?twSpeed=1
  //  colorRatio   fraction of TWINKLERS that also flash colours                          ?twColor=0.06
  //  colorDecay   P(N colours) ~ colorDecay^(N-1), N = 1..5 (0.5 -> ~52/26/13/6/3 %)    ?twDecay=0.5
  //  colorSpeed   colour switching rate multiplier (~7 switches/s at 1)                  ?twColSpeed=1
  //  colorStrength how far a flash shifts the star's hue (subtle, 0..1)                   ?twColStr=0.35
  var TWINKLE = { ratio: 0.25, intensity: 0.6, speed: 1.0, colorRatio: 0.06, colorDecay: 0.5, colorSpeed: 1.0, colorStrength: 0.35 };
  [['twRatio', 'ratio'], ['twInt', 'intensity'], ['twSpeed', 'speed'], ['twColor', 'colorRatio'], ['twDecay', 'colorDecay'], ['twColSpeed', 'colorSpeed'], ['twColStr', 'colorStrength']]
    .forEach(function (m) { if (qs.has(m[0])) { var v = parseFloat(qs.get(m[0])); if (isFinite(v)) TWINKLE[m[1]] = Math.max(0, Math.min(m[1] === 'speed' || m[1] === 'colorSpeed' ? 5 : 1, v)); } });
  var twDebug = qs.get('twDebug') === '1';
  // Milky Way fine detail (0..2): micro-star field, dust filaments, high-res grain.  ?mwStars= ?mwFil= ?mwGrain=
  var MW_DETAIL = { stars: 1.0, filaments: 0.4, grain: 0.0, tile: 0.95 };   // filaments eased: the tile carries real lanes now   // grain off: the tile's high-pass read as brushed paper
  [['mwStars', 'stars'], ['mwFil', 'filaments'], ['mwGrain', 'grain'], ['mwTile', 'tile']].forEach(function (m) { if (qs.has(m[0])) { var v = parseFloat(qs.get(m[0])); if (isFinite(v)) MW_DETAIL[m[1]] = Math.max(0, Math.min(2, v)); } });   // verification: paint stars by twinkle category instead of rendering them
  var forcedQ = qs.has('q') ? Math.max(0.25, Math.min(1, parseFloat(qs.get('q')) || 1)) : 0;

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
  // celestial -> world: hour angle H (0 = due south / upper culmination, +90deg = due west), declination dec
  var EQX = [-Math.sin(LAT), Math.cos(LAT), 0], POLE = [Math.cos(LAT), Math.sin(LAT), 0];
  function celestial(H, dec) {
    var c = Math.cos(dec);
    return [c * Math.cos(H) * EQX[0] + Math.sin(dec) * POLE[0], c * Math.cos(H) * EQX[1] + Math.sin(dec) * POLE[1], c * Math.sin(H)];
  }
  function sunAltDeg(H) { return Math.asin(celestial(H, SUN_DEC)[1]) * 180 / Math.PI; }
  // time warp: the geometry is exact (one rigid rotation); only playback speed varies. Hour angle is keyed at chosen sun
  // altitudes and interpolated with a monotone periodic cubic (Fritsch-Butland), so H only ever increases (east->west) and the
  // loop seam is C1. Golden hour 8deg -> sunset gets 7.5 s (v10, was 14); the night is slow (<=0.1 deg of sky rotation per 60fps frame).
  function haAt(altDeg, rising) {
    var h = Math.acos((Math.sin(altDeg * Math.PI / 180) - Math.sin(SUN_DEC) * Math.sin(LAT)) / (Math.cos(SUN_DEC) * Math.cos(LAT)));
    return rising ? 2 * Math.PI - h : h;
  }
  var H0 = haAt(8, false);                                              // t=0: sun 8 deg above the western horizon
  var HK = [[0, H0], [7.5, haAt(0, false)], [12.5, haAt(-6, false)], [17, haAt(-18, false)], [45.5, haAt(-18, true)], [48.5, haAt(-6, true)], [51.5, haAt(0, true)], [CYCLE, H0 + 2 * Math.PI]];   // night rotation <= ~0.1 deg/frame
  var HN = HK.length - 1, HD = [], HM = [];
  for (var hi = 0; hi < HN; hi++) HD.push((HK[hi + 1][1] - HK[hi][1]) / (HK[hi + 1][0] - HK[hi][0]));
  for (hi = 0; hi <= HN; hi++) { var da = HD[(hi - 1 + HN) % HN], db = HD[hi % HN]; HM.push(da * db <= 0 ? 0 : 2 * da * db / (da + db)); }
  function hourAngleAt(t) {
    t = ((t % CYCLE) + CYCLE) % CYCLE;
    var i = 0; while (i < HN - 1 && t >= HK[i + 1][0]) i++;
    var t0 = HK[i][0], h0 = HK[i][1], t1 = HK[i + 1][0], h1 = HK[i + 1][1], hh = t1 - t0, u = (t - t0) / hh, u2 = u * u, u3 = u2 * u;
    return (2 * u3 - 3 * u2 + 1) * h0 + (u3 - 2 * u2 + u) * hh * HM[i] + (-2 * u3 + 3 * u2) * h1 + (u3 - u2) * hh * HM[i + 1];
  }
  function sunDegAt(t) { return sunAltDeg(hourAngleAt(t)); }
  // presets: first time (from t=0, i.e. on the setting branch) the sun reaches the given altitude
  Object.keys(PRESET_ALT).forEach(function (k) {
    for (var tt = 0; tt < CYCLE; tt += 0.01) { if (sunDegAt(tt) <= PRESET_ALT[k]) { PRESETS[k] = +tt.toFixed(2); return; } }
  });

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

  // ------------------------------------------------------------------ scene state at cycle time t
  // naked-eye limiting magnitude vs sun altitude (deg): brightest stars at ~0..-2 deg, civil-twilight stars by -6,
  // the faint field + Milky Way only toward astronomical darkness (-12..-18). Same curve in reverse at dawn.
  var MAGLIM = [[0, -2.2], [-1.5, -1.0], [-3, 0.6], [-4, 1.1], [-5, 2.0], [-6, 2.6], [-9, 3.9], [-12, 5.0], [-15, 5.9], [-18, 6.6]];
  function magLimit(deg) {
    if (deg >= MAGLIM[0][0]) return MAGLIM[0][1];
    for (var i = 0; i < MAGLIM.length - 1; i++) { var a = MAGLIM[i], b = MAGLIM[i + 1]; if (deg >= b[0]) return a[1] + (b[1] - a[1]) * (deg - a[0]) / (b[0] - a[0]); }
    return MAGLIM[MAGLIM.length - 1][1];
  }
  // Ken Burns zoom: v9 used 1.04+0.025*sin(2*pi*t/60), whose zoom RATE changes sign at t=15 -- mid-dusk -- adding a radial
  // in/out flip to every star. v10 confines the breathing to daytime (t=50..65) and holds it fixed while stars are up.
  function kenBurns(t) { var u = (((t - 50) % CYCLE) + CYCLE) % CYCLE; return u < 15 ? 1.04 + 0.025 * (0.5 - 0.5 * Math.cos(2 * Math.PI * u / 15)) : 1.04; }
  function sceneParams(t) {
    var H = hourAngleAt(t), sd = celestial(H, SUN_DEC);
    var e = Math.asin(sd[1]), deg = e * 180 / Math.PI;
    return {
      sunElev: e, sunAz: Math.atan2(sd[0], sd[2]),       // azimuth from the camera axis (west), + = toward north/right
      stars: smooth(-0.8, -1.6, deg), night: smooth(-6, -16, deg), magLim: magLimit(deg), mw: smooth(-12, -18, deg), dso: smooth(-13, -19, deg),
      dome: H                                           // sidereal angle shared by stars + Milky Way (rigid rotation)
    };
  }

  // ------------------------------------------------------------------ shaders
  var VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';

  // single-scattering Rayleigh + Mie sky LUT (from v4), (relative azimuth, sqrt(elevation))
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
    ' float mw=mix(1.0,0.10,smoothstep(0.02,0.20,uSunElev)); return 22.0*(pR*kR*tR+pM*kM*tM*mw);}',
    'void main(){ vec2 uv=gl_FragCoord.xy/uSize; float az=(uv.x*2.0-1.0)*PI; float el=uv.y*uv.y*0.5*PI;',
    ' vec3 d=vec3(sin(az)*cos(el),sin(el),cos(az)*cos(el)); vec3 s=vec3(0.0,sin(uSunElev),cos(uSunElev));',
    ' vec3 c=atmo(d,s); gl_FragColor=vec4(c/(1.0+c),1.0);}'
  ].join('\n');

  var FS_MAIN = [
    'precision highp float;',
    'uniform vec4 uCover; uniform float uTime; uniform float uSunElev; uniform float uSunAz; uniform float uStars; uniform float uNight; uniform float uDome; uniform float uZoom; uniform float uPan; uniform float uMagLim; uniform float uMW; uniform vec4 uTw; uniform vec4 uTwC; uniform float uTwDbg;',
    'uniform sampler2D uSky; uniform sampler2D uField; uniform sampler2D uAlpha; uniform sampler2D uStarsTex; uniform sampler2D uClouds; uniform sampler2D uDetail; uniform float uTexPx; uniform sampler2D uDso; uniform float uDsoOn; uniform float uDsoVis; uniform float uDsoK; uniform float uUiTop; uniform vec3 uMwD; uniform vec4 uTextBox; uniform sampler2D uMwTile; uniform float uMwTileOn; uniform float uMwT;',
    'uniform vec4 uPA[6]; uniform vec4 uPB[6]; uniform float uPAl[6]; uniform vec3 uCirc;',
    'const float PI=3.14159265; const float HZ=0.565; const float F=1.15;',
    'float h12(vec2 p){vec3 p3=fract(vec3(p.xyx)*0.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}',
    'vec2 h22(vec2 p){vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.xx+p3.yz)*p3.zy);}',
    'float vn(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.0-2.0*f);',
    ' return mix(mix(h12(i),h12(i+vec2(1,0)),u.x),mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),u.x),u.y);}',
    'float fbm3(vec2 p){float s=0.0,a=0.5;mat2 m=mat2(1.6,1.2,-1.2,1.6);for(int i=0;i<3;i++){s+=a*vn(p);p=m*p;a*=0.5;}return s;}',
    'vec3 rotX(vec3 v,float a){float c=cos(a),s=sin(a);return vec3(v.x,c*v.y-s*v.z,s*v.y+c*v.z);}',
    'vec3 rotY(vec3 v,float a){float c=cos(a),s=sin(a);return vec3(c*v.x+s*v.z,v.y,-s*v.x+c*v.z);}',
    'vec3 rotZ(vec3 v,float a){float c=cos(a),s=sin(a);return vec3(c*v.x-s*v.y,s*v.x+c*v.y,v.z);}',
    'vec3 sunDir(){ return normalize(vec3(sin(uSunAz)*cos(uSunElev), sin(uSunElev), cos(uSunAz)*cos(uSunElev))); }',
    'vec3 skyLut(vec3 d, vec3 sd){ float el=asin(clamp(d.y,0.0,1.0)); float az=atan(d.x,d.z)-atan(sd.x,sd.z);',
    ' az=mod(az+PI,2.0*PI)-PI; vec2 uv=vec2(az/(2.0*PI)+0.5, sqrt(el/(0.5*PI))); vec3 c=texture2D(uSky,uv).rgb; c=min(c,vec3(0.985)); return c/(1.0-c);}',
    'vec3 sunCol(float e){ float deg=max(e*57.2958,-1.0); float m=1.0/(sin(max(e,0.0))+0.15*pow(max(deg+3.885,0.01),-1.253)); return exp(-vec3(0.11,0.29,0.62)*min(m,38.0)*0.6);}',
    // sky dome: direction d (y up, z forward)
    'vec3 fromDisp(vec3 s){ vec3 a=pow(clamp(s,0.0,0.97),vec3(2.2)); vec3 A=2.43*a-2.51; vec3 B=0.59*a-0.03; vec3 C=0.14*a;',
    ' vec3 x=(-B-sqrt(max(B*B-4.0*A*C,0.0)))/(2.0*A); float ex=mix(1.0,2.2,smoothstep(0.05,-0.30,uSunElev)); return x/(1.05*ex); }',
    'vec3 tri(vec3 a,vec3 b,vec3 c,float p){ return p<0.7?mix(a,b,p/0.7):mix(b,c,(p-0.7)/0.3); }',
    // OKLab mixing for the sky gradient: interpolate L, chroma and (unwrapped) hue so blue->warm passes through a soft pink blush,
    // never through neutral grey; a small chroma floor mid-transition guarantees saturation.
    'vec3 toOK(vec3 s){ vec3 c=pow(clamp(s,0.0,1.0),vec3(2.2)); vec3 lms=vec3(dot(c,vec3(0.41222147,0.53633254,0.05144599)),dot(c,vec3(0.21190350,0.68069955,0.10739696)),dot(c,vec3(0.08830246,0.28171884,0.62997870)));',
    ' lms=pow(max(lms,vec3(0.0)),vec3(1.0/3.0)); return vec3(dot(lms,vec3(0.21045426,0.79361779,-0.00407205)),dot(lms,vec3(1.97799850,-2.42859221,0.45059371)),dot(lms,vec3(0.02590404,0.78277177,-0.80867577))); }',
    'vec3 fromOK(vec3 k){ vec3 l=vec3(k.x+0.39633778*k.y+0.21580376*k.z, k.x-0.10556135*k.y-0.06385417*k.z, k.x-0.08948418*k.y-1.29148555*k.z); l=l*l*l;',
    ' vec3 c=vec3(dot(l,vec3(4.07674166,-3.30771159,0.23096993)),dot(l,vec3(-1.26843800,2.60975740,-0.34131940)),dot(l,vec3(-0.00419609,-0.70341861,1.70761470))); return pow(clamp(c,0.0,1.0),vec3(1.0/2.2)); }',
    'vec3 okmix(vec3 a,vec3 b,float t){ vec3 A=toOK(a), B=toOK(b); float Ca=length(A.yz), Cb=length(B.yz); float ha=atan(A.z,A.y), hb=atan(B.z,B.y);',
    ' vec3 M=mix(A,B,t); M.x+=0.035*4.0*t*(1.0-t); return fromOK(M); }',   // Cartesian OKLab (no hue wheel -> no green/magenta detours); slight lift keeps the midpoint luminous, not grey
    'vec3 starPal(float i){ if(i<0.5) return vec3(0.62,0.76,1.0); if(i<1.5) return vec3(1.0,0.98,0.95); if(i<2.5) return vec3(1.0,0.90,0.55);',
    ' if(i<3.5) return vec3(1.0,0.68,0.35); if(i<4.5) return vec3(1.0,0.42,0.30); if(i<5.5) return vec3(0.55,1.0,0.60); return vec3(0.78,0.55,1.0); }',
    // deep-sky sprite: object centre c (star frame), angular radius rad of its 1024 atlas cell, roll, atlas slot (4x2 grid of a 4096x2048 atlas).
    // Gnomonic tangent-plane projection around c -> the sprite rotates rigidly with the stars; textureGrad keeps full-res mip selection.
    'vec3 dsoSprite(vec3 q, vec3 c, float rad, float roll, float slot, float gain){',
    ' rad*=uDsoK; float cd=dot(q,c); if(cd<cos(rad*1.5)) return vec3(0.0);',
    ' vec3 e1=normalize(cross(abs(c.y)<0.95?vec3(0,1,0):vec3(1,0,0),c)); vec3 e2=cross(c,e1);',
    ' vec2 p=vec2(dot(q,e1),dot(q,e2))/(cd*tan(rad)); float cr=cos(roll), sr=sin(roll); p=vec2(cr*p.x-sr*p.y, sr*p.x+cr*p.y);',
    ' if(max(abs(p.x),abs(p.y))>1.0) return vec3(0.0);',
    ' vec2 cell=vec2(mod(slot,4.0),floor(slot/4.0)); vec2 uv=(cell+(p*0.5+0.5)*vec2(1.0,-1.0)+vec2(0.0,1.0))*vec2(0.25,0.5);',
    ' vec2 cuv=clamp(uv,(cell*vec2(0.25,0.5))+vec2(1.0/4096.0,1.0/2048.0),(cell+1.0)*vec2(0.25,0.5)-vec2(1.0/4096.0,1.0/2048.0));',
    ' vec3 t=texture2D(uDso,cuv).rgb; return pow(t,vec3(2.2))*gain; }',
    'vec3 sky(vec3 d, vec3 sd, vec3 sc){',
    ' vec3 c=skyLut(d,sd); float dl=smoothstep(0.02,0.22,uSunElev); c=mix(vec3(dot(c,vec3(0.2126,0.7152,0.0722))),c,1.0+0.55*dl)*(1.0-0.18*dl);',
    ' float gh=smoothstep(-0.01,0.04,uSunElev)*(1.0-smoothstep(0.16,0.34,uSunElev)); float hw=smoothstep(0.0,0.5,d.y); float cl0=dot(c,vec3(0.2126,0.7152,0.0722)); float st0=(max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b)))/(max(c.r,max(c.g,c.b))+1e-3); vec3 gs=max(mix(vec3(cl0),c,1.0+mix(0.35,0.95,hw)*(1.0-st0)),0.0)*mix(vec3(1.10,0.86,0.80),vec3(0.80,0.96,1.20),hw); gs=mix(gs,cl0*vec3(1.30,0.86,0.46),(1.0-hw)*0.55); gs*=0.88; c=mix(c,gs,gh);',
    // v9 clean low-sun sky (sun ~22 deg .. -8 deg): crisp dry-evening sky designed in display colour, no haze.
    // Deep blue overhead -> lavender/magenta mid -> gold/orange/red horizon band that hugs the horizon toward the sun;
    // opposite the sun a blue earth-shadow under a pink belt. Luminance is set by design, not by the hazy LUT.
    ' float eD=uSunElev*57.2958; float W=(1.0-smoothstep(14.0,22.0,eD))*smoothstep(-8.5,-4.0,eD);',
    ' if(W>0.001){ float p=clamp((10.0-eD)/14.0,0.0,1.0); float h=max(d.y,0.0);',
    '  vec2 dh=normalize(d.xz+vec2(1e-4)); vec2 sh=normalize(sd.xz+vec2(1e-4)); float sw=smoothstep(-0.3,0.9,dot(dh,sh));',
    '  vec3 top=tri(vec3(0.13,0.36,0.76),vec3(0.11,0.26,0.64),vec3(0.12,0.15,0.44),p);',
    '  vec3 mid=tri(vec3(0.42,0.65,0.93),vec3(0.46,0.54,0.84),vec3(0.50,0.32,0.58),p);',
    '  vec3 zs =tri(vec3(1.00,0.80,0.50),vec3(1.00,0.55,0.22),vec3(0.92,0.27,0.14),p);',
    '  vec3 za =tri(vec3(0.60,0.72,0.88),vec3(0.80,0.60,0.66),vec3(0.52,0.38,0.55),p);',
    '  vec3 hz=mix(za,zs,sw); float Hw=mix(0.10,0.06,p)*mix(0.6,1.0,sw);',
    '  vec3 gl=mix(tri(vec3(0.86,0.90,0.92),vec3(0.95,0.78,0.66),vec3(0.80,0.42,0.50),p),tri(vec3(1.00,0.88,0.62),vec3(1.00,0.72,0.46),vec3(0.98,0.48,0.40),p),sw);',
    '  vec3 col=okmix(hz,gl,smoothstep(0.0,Hw*1.5,h)); col=okmix(col,mid,smoothstep(Hw*0.8,Hw*2.6+0.04,h)); col=okmix(col,top,smoothstep(0.10,0.34,h));',
    '  float ms=max(dot(d,sd),0.0); vec3 G=mix(vec3(1.0,0.76,0.50),vec3(1.0,0.56,0.24),p);',
    '  col=okmix(col,G,clamp(pow(ms,10.0)*0.38*sw+pow(ms,220.0)*0.55,0.0,1.0));',
    '  col*=mix(1.0,0.55,smoothstep(-3.0,-7.0,eD));',
    '  c=mix(c,fromDisp(col),W); }',
    // starlight: a photographed Milky Way mapped onto the dome, wheeling about a pole below the horizon
    ' if(uStars>0.001){',
    '  const vec3 EQX=vec3(-0.52992,0.84805,0.0); const vec3 POLE=vec3(0.84805,0.52992,0.0);',   // LAT 32N, camera faces west (+x = north)
    '  float qx=dot(d,EQX), qy=dot(d,POLE); vec3 q=vec3(qx*cos(uDome)+d.z*sin(uDome), qy, d.z*cos(uDome)-qx*sin(uDome));',   // star-fixed frame: q.y = sin(declination)
    '  vec2 st=vec2(atan(q.x,q.z)/(2.0*PI)+0.5, acos(clamp(q.y,-1.0,1.0))/PI);',
    '  vec3 star=vec3(0.0);',
    '  float pa=1.32/(uCover.z*uZoom);',                                     // angular size of one device pixel
    // stars live in a 3D grid on the sphere; the grid only says WHICH stars exist. Each pixel visits the cells around it (2x2x2 for
    // the 1-px faint layer, 3x3x3 for the sparse bright layer whose glows are wide), so every star is drawn in full from its own centre.
    '  for(int L=0;L<2;L++){ float R=(L==0)?520.0:190.0; vec3 pq=q*R; vec3 cb=(L==0)?floor(pq-0.5):floor(pq)-1.0;',
    '   for(int n=0;n<27;n++){ if(L==0 && n>=8) break;',
    '   vec3 cl=(L==0)? cb+vec3(mod(float(n),2.0),mod(floor(float(n)*0.5),2.0),floor(float(n)*0.25)) : cb+vec3(mod(float(n),3.0),mod(floor(float(n)/3.0),3.0),floor(float(n)/9.0));',
    '   float hs=h12(cl.xy+cl.z*17.31+float(L)*41.7);',
    '   vec3 o=vec3(h22(cl.yz+cl.x*3.1),h12(cl.zx+7.7))*0.5+0.25; vec3 sdir=normalize(cl+o);',
    '   vec3 own=floor(sdir*R); if(hs>((L==0)?0.953:0.984) && own==cl){',   // own==cl: the star must sit in its own cell so the neighbour search always finds it (keeps ~95%; thresholds nudged to hold density)
    '    vec3 df=q-sdir; float dd=dot(df,df)/(pa*pa);',
    // magnitude: power law within each layer (count x2.5 per magnitude); bright layer -1.5..3, faint layer 3..6.5
    '    float um=h12(cl.zy*2.71+cl.x*0.37+float(L)*3.3+11.1); float mag=(L==0)? 4.0+log(1.0+um*(pow(2.5,2.5)-1.0))/log(2.5) : -2.0+log(1.0+um*(pow(2.5,6.0)-1.0))/log(2.5);',   // independent hash (v10 fix: was correlated with hs -> all mags 1.9-2.6)
    '    float b=2.0*pow(10.0,-0.4*0.62*(mag+1.0)); float big=smoothstep(2.2,-0.8,mag);',   // display flux; big: 0 (faint) .. 1 (mag<=-0.8)
    '    float lim=uMagLim-0.8*(1.0-smoothstep(0.02,0.30,d.y)); float vis=1.0-smoothstep(lim-0.6,lim+0.4,mag);',   // emerges as the sky darkens
    '    vec3 tint=mix(vec3(0.72,0.83,1.0),vec3(1.0,0.86,0.68),fract(hs*7.3));',
    // twinkle: only a fraction of stars; irregular (3 incommensurate sines), deeper near the horizon (airmass)
    '    float sid=h12(cl.yx*1.37+cl.z*5.3+float(L)*9.1); float isTw=step(sid,uTw.x); float air=1.0-smoothstep(0.04,0.5,d.y); float ph=sid*91.7;',
    '    float wob=0.5*sin(uTime*uTw.z*(9.0+5.0*sid)+ph)+0.3*sin(uTime*uTw.z*(14.3+6.1*fract(sid*7.0))+ph*1.7)+0.2*sin(uTime*uTw.z*(21.7+7.3*fract(sid*13.0))+ph*2.3);',
    '    float tw=max(0.0,1.0+isTw*uTw.y*mix(0.45,1.0,air)*wob);',
    // chromatic scintillation: a few twinklers flash N colours, P(N) ~ decay^(N-1)
    '    float isC=isTw*step(h12(vec2(sid*31.1,7.7)),uTwC.x); float N=0.0; vec3 tcol=tint;',
    '    if(isC>0.5){ float un=h12(vec2(sid*17.3,3.3)); float r=uTwC.y; float Z=1.0+r+r*r+r*r*r+r*r*r*r; float acc=0.0; N=5.0;',
    '     for(int k=0;k<4;k++){ acc+=pow(r,float(k))/Z; if(un<acc && N>4.5) N=float(k+1); }',
    '     float slot=floor(h12(vec2(sid*5.7,floor(uTime*uTwC.z*7.0+sid*3.0)))*(N+1.0));',
    '     if(slot>0.5){ float cid=floor(h12(vec2(sid*3.3,slot*1.7))*((N>2.5)?7.0:5.0)); tcol=mix(tint,starPal(cid),uTwC.w); } }',
    '    if(uTwDbg>0.5){ vec3 dc=vec3(0.35); if(isTw>0.5) dc=vec3(1.0); if(N>0.5) dc=(N<1.5)?vec3(1,0,0):(N<2.5)?vec3(0,1,0):(N<3.5)?vec3(0,0.3,1):(N<4.5)?vec3(1,1,0):vec3(1,0,1);',
    '     star+=dc*smoothstep(4.0,1.5,dd)*1.5; } else {',
    '    float core=exp(-dd*mix(1.1,0.32,big)); float glow=exp(-dd*mix(0.12,0.075,big))*mix(0.05,0.16,big);',   // radial from the star centre, in device px: 1px faint .. ~3px core + Gaussian glow
    '    star+=tcol*(core+glow*b)*b*tw*vis*(1.0+2.5*big); } } } }',
    // Milky Way: a band fixed on the star sphere, sampled in its OWN galactic frame (longitude along the band, latitude across it).
    // The only coordinate singularities are the galactic poles, where the band weight is ~0, so nothing can pinch or streak.
    '  const vec3 GN=vec3(0.66,-0.66,-0.33)/0.9950; const vec3 GE1=vec3(0.7071,0.7071,0.0); vec3 GE2=cross(GN,GE1);',
    '  float mwb=dot(q,GN); float lon=atan(dot(q,GE2),dot(q,GE1));',
    '  float uu=abs(fract(lon/(2.0*PI)*2.0)*2.0-1.0);',                   // triangle wave: continuous through the +-pi seam (no UV jump, no mip blow-up)
    '  vec2 mu=vec2(0.08+0.84*uu, clamp(0.5+mwb*0.85,0.02,0.98));',
    '  vec3 mw=texture2D(uStarsTex,mu,2.0).rgb; float band=exp(-mwb*mwb*14.0)*(1.0-smoothstep(0.36,0.52,abs(mwb)));',   // fade to 0 before the texture edge (no clamped-row streaks)
    // v11 Milky Way detail: two scales of a high-res star-cloud tile in band coordinates + ridged dust lanes, all masked to the band
    // v11 Milky Way. The 1024px plate covers half the sky (~0.1 texel per device px), so it can only carry the large structure.
    // Sharpness at the 1-3 device-px scale comes from two procedural layers that are exact at any DPR/zoom:
    //  - micro-stars: a dense 1-2 px star field on a fine sphere grid (R=1400) whose density follows the band's brightness
    //  - dust filaments: domain-warped ridged noise -> thin dark threads, strongest where the plate itself is dark (dust regions)
    // plus a light high-res grain from the star-cloud tile. Strengths: MW_DETAIL config / ?mwStars= ?mwFil= ?mwGrain=
    // the plate is MAGNIFIED (well under 1 texel per device px), where a mip bias alone clamps to LOD 0 -- so the bias is set from the
    // actual texel density to hit an ABSOLUTE plate LOD: the plate's own smeared star-blobs are always removed, on desktop and phone alike
    '  float lam=log2(870.0*pa); vec3 p0=texture2D(uStarsTex,mu,1.2-lam).rgb, p5=mix(texture2D(uStarsTex,mu,2.8-lam).rgb,texture2D(uStarsTex,mu,4.2-lam).rgb,0.5);',
    // min-of-scales: where the fine plate is DARKER than its blur (dust lanes) keep it; where it is BRIGHTER (the plate's smeared star
    // blobs) clamp to the blur -- lanes stay crisp, blobs vanish; resolved micro-stars below replace them
    '  float l0=dot(p0,vec3(0.333)), l5=dot(p5,vec3(0.333)); vec3 pl=p0*min(1.0,(l5+0.004)/(l0+0.004))*mix(1.0,l0/max(l5,0.004),0.0);',
    '  pl*=1.0+0.45*min(0.0,l0-l5)/max(l5,0.03);',   // deepen the dark lanes a touch (local contrast, dark side only)
    '  float mlum0=l5*band;',
    '  vec3 base=pow(max(pl,0.0),vec3(1.5))*band*(0.40+0.60*fbm3(vec2(lon*3.0,mwb*9.0)));',
    // v11.1: real mid-scale lane + star-cloud structure from a 2048 photographic tile mapped along the band (~0.7 texel per device px on a
    // 390@3 phone, ~1 on desktop). Used as a luminance RATIO against its own blur, so the plate stays the colour + shape guide.
    // tile ON: the plate contributes only its LOW-frequency colour/brightness (blurred) -- its own 0.1-texel lane mask is what read as
    // camouflage blobs -- and the 2048 photographic tile supplies all lane/cloud structure from mid scale down to ~1 device px.
    '  if(uMwTileOn>0.5){ vec2 tu=vec2(lon*2.6,mwb*7.4)+vec2(0.13,0.41); vec3 tc=texture2D(uMwTile,tu).rgb, tb=texture2D(uMwTile,tu,6.0).rgb;',
    '   float tr=pow(clamp((dot(tc,vec3(0.333))+0.015)/(dot(tb,vec3(0.333))+0.015),0.05,3.5),1.25);',
    '   vec3 plLow=pow(max(p5,0.0),vec3(1.5))*band*(0.40+0.60*fbm3(vec2(lon*3.0,mwb*9.0)))*1.15;',
    '   vec3 tcol=tc/max(dot(tc,vec3(0.333)),0.02); vec3 tiled=plLow*tr*mix(vec3(1.0),tcol,0.35);',
    '   base=mix(base,tiled,uMwT*smoothstep(0.0,0.08,mlum0)); }',
    '  vec3 bblur=pow(p5,vec3(1.5))*band*0.7;',
    '  float mlum=dot(base,vec3(0.333)); float dreg=smoothstep(0.0,0.45,1.0-mlum/max(dot(bblur,vec3(0.333)),1e-3));',
    '  vec2 fw=vec2(lon*38.0,mwb*130.0); fw+=vec2(fbm3(fw*0.35),fbm3(fw*0.35+7.3))*1.6;',
    '  float r1=1.0-abs(fbm3(fw)*2.0-1.0); float r2=1.0-abs(fbm3(fw*3.3+11.0)*2.0-1.0);',
    '  float fil=smoothstep(0.80,0.97,r1)*0.6+smoothstep(0.84,0.985,r2)*0.4;',
    '  float lanes=1.0-0.70*uMwD.y*fil*smoothstep(0.35,0.0,abs(mwb))*(0.30+0.70*dreg);',
    '  vec2 bu=vec2(lon*5.0,mwb*18.0); vec2 u2=bu*1.9+vec2(0.37,0.13); vec3 g2=texture2D(uMwTile,u2).rgb, gb=texture2D(uMwTile,u2,4.0).rgb;',
    '  float grain=mix(1.0,clamp(dot(g2,vec3(0.333))/max(dot(gb,vec3(0.333)),0.03),0.4,2.2),uMwD.z);',
    '  vec3 ms=vec3(0.0); if(band>0.02 && uMwD.x>0.001){ vec3 pq2=q*1400.0; vec3 cb2=floor(pq2-0.5); float pd=0.34*smoothstep(0.012,0.26,mlum)*uMwD.x;',   // sparse: only bright star clouds get dense
    '   for(int n=0;n<8;n++){ vec3 cl2=cb2+vec3(mod(float(n),2.0),mod(floor(float(n)*0.5),2.0),floor(float(n)*0.25));',
    '    float h=h12(cl2.xy*0.917+cl2.z*3.71); if(h<pd){ vec3 o2=vec3(h22(cl2.yz*1.3+cl2.x),h12(cl2.zx*0.71))*0.5+0.25; vec3 sd2=normalize(cl2+o2);',
    '     vec3 df2=q-sd2; float dd2=dot(df2,df2)/(pa*pa); float m2=fract(h*91.7);',
    '     ms+=mix(vec3(1.0,0.90,0.76),vec3(0.80,0.88,1.0),fract(h*37.1))*exp(-dd2*1.6)*(0.15+0.85*m2*m2*m2); } } }',
    '  star+=(base*0.22*lanes*grain + ms*0.075*(0.35+0.65*band)*lanes)*uMW*(1.0-uTwDbg);',
    // deep-sky objects (lazy-loaded atlas), only in true darkness, rigid with the star sphere
    '  if(uDsoOn>0.5 && uDsoVis>0.001){ vec3 dso=vec3(0.0);',
    '  dso+=dsoSprite(q,vec3(-0.27460,-0.17860,-0.94483),0.1490,0.3491,0.0,1.00);',   // andromeda
    '  dso+=dsoSprite(q,vec3(-0.23245,0.52358,-0.81965),0.0894,0.0000,1.0,1.00);',   // whirlpool
    '  dso+=dsoSprite(q,vec3(0.38106,0.35844,-0.85224),0.1022,-0.2094,2.0,1.00);',   // edgeon
    '  dso+=dsoSprite(q,vec3(-0.92803,-0.21230,-0.30607),0.1171,0.0000,3.0,0.80);',   // orion
    '  dso+=dsoSprite(q,vec3(0.44098,0.52458,-0.72825),0.0979,0.0000,4.0,0.90);',   // pleiades
    '  dso+=dsoSprite(q,vec3(-0.58000,-0.04271,-0.81349),0.0766,0.0000,5.0,1.30);',   // globular
    '  dso+=dsoSprite(q,vec3(-0.72707,0.41075,-0.55014),0.0511,0.0000,6.0,0.95);',   // ring
    '  dso+=dsoSprite(q,vec3(0.40358,-0.31804,-0.85789),0.1277,0.5236,7.0,0.85);',   // lmc
    '   float svy=HZ-d.y/max(d.z,0.05)*F; float ui=smoothstep(uUiTop-0.05,uUiTop+0.04,svy);',   // fade under the header/picker zone
    '   vec2 tb=uTextBox.xy, th=uTextBox.zw; vec2 sv=vec2(0.5+d.x/max(d.z,0.05)*F*9.0/16.0, svy);',   // headline box (field uv): objects never sit on the H1
    '   vec2 tq=max(abs(sv-tb)-th,0.0); ui*=smoothstep(0.0,0.06,length(tq*vec2(16.0/9.0,1.0)));',
    '   star+=dso*uDsoVis*0.85*smoothstep(0.05,0.22,d.y)*ui*(1.0-uTwDbg); }',   // extinction: objects fade out low over the horizon (no comet-like low streaks)
    '  float ext=smoothstep(0.0,0.18,d.y);',                               // atmospheric extinction near the horizon
    '  c+=star*uStars*mix(0.25,1.0,ext);',
    '  c+=vec3(0.010,0.016,0.012)*uNight*(1.0-smoothstep(0.0,0.2,d.y));', // faint green airglow band
    ' }',
    ' c+=vec3(0.0012,0.0020,0.0055)*uNight;',
    ' float bh=smoothstep(0.03,-0.05,uSunElev)*(1.0-0.7*uNight); c+=vec3(0.006,0.014,0.040)*bh*(0.5+0.5*smoothstep(0.0,0.5,d.y));',
    // photographed cloud texture riding the dome (plane projection), lit by sun colour, fading with the light
    ' if(d.y>0.0){ vec2 cp=d.xz/(d.y+0.06); cp=cp*0.18+vec2(uTime*0.003,0.0);',
    '  vec3 ct=texture2D(uClouds,fract(cp)).rgb; float cloud=smoothstep(0.22,0.55,ct.r-ct.b*0.55+0.35)*smoothstep(0.02,0.16,d.y);',
    '  float light=clamp(dot(sc,vec3(0.33))*1.4,0.0,1.4); vec3 ccol=mix(c*0.80,sc*0.85+c*0.45,0.60)*(0.55+0.45*ct.r);',
    '  c=mix(c,ccol,(1.0-0.85*W)*cloud*mix(0.40,0.22,smoothstep(0.0,0.06,uSunElev)*(1.0-smoothstep(0.16,0.32,uSunElev)))*smoothstep(-0.12,0.05,uSunElev)); }',
    // sun disc + glow
    ' float mu=dot(d,sd); c+=sc*(smoothstep(0.99990,0.99996,mu)*30.0+pow(max(mu,0.0),800.0)*1.6+pow(max(mu,0.0),40.0)*mix(0.20,0.04,smoothstep(0.03,0.25,uSunElev))*(1.0-W))*smoothstep(-0.04,0.01,uSunElev);',
    // explicit low-sun disc + amber glow, drawn after the recolour so it stays warm (never a grey smudge)
    ' { float ms2=max(dot(d,sd),0.0); float vis=smoothstep(-0.02,0.01,uSunElev)*smoothstep(0.0,0.01,d.y); float lowS=1.0-smoothstep(0.25,0.45,uSunElev);',
    '   c+=(vec3(1.0,0.78,0.46)*smoothstep(0.99986,0.99995,ms2)*2.6 + vec3(1.0,0.60,0.24)*pow(ms2,1200.0)*1.1 + vec3(1.0,0.55,0.20)*pow(ms2,140.0)*0.35 + vec3(1.0,0.50,0.18)*pow(ms2,25.0)*0.10)*vis*lowS; }',
    ' return c; }',
    // the one field photograph, relit continuously
    'vec4 field(vec2 v, vec3 sd, vec3 sc, vec3 zen, vec3 hzc){',
    ' float fg=smoothstep(HZ,1.0,v.y); float fld=smoothstep(HZ-0.002,HZ+0.03,v.y);',
    ' float gust=fbm3(vec2(v.x*2.4-uTime*0.32,v.y*1.6+uTime*0.04)); float wave=sin(v.x*13.0-uTime*1.15+gust*4.5+v.y*5.0);',
    ' vec2 uv=v; uv.x+=fld*(0.0008+0.0060*fg*fg)*(0.55*wave+1.3*(gust-0.5)); uv.y+=fld*fg*0.0016*(gust-0.5);',
    ' uv=clamp(uv,vec2(0.001),vec2(0.999));',
    ' float a=texture2D(uAlpha,uv).r; vec3 alb=texture2D(uField,uv).rgb; vec3 alb2=texture2D(uField,uv,2.5).rgb; vec3 alb1=texture2D(uField,uv,1.0).rgb;',
    ' float foc=smoothstep(0.018,0.07,length(alb-alb2));',                 // in-focus mask: only real edges get detail
    ' alb=clamp(alb+(alb-alb1)*0.45,0.0,1.0);',                               // light unsharp (CAS-style) on the HD plate
    ' float dz=texture2D(uDetail,uv*vec2(7.0,3.5)+vec2(0.0,0.0)).r-0.5; float dz2=texture2D(uDetail,uv*vec2(13.0,6.5)+vec2(0.37,0.61)).r-0.5;',
    ' float dw=smoothstep(HZ+0.02,HZ+0.30,v.y)*(0.45+0.55*smoothstep(0.08,0.5,dot(alb,vec3(0.33))));',
    ' alb*=1.0+(dz*0.14+dz2*0.08)*dw*foc;',
    ' alb=pow(alb,vec3(2.2));',                                             // to linear
    ' float lum=dot(alb,vec3(0.2126,0.7152,0.0722)); float edge=clamp((lum-dot(pow(alb2,vec3(2.2)),vec3(0.2126,0.7152,0.0722)))*6.0,0.0,1.0);',
    ' float up=max(uSunElev,0.0); float back=smoothstep(0.55,0.02,uSunElev)*smoothstep(-0.10,0.01,uSunElev)*smoothstep(-0.15,0.55,sd.z);',
    // key light: the photo was shot in soft backlight -> rescale by sky + sun energy, then add rim on thin awns
    ' float dayk=smoothstep(0.03,0.22,uSunElev); vec3 zf=mix(zen,vec3(dot(zen,vec3(0.2126,0.7152,0.0722)))*vec3(1.05,1.0,0.92),dayk*0.75); vec3 hf=mix(hzc,vec3(dot(hzc,vec3(0.2126,0.7152,0.0722)))*vec3(1.06,1.0,0.9),dayk*0.75);',
    ' vec3 key=sc*(0.35+1.25*sin(up)) + zf*1.6 + hf*0.55;',
    ' vec3 c=alb*key*1.55;',
    ' c+=sc*back*(0.9*edge+0.35*pow(lum,0.7))*vec3(1.0,0.80,0.55)*1.6*smoothstep(HZ,HZ+0.25,v.y);',
    ' c*=1.0+0.025*smoothstep(0.2,1.0,wave)*(0.6+0.8*gust)*fg*smoothstep(-0.05,0.2,uSunElev);',
    // night: cool starlight, desaturated, with faint highlights on the nearest ears
    ' vec3 nite=vec3(dot(alb,vec3(0.3,0.5,0.2)))*vec3(0.050,0.060,0.090)*(0.5+1.6*edge*fg);',
    ' float cool=smoothstep(-0.004,-0.09,uSunElev)*(1.0-uNight); vec3 bl=vec3(dot(alb,vec3(0.3,0.5,0.2)))*(zen*3.2+vec3(0.014,0.020,0.045))*(0.6+1.3*edge*fg);',
    ' c=mix(c,max(bl,c*vec3(0.55,0.62,0.85)),cool*0.85);',
    ' c=mix(c,max(c,nite),uNight);',
    ' c=mix(c,hzc*0.8,(1.0-fg)*mix(0.22,0.10,smoothstep(0.05,0.3,uSunElev))*smoothstep(HZ+0.12,HZ,v.y));',      // aerial perspective near the horizon
    ' return vec4(c,a); }',
    'vec3 scene(vec2 v){',
    ' vec3 sd=sunDir(); vec3 sc=sunCol(uSunElev)*smoothstep(-0.045,0.015,uSunElev);',
    ' vec3 zen=skyLut(vec3(0.0,1.0,0.0),sd); vec3 hzc=skyLut(normalize(mix(vec3(0.0,0.01,1.0),vec3(sd.x,0.01,sd.z),smoothstep(-0.2,0.6,sd.z))),sd);',
    ' vec3 d=normalize(vec3((v.x-0.5)*16.0/9.0, (HZ-v.y), F));',
    ' vec3 col=sky(normalize(vec3(d.x,max(d.y,0.0005),d.z)),sd,sc);',
    ' vec4 f=field(v,sd,sc,zen,hzc); col=mix(col,f.rgb,f.a);',
    // golden motes over the field
    ' vec2 mq=v*vec2(26.0,15.0)+vec2(uTime*0.05,uTime*0.02); vec2 mid=floor(mq); vec2 mf=fract(mq)-0.5; float mr=h12(mid);',
    ' vec2 mo=(h22(mid)-0.5)*0.7+0.10*vec2(sin(uTime*0.3+mr*6.0),cos(uTime*0.22+mr*5.0)); float md=length(mf-mo);',
    ' float mtw=0.8+0.2*sin(uTime*(0.35+0.5*mr)+mr*20.0); float mot=step(0.97,mr)*exp(-md*md*240.0)*mtw*smoothstep(HZ-0.25,HZ+0.1,v.y);',
    ' col+=(sc*0.9+vec3(0.6,0.7,1.0)*0.03*uNight)*mot*0.16;',
    ' return col; }',
    'vec3 aces(vec3 x){return clamp((x*(2.51*x+0.03))/(x*(2.43*x+0.59)+0.14),0.0,1.0);}',
    'void main(){',
    ' vec2 fc=gl_FragCoord.xy; float vx=(fc.x-uCover.x)/uCover.z; float vy=1.0-(fc.y-uCover.y)/uCover.w;',
    ' vec2 uvA=vec2(vx,vy); vec2 uvB=uvA; float m=0.0; float boost=0.0;',
    ' for(int i=0;i<6;i++){ vec4 A=uPA[i]; vec4 B=uPB[i]; float al=uPAl[i];',
    '  if(al>0.002 && vx>=A.x && vx<A.y && vy>=A.z && vy<A.w){ vec2 c=vec2(A.x+A.y,A.z+A.w)*0.5;',
    '   uvB=(uvA-c)/B.z+c+B.xy; boost=B.w/255.0; m=al;',
    '   if(i==3){ float dd=length(vec2((vx-uCirc.x)*16.0/9.0,vy-uCirc.y))-uCirc.z; m*=clamp(dd/(1.2/1080.0)+0.5,0.0,1.0);} } }',
    ' vec2 kc=vec2(0.5,HZ-0.06); vec2 a=(uvA-kc)/uZoom+kc+vec2(uPan,0.0); vec2 b=(fract(uvB)-kc)/uZoom+kc+vec2(uPan,0.0);',
    ' float expo=mix(1.0,2.2,smoothstep(0.05,-0.30,uSunElev));',
    ' vec3 c=scene(a)*expo; if(m>0.001){ c=mix(c,scene(b)*expo*(1.0+boost*0.9),m); }',
    // bloom-ish lift of highlights, ACES, gamma, dreamy grade, scrim, grain
    ' c+=max(c-0.9,0.0)*0.25; c=aces(c*1.05); c=pow(c,vec3(1.0/2.2));',
    ' c=mix(c,c*c*(3.0-2.0*c),0.16); c+=vec3(0.006,0.004,0.010)*(1.0-c);',
    ' float dv=max(smoothstep(0.03,0.22,uSunElev),smoothstep(-0.01,0.05,uSunElev)*(1.0-smoothstep(0.14,0.30,uSunElev))*0.5); float cl=dot(c,vec3(0.2126,0.7152,0.0722)); float cs=(max(c.r,max(c.g,c.b))-min(c.r,min(c.g,c.b)))/(max(c.r,max(c.g,c.b))+1e-3); c=max(mix(vec3(cl),c,1.0+0.30*dv*(1.0-cs)),0.0); c=mix(c,c*c*(3.0-2.0*c),0.18*dv);',
    ' float vg=1.0-0.16*pow(length((uvA-0.5)*vec2(1.2,1.0)),2.2); c*=vg;',
    ' float scr=exp(-((vx-0.5)*1.7)*((vx-0.5)*1.7)*3.0-((vy-0.47)*3.0)*((vy-0.47)*3.0));',
    ' float sl=dot(c,vec3(0.2126,0.7152,0.0722)); float k=scr*(0.30+0.60*smoothstep(0.35,0.80,sl));',
    ' { vec3 sdm=sunDir(); if(sdm.z>0.05){ vec2 sp=vec2(0.5+sdm.x/sdm.z*F*9.0/16.0, HZ-sdm.y/sdm.z*F); vec2 dd2=(a-sp)*vec2(16.0/9.0,1.0); k*=1.0-0.9*exp(-dot(dd2,dd2)/0.0016); } }',
    ' vec3 tgt=c*0.74; float tl=dot(tgt,vec3(0.2126,0.7152,0.0722)); tgt=max(mix(vec3(tl),tgt,1.38),0.0); c=mix(c,tgt,k);',
    ' c+=(h12(fc+fract(floor(uTime*24.0)/24.0)*91.7)-0.5)*0.006;',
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
  layer.style.opacity = '1';
  if (video) { try { video.pause(); } catch (e) {} video.removeAttribute('autoplay'); }
  function ensureVideo() {   // the hero <source> is lazy (data-src); attach it on demand for the Clouds option
    if (!video) return;
    var srcs = video.querySelectorAll('source[data-src]'), changed = false;
    for (var i = 0; i < srcs.length; i++) { if (!srcs[i].getAttribute('src')) { srcs[i].setAttribute('src', srcs[i].getAttribute('data-src')); changed = true; } }
    if (changed || !video.currentSrc) { video.preload = 'auto'; try { video.load(); } catch (e) {} }
  }
  function playVideo() { if (!video) return; ensureVideo(); var pr = video.play(); if (pr && pr.catch) pr.catch(function () {}); }

  // ------------------------------------------------------------------ visuals picker
  var CHOICES = [['rotating', 'Rotating sky'], ['golden', 'Golden hour'], ['sunset', 'Sunset'], ['night', 'Night'], ['clouds', 'Clouds']];
  var choice = 'rotating';
  try { var sv = localStorage.getItem(STORE_KEY); if (sv && CHOICES.some(function (c) { return c[0] === sv; })) choice = sv; } catch (e) {}
  var qsScene = qs.get('scene');
  if (qsScene === 'field-day') qsScene = 'rotating';
  if (qsScene && CHOICES.some(function (c) { return c[0] === qsScene; })) choice = qsScene;

  var picker = document.createElement('div');
  picker.className = 'genie-picker';
  picker.innerHTML =
    '<button type="button" class="genie-picker__toggle" aria-haspopup="listbox" aria-expanded="false" aria-label="Choose hero visuals">' +
      '<svg class="genie-picker__icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4.2" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M12 2.8v2.4M12 18.8v2.4M2.8 12h2.4M18.8 12h2.4M5.5 5.5l1.7 1.7M16.8 16.8l1.7 1.7M5.5 18.5l1.7-1.7M16.8 7.2l1.7-1.7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>' +
      '<span class="genie-picker__label"></span>' +
      '<svg class="genie-picker__chev" viewBox="0 0 24 24" aria-hidden="true"><path d="M7 10l5 5 5-5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>' +
    '</button>' +
    '<ul class="genie-picker__menu" role="listbox" tabindex="-1" aria-label="Hero visuals" hidden></ul>';
  var coverEl = root.querySelector('.section-cover--full-page') || root;
  coverEl.appendChild(picker);
  var tog = picker.querySelector('.genie-picker__toggle'), menu = picker.querySelector('.genie-picker__menu'), lab = picker.querySelector('.genie-picker__label');
  CHOICES.forEach(function (c) {
    var li = document.createElement('li');
    li.setAttribute('role', 'option'); li.id = 'genie-vis-' + c[0]; li.dataset.value = c[0]; li.tabIndex = -1; li.textContent = c[1];
    menu.appendChild(li);
  });
  var opts = Array.prototype.slice.call(menu.children);
  function labelOf(v) { for (var i = 0; i < CHOICES.length; i++) if (CHOICES[i][0] === v) return CHOICES[i][1]; return ''; }
  function syncPicker() {
    lab.textContent = labelOf(choice);
    opts.forEach(function (o) { var on = o.dataset.value === choice; o.setAttribute('aria-selected', on ? 'true' : 'false'); });
    menu.setAttribute('aria-activedescendant', 'genie-vis-' + choice);
  }
  function openMenu(focusIdx) {
    menu.hidden = false; picker.classList.add('is-open'); tog.setAttribute('aria-expanded', 'true');
    var i = typeof focusIdx === 'number' ? focusIdx : Math.max(0, opts.findIndex(function (o) { return o.dataset.value === choice; }));
    opts[i].focus();
  }
  function closeMenu(refocus) {
    menu.hidden = true; picker.classList.remove('is-open'); tog.setAttribute('aria-expanded', 'false');
    if (refocus) tog.focus();
  }
  tog.addEventListener('click', function () { if (menu.hidden) openMenu(); else closeMenu(true); });
  tog.addEventListener('keydown', function (e) { if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); openMenu(); } });
  menu.addEventListener('click', function (e) { var li = e.target.closest('li'); if (li) { setChoice(li.dataset.value, true); closeMenu(true); } });
  menu.addEventListener('keydown', function (e) {
    var i = opts.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); opts[(i + 1) % opts.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); opts[(i - 1 + opts.length) % opts.length].focus(); }
    else if (e.key === 'Home') { e.preventDefault(); opts[0].focus(); }
    else if (e.key === 'End') { e.preventDefault(); opts[opts.length - 1].focus(); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (i >= 0) { setChoice(opts[i].dataset.value, true); closeMenu(true); } }
    else if (e.key === 'Escape' || e.key === 'Tab') { closeMenu(e.key === 'Escape'); }
  });
  document.addEventListener('click', function (e) { if (!picker.contains(e.target) && !menu.hidden) closeMenu(false); });
  syncPicker();

  // ------------------------------------------------------------------ poster fallback
  function showPoster() {
    var img = document.createElement('img');
    img.className = 'genie-scene__poster'; img.alt = ''; img.src = 'media/field-golden.jpg';
    layer.innerHTML = ''; layer.appendChild(img); layer.appendChild(lnc); layer.style.opacity = '1';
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
  function setChoiceStatic(v) {   // used when there is no live renderer (poster mode)
    choice = v; try { localStorage.setItem(STORE_KEY, v); } catch (e) {}
    syncPicker();
    var img = layer.querySelector('.genie-scene__poster');
    if (v === 'clouds') { layer.style.transition = 'opacity .9s ease'; layer.style.opacity = '0'; playVideo(); }
    else { layer.style.transition = 'opacity .9s ease'; layer.style.opacity = '1'; if (img) img.src = 'media/field-golden.jpg'; }
  }
  var setChoice = setChoiceStatic;
  if (!gl) { showPoster(); if (choice === 'clouds') { layer.style.opacity = '0'; playVideo(); } return; }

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

  // v7 HD: 4096x2048 field (POT for WebGL1 mipmaps); fall back to the 2048 plates on GPUs that cannot hold 4096 textures
  var hd = gl.getParameter(gl.MAX_TEXTURE_SIZE) >= 4096;
  var IMGS = { field: hd ? 'media/field.webp' : 'media/field.jpg', alpha: hd ? 'media/field-alpha.webp' : 'media/field-alpha.jpg', stars: 'media/sky-stars.jpg', clouds: 'media/sky-clouds.jpg', detail: 'media/detail.jpg' };
  var WRAP = { field: gl.CLAMP_TO_EDGE, alpha: gl.CLAMP_TO_EDGE, stars: gl.REPEAT, clouds: gl.REPEAT, detail: gl.REPEAT };
  var tex = {}, nLoaded = 0, blackT = null;
  // v11: deep-sky atlas (4096x2048, 8 objects) + Milky Way detail tile are LAZY: fetched only once dusk begins (or for a night preset),
  // never block first paint; until then the shader samples a 1x1 black placeholder and uDsoOn=0.
  function blackTex() { var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0])); return t; }
  var dsoTex = null, mwDetTex = null, mwTileTex = null, dsoReady = false, dsoRequested = false;
  function loadLazy(url, wrap, done) {
    var img = new Image(); img.decoding = 'async';
    img.onload = function () {
      var t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      if (anisoMax) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, anisoMax);
      done(t);
    };
    img.onerror = function () { window.__genieSceneError = 'lazy layer failed: ' + url; };
    img.src = url;
  }
  function requestNightLayers() {
    if (dsoRequested) return; dsoRequested = true;
    var n = 0, fin = function () { if (++n === 2) dsoReady = true; };
    loadLazy('media/dso-atlas.webp', gl.CLAMP_TO_EDGE, function (t) { dsoTex = t; fin(); });
    loadLazy('media/mw-tiles.webp', gl.REPEAT, function (t) { mwTileTex = t; fin(); });
  }
  var aniso = gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
  var anisoMax = aniso ? Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)) : 0;
  Object.keys(IMGS).forEach(function (k) {
    var tx = gl.createTexture(); tex[k] = tx;
    gl.bindTexture(gl.TEXTURE_2D, tx);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0]));
    var img = new Image(); img.decoding = 'async';
    img.onload = function () {
      gl.bindTexture(gl.TEXTURE_2D, tx);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, WRAP[k]); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, WRAP[k]);
      if (anisoMax) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, anisoMax);
      nLoaded++;
    };
    img.onerror = function () { window.__genieSceneError = 'layer failed: ' + k; };
    img.src = IMGS[k];
  });

  function U(p, n) { return gl.getUniformLocation(p, n); }
  var uS = { size: U(pSky, 'uSize'), sun: U(pSky, 'uSunElev') };
  var uM = {};
  ['uCover', 'uTime', 'uSunElev', 'uSunAz', 'uStars', 'uNight', 'uDome', 'uZoom', 'uPan', 'uMagLim', 'uMW', 'uTw', 'uTwC', 'uTwDbg', 'uSky', 'uField', 'uAlpha', 'uStarsTex', 'uClouds', 'uDetail', 'uDso', 'uDsoOn', 'uDsoVis', 'uDsoK', 'uUiTop', 'uMwD', 'uTextBox', 'uMwTile', 'uMwTileOn', 'uMwT', 'uTexPx', 'uPA', 'uPB', 'uPAl', 'uCirc']
    .forEach(function (n) { uM[n] = U(pMain, n); });

  // ------------------------------------------------------------------ sizing + quality
  var mobile = /Mobi|Android|iPhone|iPad/i.test(navigator.userAgent) || (matchMedia('(pointer: coarse)').matches && Math.min(innerWidth, innerHeight) < 820);
  // v7: render at native device resolution (desktop DPR<=2, mobile DPR>=1.5 up to 2); q only drops as an emergency (<50fps)
  var q = forcedQ || 1, qMin = 0.6, qMax = forcedQ || 1;
  var W = 0, H = 0, LW = 0, LH = 0;
  function resize() {
    var r = layer.getBoundingClientRect(); var cw = Math.max(1, r.width), ch = Math.max(1, r.height);
    // v11: phones render at full native DPR (up to 3) so the sky is truly HD at 390@3; desktop stays capped at 2. Emergency q drop still applies.
    var phoneLike = mobile || (innerWidth < 820 && (window.devicePixelRatio || 1) >= 2);   // narrow high-DPR = phone, even if the UA doesn't say so
    var dpr = phoneLike ? Math.min(window.devicePixelRatio || 1, 3) : Math.min(window.devicePixelRatio || 1, 2);
    var nw = Math.round(cw * dpr * q), nh = Math.round(ch * dpr * q);
    if (nw !== W || nh !== H) { W = glc.width = nw; H = glc.height = nh; }
    var lw = Math.round(cw * dpr), lh = Math.round(ch * dpr);
    if (lw !== LW || lh !== LH) { LW = lnc.width = lw; LH = lnc.height = lh; }
  }
  function cover(w, h) { var s = Math.max(w / 1920, h / 1080); var fw = 1920 * s, fh = 1080 * s; return [(w - fw) / 2, (h - fh) / 2, fw, fh]; }

  // ------------------------------------------------------------------ draw
  var lastSun = 1e9;
  var PA = new Float32Array(24), PB = new Float32Array(24), PAL = new Float32Array(6);
  function drawGL(t, P, ot) {
    if (Math.abs(P.sunElev - lastSun) > 0.0006) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, SKY_W, SKY_H); gl.useProgram(pSky);
      gl.uniform2f(uS.size, SKY_W, SKY_H); gl.uniform1f(uS.sun, P.sunElev); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null); lastSun = P.sunElev;
    }
    var st = overlayState(ot);
    for (var i = 0; i < 6; i++) {
      var p = st.panels[i];
      PA[i * 4] = p[0]; PA[i * 4 + 1] = p[1]; PA[i * 4 + 2] = p[2]; PA[i * 4 + 3] = p[3];
      PB[i * 4] = p[4]; PB[i * 4 + 1] = p[5]; PB[i * 4 + 2] = p[6]; PB[i * 4 + 3] = p[7]; PAL[i] = clean ? 0 : p[8];
    }
    var cv = cover(W, H);
    gl.viewport(0, 0, W, H); gl.useProgram(pMain);
    if (!blackT) blackT = blackTex(); if (P.sunElev < -0.02) requestNightLayers();
    var units = [['uSky', skyTex], ['uField', tex.field], ['uAlpha', tex.alpha], ['uStarsTex', tex.stars], ['uClouds', tex.clouds], ['uDetail', tex.detail], ['uDso', dsoTex || blackT], ['uMwTile', mwTileTex || blackT]];
    units.forEach(function (u, k) { gl.activeTexture(gl.TEXTURE0 + k); gl.bindTexture(gl.TEXTURE_2D, u[1]); gl.uniform1i(uM[u[0]], k); });
    gl.uniform4f(uM.uCover, cv[0], cv[1], cv[2], cv[3]);
    gl.uniform1f(uM.uTime, t); gl.uniform1f(uM.uSunElev, P.sunElev); gl.uniform1f(uM.uSunAz, P.sunAz);
    gl.uniform1f(uM.uStars, P.stars); gl.uniform1f(uM.uMagLim, P.magLim); gl.uniform1f(uM.uMW, P.mw); gl.uniform1f(uM.uDsoOn, dsoReady ? 1 : 0); gl.uniform1f(uM.uDsoVis, P.dso); var portrait = H > W; gl.uniform1f(uM.uDsoK, portrait ? 0.5 : 1.0); gl.uniform1f(uM.uUiTop, portrait ? 0.17 : 0.12); gl.uniform3f(uM.uMwD, MW_DETAIL.stars, MW_DETAIL.filaments, MW_DETAIL.grain); setTextBox(); gl.uniform1f(uM.uMwTileOn, mwTileTex ? 1 : 0); gl.uniform1f(uM.uMwT, MW_DETAIL.tile);
    gl.uniform4f(uM.uTw, TWINKLE.ratio, TWINKLE.intensity, TWINKLE.speed, 0.0); gl.uniform4f(uM.uTwC, TWINKLE.colorRatio, TWINKLE.colorDecay, TWINKLE.colorSpeed, TWINKLE.colorStrength); gl.uniform1f(uM.uTwDbg, twDebug ? 1 : 0); gl.uniform1f(uM.uNight, P.night); gl.uniform1f(uM.uDome, P.dome);
    gl.uniform1f(uM.uZoom, kenBurns(sceneT === null ? t : sceneT));
    var vis = Math.min(1, (W / H) / (16 / 9)), maxPan = (1 - vis) * 0.5;
    gl.uniform1f(uM.uPan, viewPan(P, maxPan, vis));
    gl.uniform4fv(uM.uPA, PA); gl.uniform4fv(uM.uPB, PB); gl.uniform1fv(uM.uPAl, PAL);
    gl.uniform3f(uM.uCirc, st.circle[0], st.circle[1], st.circle[2]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return st;
  }
  // portrait framing: pan horizontally so the setting sun stays in frame (right of centre, clear of the H1) during golden
  // hour + sunset, then ease back to the night framing. Desktop has maxPan = 0, so this is a no-op there.
  // v10: ONE constant framing for the whole loop, chosen so the sun sits ~83% across at sunset (and t=0). v8/v9 followed the
  // sun then eased back to a night framing during dusk -- a sideways camera move that read as the stars reversing.
  function viewPan(P, maxPan, vis) {
    if (maxPan <= 0) return 0;
    var Ps = sceneParams(HK[1][0]), e = Ps.sunElev, az = Ps.sunAz, dz = Math.cos(az) * Math.cos(e), dx = Math.sin(az) * Math.cos(e);
    var sunX = 0.5 + dx / dz * 1.15 * 9 / 16;
    return clamp(sunX - 0.5 - vis * 0.33, -maxPan, maxPan);
  }
  // headline box in field-uv (cover space, before zoom/pan), measured from the DOM; objects fade out over it
  var tbCache = null, tbAt = 0;
  function setTextBox() {
    var now = performance.now();
    if (!tbCache || now - tbAt > 1000) {
      tbAt = now; var el = root.querySelector('h1'), r = layer.getBoundingClientRect();
      if (el && r.width > 0) {
        var b = el.getBoundingClientRect(), cv = cover(r.width, r.height), z = kenBurns(sceneT === null ? 0 : sceneT);
        var vis = Math.min(1, (r.width / r.height) / (16 / 9)), pan = viewPan(sceneParams(sceneT === null ? 0 : sceneT), (1 - vis) * 0.5, vis), kc = [0.5, 0.565 - 0.06];
        var toF = function (px, py) { var ux = (px - r.left - cv[0]) / cv[2], uy = (py - r.top - cv[1]) / cv[3]; return [(ux - kc[0]) / z + kc[0] + pan, (uy - kc[1]) / z + kc[1]]; };
        var a = toF(b.left - 24, b.top - 24), c = toF(b.right + 24, b.bottom + 24);
        tbCache = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, Math.abs(c[0] - a[0]) / 2, Math.abs(c[1] - a[1]) / 2];
      } else tbCache = [0.5, 0.5, 0.0, 0.0];
    }
    gl.uniform4f(uM.uTextBox, tbCache[0], tbCache[1], tbCache[2], tbCache[3]);
  }
  var lctx = lnc.getContext('2d');
  function drawLines(st) {
    var cv = cover(LW, LH), x0 = cv[0], y0 = cv[1], fw = cv[2], fh = cv[3];
    lctx.clearRect(0, 0, LW, LH);
    lctx.lineWidth = Math.max(1.1 * fh / 1080, 0.75);
    for (var i = 0; i < st.lines.length; i++) {
      var L = st.lines[i]; if (clean || L[4] <= 0.002) continue;
      lctx.strokeStyle = 'rgba(255,255,255,' + (0.80 * L[4]).toFixed(3) + ')';
      lctx.beginPath();
      if (L[0] === 'h') { var y = y0 + L[1] * fh; lctx.moveTo(x0 + L[2] * fw, y); lctx.lineTo(x0 + L[3] * fw, y); }
      else { var x = x0 + L[1] * fw; lctx.moveTo(x, y0 + L[2] * fh); lctx.lineTo(x, y0 + L[3] * fh); }
      lctx.stroke();
    }
    if (clean) return; lctx.strokeStyle = 'rgba(255,255,255,0.68)';
    lctx.beginPath(); lctx.arc(x0 + st.circle[0] * fw, y0 + st.circle[1] * fh, st.circle[2] * fh, 0, Math.PI * 2); lctx.stroke();
  }

  // ------------------------------------------------------------------ clock: the scene time eases between
  // the rotating cycle and a preset moment, so switching visuals glides (the sky turns there, never a cut)
  var startT = qs.has('t') ? (parseFloat(qs.get('t')) || 0) : 0;
  var epoch = performance.now() - startT * 1000;
  var sceneT = null, glideFrom = 0, glideStart = -1, GLIDE = 2.2;
  var layerOp = choice === 'clouds' ? 0 : 1, layerTarget = layerOp;
  if (choice === 'clouds') ensureVideo();
  layer.style.opacity = String(layerOp);
  function cycleTime(now) { return freeze ? startT : (now - epoch) / 1000; }
  function targetT(now) {
    if (choice === 'rotating' || choice === 'clouds') return cycleTime(now);
    var base = PRESETS[choice];
    return freeze ? base : base;   // preset: hold the sky; motion (wind, twinkle, motes) keeps running via uTime
  }
  setChoice = function (v, persist) {
    if (v === choice) return;
    var now = performance.now();
    glideFrom = sceneT === null ? targetT(now) : sceneT; glideStart = now;
    var wasRot = choice === 'rotating';
    choice = v;
    if (persist) { try { localStorage.setItem(STORE_KEY, v); } catch (e) {} }
    if (v === 'rotating' && !wasRot) {
      // resume the cycle from wherever the sky currently is, so nothing jumps
      epoch = now - (((glideFrom % CYCLE) + CYCLE) % CYCLE) * 1000; glideStart = -1;
    }
    layerTarget = v === 'clouds' ? 0 : 1;
    if (v === 'clouds') playVideo();
    syncPicker();
  };

  var visible = true, frames = [];
  window.__genieScene = { canvas: function () { return [W, H, LW, LH, anisoMax]; }, fps: function () { return frames.length > 1 ? (frames.length - 1) * 1000 / (frames[frames.length - 1] - frames[0]) : 0; },
                          quality: function () { return q; }, renderer: function () { var e = gl.getExtension('WEBGL_debug_renderer_info'); return e ? gl.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'n/a'; },
                          cycle: CYCLE, presets: PRESETS, choice: function () { return choice; }, loaded: function () { return nLoaded; },
                          sun: function () { return sceneT === null ? null : sunDegAt(sceneT); },
                          hourAngle: hourAngleAt, twinkle: TWINKLE, magLimit: magLimit, dsoReady: function () { return dsoReady; },
                          uniforms: function () { gl.useProgram(pMain); var r = function (n) { var v = gl.getUniform(pMain, uM[n]); return v && v.length ? Array.prototype.slice.call(v).map(function (x) { return +x.toFixed(3); }) : +(+v).toFixed(3); };
                            return { canvas: [W, H], dpr: window.devicePixelRatio, q: q, uMW: r('uMW'), uMwD: r('uMwD'), uDsoOn: r('uDsoOn'), uDsoVis: r('uDsoVis'), uDsoK: r('uDsoK'), uCoverZ: r('uCover')[2] }; },
                          timeAtSun: function (a) { for (var tt = 0; tt < CYCLE; tt += 0.005) if (sunDegAt(tt) <= a) return +tt.toFixed(3); return null; },
                          panAt: function (t) { var r = layer.getBoundingClientRect(), vis = Math.min(1, (r.width / r.height) / (16 / 9)); return viewPan(sceneParams(t), (1 - vis) * 0.5, vis); },
                          // verification helper: sun screen position (CSS px) for cycle times t0..t1, using the shader's exact projection
                          sunScreen: function (t0, t1, step) {
                            t0 = t0 || 0; t1 = t1 == null ? CYCLE : t1; step = step || 1; var out = [], r = layer.getBoundingClientRect();
                            var cv = cover(r.width, r.height), vis = Math.min(1, (r.width / r.height) / (16 / 9)), mp = (1 - vis) * 0.5;
                            for (var tt = t0; tt <= t1 + 1e-6; tt += step) {
                              var P = sceneParams(tt), e = P.sunElev, az = P.sunAz, pan = viewPan(P, mp, vis);
                              var d = [Math.sin(az) * Math.cos(e), Math.sin(e), Math.cos(az) * Math.cos(e)]; if (d[2] <= 0) { out.push([tt, null, null, +(e * 57.2958).toFixed(2)]); continue; }
                              var vx = 0.5 + d[0] / d[2] * 1.15 * 9 / 16, vy = 0.565 - d[1] / d[2] * 1.15;
                              var zoom = kenBurns(tt), kc = [0.5, 0.565 - 0.06];
                              var ax = (vx - kc[0] - pan) * zoom + kc[0], ay = (vy - kc[1]) * zoom + kc[1];   // invert a=(uv-kc)/zoom+kc+pan
                              out.push([tt, +(cv[0] + ax * cv[2]).toFixed(1), +(cv[1] + ay * cv[3]).toFixed(1), +(e * 57.2958).toFixed(2)]);
                            }
                            return out; }, set: function (v) { setChoice(v, false); } };
  if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { visible = es[0].isIntersecting; }).observe(layer);

  var slow = 0, fast = 0, lastNow = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    if (!visible || document.hidden) { lastNow = 0; return; }
    var tgt = targetT(now);
    if (glideStart >= 0) {
      var g = ease((now - glideStart) / 1000 / GLIDE);
      // glide along the shortest way round the cycle
      var d = ((tgt - glideFrom) % CYCLE + CYCLE * 1.5) % CYCLE - CYCLE * 0.5;
      sceneT = glideFrom + d * g;
      if (g >= 1) glideStart = -1;
    } else sceneT = tgt;
    // clouds option: fade the live layer out over the v3 video (and back)
    layerOp += (layerTarget - layerOp) * 0.06; if (Math.abs(layerTarget - layerOp) < 0.002) layerOp = layerTarget;
    layer.style.opacity = layerOp.toFixed(3);
    if (layerOp <= 0.001) { if (video && video.paused && !freeze) playVideo(); lastNow = 0; return; }
    if (layerOp >= 0.999 && video && !video.paused) { try { video.pause(); } catch (e) {} }
    if (nLoaded < 5) return;
    var timeAnim = calm ? 0 : freeze ? startT : (now - epoch) / 1000;   // drives wind/twinkle/motes, always alive
    var P = sceneParams(sceneT);
    resize();
    var st = drawGL(timeAnim, P, ((timeAnim % OVERLAY_T) + OVERLAY_T) % OVERLAY_T);
    drawLines(st);
    frames.push(now); if (frames.length > 120) frames.shift();
    if (lastNow && !forcedQ) {
      var dt = now - lastNow;
      if (dt > 20.5) { slow++; fast = 0; } else if (dt < 17.5) { fast++; slow = 0; } else { slow = fast = 0; }   // <~50fps sustained -> emergency drop
      if (slow > 45 && q > qMin) { q = Math.max(qMin, q - 0.1); slow = 0; }
      if (fast > 240 && q < qMax) { q = Math.min(qMax, q + 0.05); fast = 0; }
    }
    lastNow = now;
  }
  requestAnimationFrame(frame);
})();
