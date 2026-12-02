/* Genie hero scenes (v5, photoreal): clouds video -> five generated photo plates of one wheat field
 * (day, golden hour, sunset, blue hour, Milky Way night), animated live in a fragment shader:
 * Ken Burns, sky/field parallax, wind displacement + sheen on the wheat, star twinkle, bloom, motes, grain.
 * (v4 header follows)
 * Genie hero scenes (v4): clouds video -> fields of gold -> sunset -> blue hour -> Milky Way, looping.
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
  var SCENES = { 'clouds': 4, 'field-day': 13, 'golden': 21.0, 'sunset': 24.0, 'blue-hour': 26.4, 'night': 30, 'galaxies': 34 };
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
  // plate index: 0 day, 1 golden, 2 sunset, 3 blue hour, 4 night (all share one horizon at HZ)
  var PLATES = ['day', 'golden', 'sunset', 'bluehour', 'night'];
  var STARS = [0, 0, 0, 0.45, 1], SHEEN = [1, 1, 0.55, 0.12, 0.04], MOTES = [0.55, 1, 0.75, 0.12, 0.18], BLOOM = [0.55, 1, 0.8, 0.35, 0.6];
  var PK = [[T2, 0], [T3, 0], [T3 + 2.6, 1], [T3 + 3.6, 1], [T3 + 5.4, 2], [T3 + 6.4, 2], [T3 + 7.8, 3], [T3 + 8.6, 3], [T4 + 0.6, 4], [CYCLE, 4]];
  function lin(a, b, f) { return a + (b - a) * f; }
  function sceneParams(t) {
    var pf = kf(clamp(t, T2, CYCLE), PK);
    var ia = Math.min(4, Math.floor(pf)), ib = Math.min(4, ia + 1), m = pf - ia;
    if (ia === 4) { ib = 4; m = 0; }
    var opacity = t < T1 ? 0 : t < T2 ? ease((t - T1) / TL.xfadeIn) : t < T5 ? 1 : 1 - ease((t - T5) / TL.xfadeOut);
    var kb = clamp((t - T1) / (CYCLE - T1), 0, 1);
    return { ia: ia, ib: ib, mix: m, opacity: opacity, zoom: 1.035 + 0.06 * kb,
             stars: lin(STARS[ia], STARS[ib], m), sheen: lin(SHEEN[ia], SHEEN[ib], m), motes: lin(MOTES[ia], MOTES[ib], m),
             bloom: lin(BLOOM[ia], BLOOM[ib], m), galaxy: smooth(T4, T4 + 3, t) };
  }

  // ------------------------------------------------------------------ shader
  var VS = 'attribute vec2 a;void main(){gl_Position=vec4(a,0.,1.);}';
  var FS_MAIN = [
    'precision highp float;',
    'uniform vec4 uCover; uniform float uTime; uniform sampler2D uA; uniform sampler2D uB; uniform float uMix; uniform float uZoom;',
    'uniform float uStars; uniform float uSheen; uniform float uMotes; uniform float uBloom; uniform float uGalaxy; uniform float uPan;',
    'uniform vec4 uPA[6]; uniform vec4 uPB[6]; uniform float uPAl[6]; uniform vec3 uCirc;',
    'const float HZ=0.565; const vec2 TEX=vec2(2048.0,1024.0);',
    'float h12(vec2 p){vec3 p3=fract(vec3(p.xyx)*0.1031);p3+=dot(p3,p3.yzx+33.33);return fract((p3.x+p3.y)*p3.z);}',
    'vec2 h22(vec2 p){vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));p3+=dot(p3,p3.yzx+33.33);return fract((p3.xx+p3.yz)*p3.zy);}',
    'float vn(vec2 p){vec2 i=floor(p),f=fract(p);vec2 u=f*f*(3.0-2.0*f);',
    ' return mix(mix(h12(i),h12(i+vec2(1,0)),u.x),mix(h12(i+vec2(0,1)),h12(i+vec2(1,1)),u.x),u.y);}',
    'float fbm3(vec2 p){float s=0.0,a=0.5;mat2 m=mat2(1.6,1.2,-1.2,1.6);for(int i=0;i<3;i++){s+=a*vn(p);p=m*p;a*=0.5;}return s;}',
    // one photographic plate with live motion
    'vec3 plate(sampler2D tex, vec2 v, float isNight){',
    ' float sky=1.0-smoothstep(HZ-0.06,HZ+0.004,v.y); float fld=smoothstep(HZ-0.002,HZ+0.03,v.y); float fg=smoothstep(HZ,1.0,v.y);',
    ' vec2 uv=v;',
    // parallax: sky drifts slowly sideways (stars rotate a touch), field stays put
    ' uv.x+=sky*(sin(uTime*0.045)*0.010+uTime*0.0004*isNight);',
    // wind: travelling gust waves, much stronger in the foreground
    ' float gust=fbm3(vec2(v.x*2.4-uTime*0.32,v.y*1.6+uTime*0.04));',
    ' float wave=sin(v.x*13.0-uTime*1.55+gust*4.5+v.y*5.0);',
    ' float amp=fld*(0.0008+0.0060*fg*fg);',
    ' uv.x+=amp*(0.55*wave+1.3*(gust-0.5)); uv.y+=fld*fg*0.0016*(gust-0.5);',
    ' uv=clamp(uv,vec2(0.001),vec2(0.999));',
    ' vec3 c=texture2D(tex,uv).rgb; vec3 bl=texture2D(tex,uv,3.0).rgb;',
    // star twinkle: modulate only isolated bright points of the plate (its own stars)
    ' vec3 d=c-bl; float pk=smoothstep(0.025,0.11,max(d.r,max(d.g,d.b)));',
    ' vec2 cell=floor(uv*TEX*0.5); float tw=sin(uTime*(2.0+6.0*h12(cell))+6.283*h12(cell+3.7));',
    ' float dark=1.0-smoothstep(0.10,0.35,dot(bl,vec3(0.333))); c+=d*pk*sky*dark*uStars*(0.85*tw+0.35);',
    // wind sheen across the wheat (light catching bent stalks)
    ' c*=1.0+uSheen*fld*(0.025+0.10*fg)*smoothstep(0.2,1.0,wave)*(0.6+0.8*gust);',
    // soft bloom from a heavily blurred mip
    ' vec3 b=texture2D(tex,uv,5.5).rgb; float bl2=max(dot(b,vec3(0.2126,0.7152,0.0722))-0.55,0.0); c+=b*bl2*1.1*uBloom;',
    ' return c; }',
    // sparse procedural sparkle stars (v4) for extra shimmer at night
    'vec3 sparkle(vec2 v){ vec2 q=v*vec2(160.0,90.0); vec2 id=floor(q); vec2 f=fract(q)-0.5; float r=h12(id); if(r>0.07) return vec3(0.0);',
    ' vec2 o=(h22(id)-0.5)*0.7; float dd=length(f-o); float tw=0.5+0.5*sin(uTime*(1.5+4.0*h12(id+2.0))+r*60.0);',
    ' vec3 col=mix(vec3(0.75,0.85,1.0),vec3(1.0,0.88,0.7),h12(id+5.0));',
    ' return col*(exp(-dd*dd*900.0)*1.2+exp(-dd*dd*60.0)*0.06)*tw*tw; }',
    'vec3 scene(vec2 v){',
    ' float m=clamp(uMix*1.35-0.35*v.y,0.0,1.0); m=m*m*(3.0-2.0*m);',   // darkness descends from the zenith
    ' vec3 c=mix(plate(uA,v,step(0.5,uStars)),plate(uB,v,step(0.5,uStars)),m);',
    ' float sky=1.0-smoothstep(HZ-0.03,HZ+0.002,v.y);',
    ' c+=sparkle(v+vec2(uTime*0.0004,0.0))*sky*uStars*0.9;',
    // golden motes drifting over the field
    ' vec2 mq=v*vec2(26.0,15.0)+vec2(uTime*0.12,uTime*0.05); vec2 mid=floor(mq); vec2 mf=fract(mq)-0.5; float mr=h12(mid);',
    ' vec2 mo=(h22(mid)-0.5)*0.7+0.12*vec2(sin(uTime*0.7+mr*6.0),cos(uTime*0.5+mr*5.0)); float md=length(mf-mo);',
    ' float mtw=0.5+0.5*sin(uTime*(1.3+2.0*mr)+mr*20.0); float mot=step(0.88,mr)*exp(-md*md*240.0)*mtw*smoothstep(HZ-0.25,HZ+0.1,v.y);',
    ' c+=vec3(1.0,0.78,0.42)*mot*0.32*uMotes;',
    ' return c; }',
    'void main(){',
    ' vec2 fc=gl_FragCoord.xy; float vx=(fc.x-uCover.x)/uCover.z; float vy=1.0-(fc.y-uCover.y)/uCover.w;',
    ' vec2 uvA=vec2(vx,vy); vec2 uvB=uvA; float m=0.0; float boost=0.0;',
    ' for(int i=0;i<6;i++){ vec4 A=uPA[i]; vec4 B=uPB[i]; float al=uPAl[i];',
    '  if(al>0.002 && vx>=A.x && vx<A.y && vy>=A.z && vy<A.w){ vec2 c=vec2(A.x+A.y,A.z+A.w)*0.5;',
    '   uvB=(uvA-c)/B.z+c+B.xy; boost=B.w/255.0; m=al;',
    '   if(i==3){ float dd=length(vec2((vx-uCirc.x)*16.0/9.0,vy-uCirc.y))-uCirc.z; m*=clamp(dd/(1.2/1080.0)+0.5,0.0,1.0);} } }',
    // Ken Burns: slow push-in centred just above the horizon
    ' vec2 kc=vec2(0.5,HZ-0.06); vec2 a=(uvA-kc)/uZoom+kc+vec2(uPan,0.0); vec2 b=(fract(uvB)-kc)/uZoom+kc+vec2(uPan,0.0);',
    ' vec3 c=scene(a); if(m>0.001){ c=mix(c,scene(b)*(1.0+boost*0.9),m); }',
    // dreamy grade: gentle highlight roll-off, lifted shadows, faint vignette, text scrim, grain
    ' float mxc=max(c.r,max(c.g,c.b)); float mxn=mxc<0.82?mxc:0.82+(1.0-exp(-(mxc-0.82)*5.5))*0.18; c*=mxn/max(mxc,1e-4);',
    ' c=mix(c,c*c*(3.0-2.0*c),0.10); c+=vec3(0.008,0.006,0.012)*(1.0-c);',
    ' float vg=1.0-0.18*pow(length((uvA-0.5)*vec2(1.2,1.0)),2.2); c*=vg;',
    ' float scr=exp(-((vx-0.5)*1.7)*((vx-0.5)*1.7)*3.0-((vy-0.47)*3.0)*((vy-0.47)*3.0)); float sl=dot(c,vec3(0.2126,0.7152,0.0722)); float k=scr*(0.45+0.55*smoothstep(0.35,0.75,sl)); vec3 tgt=c*0.62; tgt=mix(tgt,vec3(dot(tgt,vec3(0.2126,0.7152,0.0722)))*vec3(1.08,0.98,0.86),0.35*smoothstep(0.6,0.95,sl)); c=mix(c,tgt,k);',
    ' c+=(h12(fc+fract(uTime)*91.7)-0.5)*0.016;',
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
  var pMain;
  try { pMain = program(FS_MAIN); } catch (e) { window.__genieSceneError = String(e); showPoster(); return; }

  var buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  // plate textures (2048x1024, power of two -> trilinear mips used for bloom / twinkle isolation)
  var tex = [], loaded = [];
  PLATES.forEach(function (name, k) {
    var tx = gl.createTexture(); tex.push(tx); loaded.push(false);
    gl.bindTexture(gl.TEXTURE_2D, tx);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, 1, 1, 0, gl.RGB, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0]));
    var img = new Image(); img.decoding = 'async';
    img.onload = function () {
      gl.bindTexture(gl.TEXTURE_2D, tx); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      loaded[k] = true;
    };
    img.onerror = function () { window.__genieSceneError = 'plate failed: ' + name; };
    img.src = 'media/plate-' + name + '.jpg';
  });

  function U(p, n) { return gl.getUniformLocation(p, n); }
  var uM = { cover: U(pMain, 'uCover'), time: U(pMain, 'uTime'), a: U(pMain, 'uA'), b: U(pMain, 'uB'), mix: U(pMain, 'uMix'), zoom: U(pMain, 'uZoom'),
             stars: U(pMain, 'uStars'), sheen: U(pMain, 'uSheen'), motes: U(pMain, 'uMotes'), bloom: U(pMain, 'uBloom'), galaxy: U(pMain, 'uGalaxy'), pan: U(pMain, 'uPan'),
             pa: U(pMain, 'uPA'), pb: U(pMain, 'uPB'), pal: U(pMain, 'uPAl'), circ: U(pMain, 'uCirc') };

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
  var PA = new Float32Array(24), PB = new Float32Array(24), PAL = new Float32Array(6);
  function ready(P) { return loaded[P.ia] && loaded[P.ib]; }
  function drawGL(t, P, ot) {
    var st = overlayState(ot);
    for (var i = 0; i < 6; i++) {
      var p = st.panels[i];
      PA[i * 4] = p[0]; PA[i * 4 + 1] = p[1]; PA[i * 4 + 2] = p[2]; PA[i * 4 + 3] = p[3];
      PB[i * 4] = p[4]; PB[i * 4 + 1] = p[5]; PB[i * 4 + 2] = p[6]; PB[i * 4 + 3] = p[7]; PAL[i] = p[8];
    }
    var cv = cover(W, H);
    gl.viewport(0, 0, W, H); gl.useProgram(pMain);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex[P.ia]); gl.uniform1i(uM.a, 0);
    gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, tex[P.ib]); gl.uniform1i(uM.b, 1);
    gl.uniform4f(uM.cover, cv[0], cv[1], cv[2], cv[3]);
    gl.uniform1f(uM.time, t); gl.uniform1f(uM.mix, P.mix); gl.uniform1f(uM.zoom, P.zoom);
    gl.uniform1f(uM.stars, P.stars); gl.uniform1f(uM.sheen, P.sheen); gl.uniform1f(uM.motes, P.motes); gl.uniform1f(uM.bloom, P.bloom); gl.uniform1f(uM.galaxy, P.galaxy);
    var vis = Math.min(1, (W / H) / (16 / 9)), maxPan = (1 - vis) * 0.5;
    gl.uniform1f(uM.pan, -maxPan * 0.82 * clamp(P.stars * 1.2, 0, 1));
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
                          plates: function () { return loaded.slice(); },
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
    var op = ready(P) ? P.opacity : 0;
    layer.style.opacity = op.toFixed(3);
    if (op > 0.001) {
      resize();
      var st = drawGL(t, P, ot);
      drawLines(st);
    }
    // fps + adaptive resolution
    frames.push(now); if (frames.length > 120) frames.shift();
    if (lastNow && !forcedQ && op > 0.001) {
      var dt = now - lastNow;
      if (dt > 22) { slow++; fast = 0; } else if (dt < 14) { fast++; slow = 0; } else { slow = fast = 0; }
      if (slow > 20 && q > qMin) { q = Math.max(qMin, q - 0.08); slow = 0; }
      if (fast > 120 && q < qMax) { q = Math.min(qMax, q + 0.05); fast = 0; }
    }
    lastNow = now;
  }
  raf = requestAnimationFrame(frame);
})();
