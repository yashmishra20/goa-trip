/* Goa '26 — the world behind the page.
   One full-screen WebGL fragment shader: a 3D Arabian Sea (perspective waves, sun glitter,
   sky reflection, fresnel), a sky that runs golden hour → sunset → dusk → night as you scroll,
   a sinking sun, then moon, stars and club searchlights over Vagator.
   The laterite headland + palms are crisp SVG layers on top, recoloured by the same clock.
   Cheap by design: renders at reduced resolution, caps fps on phones, pauses off-screen,
   and falls back to a CSS gradient if WebGL isn't available. */
(function () {
  "use strict";
  const root = document.documentElement;
  const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const small = innerWidth < 760;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const lerp = (a, b, t) => a + (b - a) * t;

  /* ---------- time of day from scroll ----------
     Each [data-tod] element pins a time (0 = high afternoon, .5 = golden hour,
     .7 = sunset, .85 = dusk, 1 = deep night). We interpolate between them by scroll position. */
  let marks = [];
  function measure() {
    marks = [...document.querySelectorAll("[data-tod]")].map(el => { const r = el.getBoundingClientRect(); return { y: r.top + scrollY + Math.min(r.height, innerHeight) * 0.35, t: +el.dataset.tod }; }).sort((a, b) => a.y - b.y);
  }
  function todAt(y) {
    if (!marks.length) return 0.5;
    if (y <= marks[0].y) return marks[0].t;
    for (let i = 1; i < marks.length; i++) if (y < marks[i].y) { const a = marks[i - 1], b = marks[i]; const k = (y - a.y) / (b.y - a.y); return lerp(a.t, b.t, k * k * (3 - 2 * k)); }
    return marks[marks.length - 1].t;
  }
  let tod = 0.5, todTarget = 0.5;
  const onScroll = () => { todTarget = todAt(scrollY + innerHeight * 0.5); };
  addEventListener("scroll", onScroll, { passive: true });
  addEventListener("resize", () => { measure(); onScroll(); });
  addEventListener("load", () => { measure(); onScroll(); });
  new ResizeObserver(() => { measure(); onScroll(); }).observe(document.body);
  setTimeout(() => { measure(); onScroll(); tod = todTarget; }, 50);

  /* ---------- CSS clock: palette for overlays (headland, palms, nav tint) ---------- */
  const mix = (c1, c2, t) => c1.map((v, i) => Math.round(lerp(v, c2[i], t)));
  const rgb = c => `rgb(${c[0]},${c[1]},${c[2]})`;
  const KEYS = [ // tod, cliff-back, cliff-front, palm
    [0.0, [148, 64, 38], [190, 82, 50], [64, 34, 22]],
    [0.5, [122, 46, 28], [181, 69, 42], [58, 26, 18]],
    [0.72, [84, 30, 34], [120, 40, 44], [36, 16, 20]],
    [0.86, [38, 20, 46], [52, 24, 58], [16, 8, 22]],
    [1.0, [20, 12, 30], [14, 8, 24], [5, 3, 10]]];
  // only the headland layer uses these colours: write them there (not on <html>, which would
  // restyle the whole page), and only when they actually change
  const land = document.getElementById("land"); let lastPaint = -1, wasNight = null;
  function paint(t) {
    if (Math.abs(t - lastPaint) < 0.002) return; lastPaint = t;
    let i = 1; while (i < KEYS.length - 1 && t > KEYS[i][0]) i++;
    const a = KEYS[i - 1], b = KEYS[i], k = clamp((t - a[0]) / (b[0] - a[0]), 0, 1);
    if (land) { land.style.setProperty("--cliff1", rgb(mix(a[1], b[1], k))); land.style.setProperty("--cliff2", rgb(mix(a[2], b[2], k))); land.style.setProperty("--palmc", rgb(mix(a[3], b[3], k))); }
    const night = t > 0.8; if (night !== wasNight) { wasNight = night; root.classList.toggle("is-night", night); }
  }

  /* ---------- WebGL ---------- */
  const cv = document.createElement("canvas");
  cv.id = "world"; cv.setAttribute("aria-hidden", "true");
  document.body.prepend(cv);
  const gl = /[?&]nogl/.test(location.search) ? null : cv.getContext("webgl", { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: "low-power", preserveDrawingBuffer: false });
  if (!gl) { root.classList.add("no-gl"); const f = () => { tod = lerp(tod, todTarget, 0.1); paint(tod); requestAnimationFrame(f); }; f(); return; }

  const VS = "attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}";
  const FS = `precision highp float;
uniform vec2 R;uniform float T,D,S;uniform vec2 M;
float h(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
// sky palettes: zenith, mid, horizon
vec3 skyCol(float y,float d){
  vec3 z0=vec3(.36,.62,.86),m0=vec3(.98,.80,.62),h0=vec3(1.,.70,.48);      // afternoon
  vec3 z1=vec3(.98,.85,.66),m1=vec3(1.,.62,.42),h1=vec3(.91,.35,.48);       // golden hour
  vec3 z2=vec3(.33,.20,.42),m2=vec3(.86,.36,.42),h2=vec3(1.,.48,.26);       // sunset
  vec3 z3=vec3(.10,.07,.22),m3=vec3(.26,.11,.34),h3=vec3(.55,.20,.40);      // dusk
  vec3 z4=vec3(.02,.015,.06),m4=vec3(.07,.035,.15),h4=vec3(.20,.07,.24);    // night
  vec3 z,m,hz;float k;
  if(d<.5){k=d/.5;z=mix(z0,z1,k);m=mix(m0,m1,k);hz=mix(h0,h1,k);}
  else if(d<.7){k=(d-.5)/.2;z=mix(z1,z2,k);m=mix(m1,m2,k);hz=mix(h1,h2,k);}
  else if(d<.85){k=(d-.7)/.15;z=mix(z2,z3,k);m=mix(m2,m3,k);hz=mix(h2,h3,k);}
  else{k=(d-.85)/.15;z=mix(z3,z4,k);m=mix(m3,m4,k);hz=mix(h3,h4,k);}
  float t=clamp(y,0.,1.);
  return t<.35?mix(hz,m,t/.35):mix(m,z,pow((t-.35)/.65,.8));
}
void main(){
  vec2 uv=gl_FragCoord.xy/R;float a=R.x/R.y;
  float hor=.40+S*.04;                       // horizon height (drifts a touch with scroll for parallax)
  float d=D;
  vec2 sunP=vec2(mix(.62,.56,d)*a, hor+mix(.30,-.10,smoothstep(.2,.8,d)));
  vec2 moonP=vec2(.86*a, hor+.47);
  vec3 col;
  vec2 q=vec2(uv.x*a,uv.y);
  if(uv.y>=hor){
    float y=(uv.y-hor)/(1.-hor);
    col=skyCol(y,d);
    // sun glow + disc
    float sd=length(q-sunP);
    vec3 sc=mix(vec3(1.,.95,.78),vec3(1.,.55,.25),smoothstep(.3,.75,d));
    col+=sc*(.55*exp(-sd*5.5)+.25*exp(-sd*1.6))*(1.-smoothstep(.78,.86,d));
    col=mix(col,sc*1.08,smoothstep(.075,.066,sd)*(1.-smoothstep(.8,.84,d)));
    // soft clouds (low bands), lit by the sun
    float c=n(vec2(q.x*2.2+T*.012,y*9.))*n(vec2(q.x*5.-T*.02,y*22.));
    col=mix(col,mix(vec3(1.,.82,.7),vec3(.35,.2,.4),smoothstep(.6,.95,d)),smoothstep(.22,.5,c)*.28*smoothstep(.05,.25,y)*(1.-smoothstep(.5,.8,y)));
    // night: stars, moon, club searchlights
    float night=smoothstep(.78,.95,d);
    if(night>0.){
      vec2 g=floor(q*vec2(160.,160.));float st=h(g);
      float tw=.6+.4*sin(T*2.+st*40.);
      col+=vec3(1.)*step(.9965,st)*tw*night*smoothstep(.05,.3,y);
      float md=length(q-moonP);
      col+=vec3(.95,.92,.85)*(smoothstep(.036,.03,md)+.18*exp(-md*9.))*night;
      for(int i=0;i<3;i++){float fi=float(i);
        vec2 o=vec2((.62+fi*.12)*a,hor);vec2 v=q-o;float ang=sin(T*.35+fi*2.1)*.55+fi*.12-.1;
        vec2 dir=vec2(sin(ang),cos(ang));float al=dot(v,dir);float pe=abs(dot(v,vec2(dir.y,-dir.x)));
        float beam=smoothstep(.018+al*.06,0.,pe)*step(0.,al)*exp(-al*1.6);
        col+=mix(vec3(1.,.18,.53),vec3(.45,.3,1.),fi*.5)*beam*.38*night;}
    }
  } else {
    // ---- 3D ocean: project the pixel onto a water plane
    float yb=hor-uv.y;                         // distance below horizon
    float z=.12/max(yb,.0008);                 // depth
    vec2 w=vec2((q.x-.5*a)*z*1.6, z*2.)+vec2(0.,T*.35);
    // wave normal from summed directional waves
    vec2 gr=vec2(0.);
    gr+=vec2(.7,.7)*cos(dot(w,vec2(.7,.7))*3.1+T*1.6)*.32;
    gr+=vec2(-.6,.8)*cos(dot(w,vec2(-.6,.8))*5.3+T*2.1)*.22;
    gr+=vec2(.2,1.)*cos(dot(w,vec2(.2,1.))*9.7+T*2.9)*.12;
    gr+=vec2(1.,.1)*cos(dot(w,vec2(1.,.1))*17.+T*3.7)*.07;
    gr+=(vec2(n(w*6.+T*.4),n(w*6.3-T*.5))-.5)*.18;
    vec3 N=normalize(vec3(-gr.x,1.,-gr.y)*vec3(1.,mix(5.,1.6,smoothstep(.0,.35,yb)),1.));
    vec3 V=normalize(vec3((q.x-.5*a)*.6,yb*1.2+.02,1.));
    float fres=pow(1.-max(dot(N,vec3(0,1,0)),0.),3.)*.85+.15;
    // reflected sky
    float ry=clamp(.15+N.z*.25+yb*.4,0.,1.);
    vec3 refl=skyCol(ry,d);
    vec3 deep=mix(mix(vec3(.04,.36,.40),vec3(.06,.20,.30),smoothstep(.5,.75,d)),vec3(.015,.03,.08),smoothstep(.8,1.,d));
    col=mix(deep,refl,clamp(fres+.25*(1.-yb*2.),0.,1.));
    // sun glitter path
    float sx=sunP.x, sh=1.-smoothstep(.8,.86,d);
    float path=exp(-pow((q.x-sx)/(.05+yb*.9),2.));
    float gl=pow(max(0.,n(w*vec2(9.,22.)+T*1.4)-.55)*2.2,3.);
    col+=mix(vec3(1.,.9,.6),vec3(1.,.5,.25),smoothstep(.3,.75,d))*path*(gl*1.6+.12)*sh;
    // moon path at night
    float night=smoothstep(.8,.95,d);
    col+=vec3(.8,.82,.9)*exp(-pow((q.x-moonP.x)/(.03+yb*.6),2.))*gl*.9*night;
    // neon on the water from the clubs
    col+=vec3(.9,.15,.5)*exp(-pow((q.x-.72*a)/(.08+yb),2.))*gl*.5*night;
    // horizon haze
    col=mix(col,skyCol(0.,d),exp(-yb*28.)*.75);
  }
  // film grain + vignette
  col+= (h(uv*R+T)-.5)*.025;
  col*=mix(1.,.72,pow(length(uv-.5)*1.15,2.2));
  gl_FragColor=vec4(pow(col,vec3(.98)),1.);
}`;
  function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
  let prog;
  try { prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog)); }
  catch (e) { console.warn("world shader", e); cv.remove(); root.classList.add("no-gl"); const f = () => { tod = lerp(tod, todTarget, 0.1); paint(tod); requestAnimationFrame(f); }; f(); return; }
  gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, "p"); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = n => gl.getUniformLocation(prog, n);
  const uR = U("R"), uT = U("T"), uD = U("D"), uS = U("S");

  // resolution: the sky is soft, so render it small and let CSS scale it up
  let scale = small ? 0.42 : 0.55;
  function size() {
    const w = Math.max(2, Math.round(innerWidth * scale)), h = Math.max(2, Math.round(innerHeight * scale));
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; gl.viewport(0, 0, w, h); }
  }
  size(); addEventListener("resize", size);

  // adaptive quality: if frames are slow, drop the resolution further
  let last = 0, acc = 0, frames = 0, visible = true, t0 = performance.now();
  const minDt = small ? 1000 / 30 : 1000 / 50;
  document.addEventListener("visibilitychange", () => { visible = !document.hidden; if (visible) requestAnimationFrame(loop); });
  // when a content panel covers the whole viewport the sea is hidden: drop to a trickle
  let covered = false, lastCheck = 0;
  const inPanel = (x, y) => { const e = document.elementFromPoint(x, y); return !!(e && e.closest(".sec>.wrap,.modal,.dsheet")); };
  function checkCover(now) {
    if (now - lastCheck < 250) return; lastCheck = now;
    const w = innerWidth, h = innerHeight;
    covered = inPanel(6, h * .3) && inPanel(w - 6, h * .3) && inPanel(6, h * .8) && inPanel(w - 6, h * .8) && inPanel(w / 2, h / 2);
  }
  function loop(now) {
    if (!visible) return;
    requestAnimationFrame(loop);
    checkCover(now);
    if (now - last < (covered ? 250 : minDt)) return;
    const dt = now - last; last = now;
    tod = lerp(tod, todTarget, reduce ? 1 : 0.08);
    paint(tod);
    const t = reduce ? 4 : (now - t0) / 1000;
    gl.uniform2f(uR, cv.width, cv.height); gl.uniform1f(uT, t); gl.uniform1f(uD, tod);
    gl.uniform1f(uS, clamp(scrollY / (document.body.scrollHeight || 1), 0, 1));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    // measure: average frame interval over 40 frames
    if (dt < 200 && !covered) { acc += dt; frames++; }
    if (frames === 40) { const avg = acc / frames; if (avg > minDt * 1.6 && scale > 0.26) { scale -= 0.08; size(); } acc = 0; frames = 0; }
  }
  requestAnimationFrame(loop);
})();
