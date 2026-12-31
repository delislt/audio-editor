/*! @glass-hq/liquid-glass 0.1.3, MIT, (c) 2026 Glass HQ, https://github.com/Glass-HQ/liquid-glass. Bundled by build.mjs. */
var{PI:oe,abs:_t,cos:ci,exp:di,max:fi,min:pi,sign:gi,sin:mi,sqrt:xi,tanh:he}=Math,_=class{value;target;velocity=0;timing;constructor(t,e){this.value=this.target=t,this.timing=e}to(t,e=this.timing,i=0){this.timing=e,this.velocity+=(t-this.target)*(2*oe/e[0])**2*i,this.target=t}jump(t){this.value=this.target=t,this.velocity=0}step(t,e=.001){let[i,n]=this.timing,a=2*oe/i,s=n*a,r=this.value-this.target,l=this.velocity+s*r,o=di(-s*t);if(n<1){let h=a*xi(1-n*n),[u,c]=[ci(h*t),mi(h*t)],d=r*u+l/h*c;this.value=this.target+o*d,this.velocity=o*(l*u-h*r*c-s*d)}else{let h=r+l*t;this.value=this.target+o*h,this.velocity=o*(l-s*h)}return _t(this.value-this.target)>e||_t(this.velocity)>e*10||(this.jump(this.target),!1)}},D=(t,e=0,i=1)=>pi(i,fi(e,t)),z=(t,e,i)=>t+(e-t)*i,Kt=(t,e=1)=>gi(t)*12*e*(1-1/(.55*_t(t)/12+1));function ft(t,e,i){let n=(i-e)/3;return t<e?e+n*he(.55*(t-e)/n):t>i?i+n*he(.55*(t-i)/n):t}var Vt=()=>matchMedia("(prefers-reduced-motion: reduce)").matches,{abs:Rt,hypot:vi,max:St,min:Q,sign:ue}=Math,Xt=.5;function ce(t,e){let i=D((Q(t,e)-44)/116),n=D((St(t,e)-44)/116),a=St(t,e)<120;return{lift:a?16:z(16,4,i),stiffness:a?2e3:z(6e3,24e3,i),inside:.25,held:[z(.262,.314,n),.625],free:[z(.4,.36,n),z(.375,.6,n)],glow:a?1:z(1,0,i),glowAround:a?1:z(.3,.2,i)}}var Be=class{scaleX=new _(1,[.3,1]);scaleY=new _(1,[.3,1]);x=new _(0,[.3,1]);y=new _(0,[.3,1]);to([t,e,i,n],a){this.scaleX.to(t,a),this.scaleY.to(e,a),this.x.to(i,a),this.y.to(n,a)}step(t){return[this.scaleX.step(t,1e-5),this.scaleY.step(t,1e-5),this.x.step(t,.01),this.y.step(t,.01)].includes(!0)}};var _e=class extends Be{#e=new _(0,[.1,1]);#t=new _(0,[.1,1]);#i=new _(1,[.5,1]);#a=new _(0,[.15,1]);#n=new _(0,[.15,1]);#l=ce(44,44);#r=[44,44];#s;#o=1;#u=0;get held(){return this.#s!==void 0}press(t,e,i,n,a=ce(e,i)){this.#l=a,this.#o=n?Xt:1,this.#u=a.lift*(n?Xt*Q(1,Q(e,i)/44):1),this.#r=[e,i],this.#s=t,this.#t.value<.01&&(this.#a.jump(t.x),this.#n.jump(t.y)),this.#i.jump(1),this.#e.to(1,[.1,1]),this.#t.to(1,[.1,1]),this.move(t)}move(t){if(!this.#s)return;let[e,i]=this.#r,{stiffness:n,held:a,inside:s}=this.#l,r={x:D(t.x,0,e),y:D(t.y,0,i)},l=t.x-this.#s.x,o=t.y-this.#s.y;if(this.#a.to(r.x),this.#n.to(r.y),vi(l,o)>50&&(this.#t.to(.5,[.5,1]),this.#i.to(2)),Vt())return;let h=(f,p)=>this.#o*(Rt(f)-(1-s)*Rt(p))/n,u=h(l,r.x-this.#s.x),c=h(o,r.y-this.#s.y),d=1+this.#u/St(e,i);this.to([d+u-c,d+c-u,e*ue(l)*u,i*ue(o)*c],a)}release(){this.#s=void 0,this.to([1,1,0,0],this.#l.free),this.#e.to(0,[.5,1]),this.#t.to(0,[.5,1]),this.#i.to(4)}get light(){if(this.#e.value<.002&&this.#t.value<.002)return;let[t,e]=this.#r;return{amount:this.#l.glowAround*this.#t.value,fill:this.#l.glow*this.#e.value,x:this.#a.value,y:this.#n.value,radius:Q(160,1.5*Q(t,e))/2*this.#i.value}}step(t){let e=[this.#e,this.#t,this.#i,this.#a,this.#n].map(i=>i.step(t,.002));return[super.step(t),...e].includes(!0)}},Xe=class extends Be{#e;#t;#i={x:0,y:0};#a=0;follow(t,e,i,n,a){if(Vt()||(this.#a+=a,this.#a<.0033))return;this.#n(t,this.#a),this.#a=0;let s=D((Q(e,i)-37)/33),r=z(2e3,2500,s),l=z(10,100,s),[o,h]=[z(.9,.75,s),z(1.1,1.15,s)],u=S=>[St(o,1-l/S),Q(h,1+l/S)],[c,d]=u(e),[f,p]=u(i),x=this.#i.x/r,g=this.#i.y/r,y=ft(1+x*(d-1),c,d),v=ft(1+x*(f-1),f,p),w=ft(1+g*(p-1),f,p),m=ft(1+g*(c-1),c,d),k=this.#t??{x:0,y:0},T=S=>S<0?-1:1;this.to([y+m-1,v+w-1,(1-y)*e*T(k.x)/2,(1-w)*i*T(k.y)/2],[z(.444,.5,s),n?z(.56,.9,s):z(.56,1,s)])}#n(t,e){if(e>.05||!this.#e){this.#e=t,this.#t=void 0,this.#i={x:0,y:0};return}let i=this.#e;this.#e={x:z(i.x,t.x,.3),y:z(i.y,t.y,.3)};let n={x:(this.#e.x-i.x)/e,y:(this.#e.y-i.y)/e},a=this.#t;this.#t=a?{x:z(a.x,n.x,.3),y:z(a.y,n.y,.3)}:n;let s=(l,o)=>(Rt(l)-Rt(o))/e,r={x:s(this.#t.x,a?.x??0),y:s(this.#t.y,a?.y??0)};this.#i=a?{x:z(this.#i.x,r.x,.3),y:z(this.#i.y,r.y,.3)}:r}},Jt=t=>t.pointerType==="mouse",Qt=t=>Jt(t)?Xt:1,Ie=t=>getComputedStyle(t).direction==="rtl",yi=150;function Zt(t,e){let i,n,a=0,{signal:s,abort:r}=(function(){let l=new AbortController;return{signal:l.signal,abort:()=>l.abort()}})();t.addEventListener("pointerdown",l=>{if(i!==void 0||l.button!==0)return;let o=t.getBoundingClientRect(),h=o.width/t.offsetWidth||1;n=({clientX:u,clientY:c})=>({x:(u-o.x)/h,y:(c-o.y)/h}),e.down(n(l),l)!==!1&&(i=l.pointerId,a=l.timeStamp,l.pointerType==="touch"&&Lt(!0))},{signal:s}),t.addEventListener("touchmove",l=>{i!==void 0&&l.cancelable&&l.timeStamp-a>yi&&l.preventDefault()},{signal:s,passive:!1}),window.addEventListener("pointermove",l=>{l.pointerId===i&&e.move?.(n(l),l)},{signal:s,passive:!0});for(let l of["pointerup","pointercancel"])window.addEventListener(l,o=>{o.pointerId===i&&(i=void 0,Lt(!1),e.up(n(o),l==="pointercancel"))},{signal:s});return()=>{r(),i!==void 0&&Lt(!1)}}var de;function Lt(t){let e=document.documentElement;clearTimeout(de),t?e.setAttribute("data-lg-held",""):e.hasAttribute("data-lg-held")&&(de=setTimeout(()=>e.removeAttribute("data-lg-held"),300))}var De=class{#e;#t;constructor(t){this.#e=t}apply({scaleX:t,scaleY:e,x:i,y:n}){let{style:a}=this.#e;if(t.value===1&&e.value===1&&i.value===0&&n.value===0){this.#t&&(a.scale=a.translate=""),this.#t=void 0;return}if(!this.#t){let[l="0px",o="0px"]=getComputedStyle(this.#e).translate.replace("none","0px").split(" ");this.#t=[l,o]}let[s,r]=this.#t;a.scale=`${t.value} ${e.value}`,a.translate=`calc(${s} + ${i.value*t.value}px) calc(${r} + ${n.value*e.value}px)`}};function te(t,e,i){let n=new _e,a=new De(e),s,r=o=>{let h=n.step(o);return a.apply(n),i(n.light),!h&&!n.held&&(s?.(),s=void 0),h},l=Zt(e,{down(o,h){if(e.matches(":disabled, [aria-disabled=true]"))return!1;s??=t.drive(e),e.setAttribute("data-lg-pressed",""),n.press(o,e.offsetWidth,e.offsetHeight,Jt(h)),t.animate(r)},move(o){n.move(o),t.animate(r)},up(){e.removeAttribute("data-lg-pressed"),n.release(),t.animate(r)}});return()=>{l(),s?.()}}var wi=0,He=()=>++wi,Fe=t=>t instanceof HTMLVideoElement?t.currentSrc:"",fe=t=>t instanceof HTMLCanvasElement&&!t.closest("[data-lg-still]"),We=new WeakMap,bi=t=>We.get(t)!==Fe(t),ki=class{#e;#t;#i=new Map;constructor(t,e){this.#e=t,this.#t=e}get restless(){return[...this.#i.keys()].some(fe)}idOf(t){return this.#i.get(t).id}watch(t){let e=new Set(this.#i.keys());for(let i of t){if(e.delete(i)||this.#i.has(i))continue;let n={id:He(),fresh:!0,callback:0};this.#i.set(i,n),i instanceof HTMLVideoElement&&(n.fresh=i.readyState>=i.HAVE_CURRENT_DATA,this.#n(i,n))}for(let i of e)this.#a(i)}reset(){this.watch([])}send(){for(let[t,e]of this.#i){if(!e.fresh)continue;e.fresh=fe(t);let{width:i,height:n}=Ne(t);if(i!==0&&n!==0)try{this.#e.setImage(e.id,t,i,n)}catch(a){if(!(a instanceof DOMException&&a.name==="SecurityError"))throw a;We.set(t,Fe(t)),this.#a(t),console.warn("[liquid-glass] This can't be shown under glass, because it shows something of another site that doesn't allow it (CORS). Set `crossorigin` where that is loaded:",t)}}}#a(t){let{id:e,callback:i}=this.#i.get(t);t instanceof HTMLVideoElement&&t.cancelVideoFrameCallback(i),this.#e.dropImage(e),this.#i.delete(t)}#n(t,e){e.callback=t.requestVideoFrameCallback(()=>{e.fresh=!0,this.#n(t,e),this.#t()})}},Ne=t=>t instanceof HTMLVideoElement?{width:t.videoWidth,height:t.videoHeight}:{width:t.width,height:t.height},B=t=>Number.parseFloat(t)||0,ht=(t,e)=>t.x<e.x+e.width&&e.x<t.x+t.width&&t.y<e.y+e.height&&e.y<t.y+t.height,W=(t,[e,i,n,a])=>({x:t.x+a,y:t.y+e,width:Math.max(0,t.width-a-i),height:Math.max(0,t.height-e-n)}),V=(t,e)=>["Top","Right","Bottom","Left"].map(i=>B(e==="border"?t[`border${i}Width`]:t[`padding${i}`]));function U(t,e){let i=[],n=0,a="",s="";for(let r of t)a?a=r===a?"":a:r==='"'||r==="'"?a=r:r==="("?n++:r===")"&&n--,r===e&&n===0&&!a?(s.trim()&&i.push(s.trim()),s=""):s+=r;return s.trim()&&i.push(s.trim()),i}var Mi={left:"0%",top:"0%",center:"50%",right:"100%",bottom:"100%"};function X(t,e){let i=0,n=1;for(let[a,s,r]of(Mi[t]??t).matchAll(/(-?[\d.]+(?:e-?\d+)?)(px|%)?|\s[+-]\s/g))s===void 0?n=a.includes("-")?-1:1:i+=n*Number(s)*(r==="%"?e/100:1);return i}function ct(t,{width:e,height:i},n){let a=[t.borderTopLeftRadius,t.borderTopRightRadius,t.borderBottomRightRadius,t.borderBottomLeftRadius];if(a.every(c=>c==="0px"))return[];let s=a.map(c=>{let[d="0",f=d]=c.split(" "),p=x=>x.endsWith("%")?1:n;return[X(d,e)*p(d),X(f,i)*p(f)]}),[r,l,o,h]=s,u=Math.min(1,e/Math.max(r[0]+l[0],o[0]+h[0],1e-6),i/Math.max(r[1]+h[1],l[1]+o[1],1e-6));return s.map(([c,d])=>[c*u,d*u])}var pt=(t,e)=>t.map(([i,n])=>[i>0?Math.max(0,i+e):0,n>0?Math.max(0,n+e):0]);function Ye(t,e){return t==="none"?[]:U(t,",").map(i=>{let n=[],a=[],s=!1;for(let u of U(i," "))u==="inset"?s=!0:/^-?[\d.]/.test(u)?n.push(B(u)*e):a.push(u);let[r=0,l=0,o=0,h=0]=n;return{inset:s,x:r,y:l,blur:o,spread:h,color:a.join(" ")}})}var J=t=>t==="transparent"||/^rgba\(.*,\s*0\)$|\/\s*0(?:\.0+)?%?\s*\)$/.test(t),Ri=t=>t.startsWith("rgb(")&&!t.includes("/");function Si(t){let e=Number(t.zoom)||1,i=0;if(t.transform!=="none"){let{a:n,b:a}=new DOMMatrixReadOnly(t.transform);e*=Math.hypot(n,a),i+=Math.atan2(a,n)}return t.scale!=="none"&&(e*=B(t.scale)),t.rotate!=="none"&&(i+=B(t.rotate)*Math.PI/180),{scale:e,angle:i}}function pe(t){let e=t.backdropFilter||t.getPropertyValue("-webkit-backdrop-filter");if(!e||e==="none")return null;let i=0,n=[1,0,0,0,0,1,0,0,0,0,1,0];for(let[,a,s=""]of e.matchAll(/([a-z-]+)\(([^)]*)\)/g)){let r=Number.parseFloat(s)/(s.endsWith("%")?100:1);if(a==="blur")i=r;else if(a==="brightness")n=n.map(l=>l*r);else if(a==="contrast")n=n.map((l,o)=>l*r+(o%4==3?(1-r)/2:0));else if(a==="saturate"||a==="grayscale"){let l=a==="saturate"?r:1-r,o=u=>.213*n[u]+.715*n[u+4]+.072*n[u+8],h=[o(0),o(1),o(2),o(3)];n=n.map((u,c)=>u*l+h[c%4]*(1-l))}}return{radius:i,color:n}}var it=new Map,ge=new Set,Ue=()=>{};function Ei(t){Ue=t}function ee(t){let e=it.get(t);if(e!==void 0)return e;if(it.size>500)for(let n of[...it.keys()].slice(0,100))it.delete(n);it.set(t,null);let i=new Image;return t.startsWith("data:")||(i.crossOrigin="anonymous"),i.src=t,i.decode().then(()=>{if(!Ge(i))return me(t,"it holds a <foreignObject>");it.set(t,i),Ue()},()=>me(t,"its server doesn't allow it (CORS)")),null}function me(t,e){ge.has(t)||(ge.add(t),console.warn(`[liquid-glass] This image can't be shown under glass, because ${e}: `+t.slice(0,200)))}var xe=new WeakMap;function Ge(t){let e=t.currentSrc,i=xe.get(t);if(i?.source===e)return i.ok;let n=new OffscreenCanvas(1,1).getContext("2d",{willReadFrequently:!0});n.drawImage(t,0,0,1,1);let a=!0;try{n.getImageData(0,0,1,1)}catch{a=!1}return xe.set(t,{source:e,ok:a}),a}function Ti(t){return!t.complete||t.naturalWidth===0?null:Ge(t)?t:ee(t.currentSrc)}function ve(t,e,i,n){let a=Math.min(e.width/i,e.height/n),s={contain:a,cover:Math.max(e.width/i,e.height/n),none:1,"scale-down":Math.min(1,a)}[t.objectFit];if(s===void 0)return e;let[r="50%",l="50%"]=U(t.objectPosition," "),o={width:i*s,height:n*s};return{x:e.x+X(r,e.width-o.width),y:e.y+X(l,e.height-o.height),...o}}var Ai="fill fill-opacity fill-rule stroke stroke-width stroke-opacity stroke-linecap stroke-linejoin stroke-dasharray stroke-dashoffset opacity color stop-color stop-opacity clip-rule visibility font-family font-size font-weight text-anchor".split(" "),It=new WeakMap;function Ci(t){let e=t instanceof Element?t:t.parentElement;for(let i=e?.closest("svg");i;i=i.parentElement?.closest("svg"))It.delete(i)}function Li(t,e){let i=t.clientWidth||t.getBoundingClientRect().width,n=t.clientHeight||t.getBoundingClientRect().height,a=[i,n,e.color,e.fill,e.stroke,e.strokeWidth].join(),s=It.get(t);return s?.look!==a&&(s={look:a,source:Oi(t,i,n)},It.set(t,s)),ee(s.source)}function Oi(t,e,i){let n=t.cloneNode(!0),a=[t,...t.querySelectorAll("*")];for(let[l,o]of[n,...n.querySelectorAll("*")].entries()){let h=a[l],u=getComputedStyle(h);l===0&&o.removeAttribute("style");for(let c of Ai)o.style.setProperty(c,u.getPropertyValue(c));u.display==="none"&&(o.style.display="none"),l>0&&!h.hasAttribute("transform")&&u.transform!=="none"&&(o.style.transform=u.transform,o.style.transformOrigin=u.transformOrigin,o.style.transformBox=u.transformBox)}n.setAttribute("xmlns","http://www.w3.org/2000/svg"),n.setAttribute("width",String(e)),n.setAttribute("height",String(i)),n.style.opacity="1";let s=new Set([...n.outerHTML.matchAll(/(?:url\(["'&quot;]*|href=")#([\w-]+)/g)].map(l=>l[1]));for(let l of s){let o=document.getElementById(l);o&&!t.contains(o)&&!o.contains(t)&&n.prepend(o.cloneNode(!0))}let r=new XMLSerializer().serializeToString(n);return`data:image/svg+xml;charset=utf-8,${encodeURIComponent(r)}`}var $i=0,Pi=class{id=++$i;x=0;y=0;scaleX=1;scaleY=1;opacity=1;slackX=0;slackY=0;moving=!1;outer;turned=!1;drawnX=0;drawnY=0;drawnScaleX=1;drawnScaleY=1;element;#e;constructor(t,e){this.element=t,this.#e=e}get own(){return this.element instanceof HTMLElement&&!this.turned}measure(){let{element:t}=this,e=t.getBoundingClientRect(),i=(n,a)=>a>0&&Math.abs(a-n)>.5?n/a:1;this.own&&(this.scaleX=i(e.width,t.offsetWidth),this.scaleY=i(e.height,t.offsetHeight)),this.x=e.x,this.y=e.y,this.#e&&t!==document.documentElement&&(this.x+=(t.clientLeft-t.scrollLeft)*this.scaleX,this.y+=(t.clientTop-t.scrollTop)*this.scaleY),this.opacity=(this.outer?.opacity??1)*(this.moving?Number(getComputedStyle(t).opacity):1)}into(t){return{x:(t.x-this.x)/this.scaleX,y:(t.y-this.y)/this.scaleY,width:t.width/this.scaleX,height:t.height/this.scaleY}}outOf(t){return{x:t.x*this.scaleX+this.x,y:t.y*this.scaleY+this.y,width:t.width*this.scaleX,height:t.height*this.scaleY}}get strayed(){if(this.scaleX>2*this.drawnScaleX||this.scaleY>2*this.drawnScaleY)return!0;let t=(e,i)=>Math.abs(e)>Math.max(1,i-96);return this.#e||this.moving?t(this.x-this.drawnX,this.slackX)||t(this.y-this.drawnY,this.slackY):!1}},nt=256,zi=class{moving=new Set;#e=new Set;#t=new WeakMap;#i=new WeakMap;#a=new WeakMap;get used(){return this.#e}begin(){this.#e=new Set}root(){let t=document.documentElement,e=this.#n(this.#i,t,!0,void 0,!1);return e.slackX=t.scrollWidth>t.clientWidth?nt:0,e.slackY=t.scrollHeight>t.clientHeight?nt:0,e}of(t,e,i,n){let a=this.moving.has(t);if(!a&&e.position!=="fixed"&&e.position!=="sticky")return i;let s=this.#n(this.#t,t,!1,i,n,a),r=e.position==="fixed"&&!a;return s.slackX=r?0:i.slackX+(a?nt:0),s.slackY=r?0:i.slackY+(a?nt:0),s}content(t,e,i,n){let a=o=>o==="auto"||o==="scroll",s=a(e.overflowX)&&t.scrollWidth>t.clientWidth,r=a(e.overflowY)&&t.scrollHeight>t.clientHeight;if(!s&&!r||t===document.documentElement||t===document.scrollingElement)return i;let l=this.#n(this.#i,t,!0,i,n);return l.slackX=i.slackX+(s?nt:0),l.slackY=i.slackY+(r?nt:0),l}#n(t,e,i,n,a,s=!1){let r=t.get(e);return r||(r=new Pi(e,i),t.set(e,r)),r.moving=s,r.turned=a,r.outer=n,r.measure(),r.drawnX=r.x,r.drawnY=r.y,r.drawnScaleX=r.scaleX,r.drawnScaleY=r.scaleY,this.#e.add(r),r}reachOf(t,e){let i=this.#l(t,e);return i?{x:e.x-i[3],y:e.y-i[0],width:e.width+i[1]+i[3],height:e.height+i[0]+i[2]}:null}forget(t){for(let e=t;e;e=e.parentNode??(e instanceof ShadowRoot?e.host:null))e instanceof Element&&this.#a.delete(e)}forgetAll(){this.#a=new WeakMap}#l(t,e){let i=this.#a.get(t);if(i&&i.width===e.width&&i.height===e.height)return i.out;let n=this.#r(t,e);return this.#a.set(t,{width:e.width,height:e.height,out:n}),n}#r(t,e){let i=[0,0,0,0],n=getComputedStyle(t);if(n.display==="none"||t instanceof SVGElement)return i;if(n.position==="fixed"||n.display==="contents"||this.moving.has(t))return null;if(n.overflowX!=="visible"&&n.overflowY!=="visible")return i;let[a,s,r,l]=[0,0,0,0];t instanceof HTMLElement&&(s=Math.max(0,t.scrollWidth-t.clientWidth),r=Math.max(0,t.scrollHeight-t.clientHeight));let o=!0;for(let h of(t.shadowRoot??t).children){let u=h.getBoundingClientRect(),c=this.#l(h,u);c?(u.width!==0||u.height!==0)&&(a=Math.max(a,e.y-u.y+c[0]),s=Math.max(s,u.right-e.x-e.width+c[1]),r=Math.max(r,u.bottom-e.y-e.height+c[2]),l=Math.max(l,e.x-u.x+c[3])):o=!1}return o?[a,s,r,l]:null}},je=t=>t.includes("gradient("),{PI:st,SQRT2:ye,abs:at,cos:we,hypot:be,max:N,min:ke,sin:Me}=Math,Bi={deg:st/180,grad:st/200,rad:1,turn:2*st},Et=(t="")=>/^-?[\d.]/.test(t);function Dt(t){return Number.parseFloat(t)*(Bi[t.replace(/^[-\d.e]+/,"")]??1)}var gt,mt=new Map;function Ht(t){let e=mt.get(t);if(!e){(gt??=new OffscreenCanvas(1,1).getContext("2d",{willReadFrequently:!0})).clearRect(0,0,1,1),gt.fillStyle=t,gt.fillRect(0,0,1,1);let[i=0,n=0,a=0,s=0]=gt.getImageData(0,0,1,1).data;e=[i/255,n/255,a/255,s/255],mt.size>1e3&&mt.clear(),mt.set(t,e)}return e}var _i=t=>t<=.04045?t/12.92:((t+.055)/1.055)**2.4,Xi=t=>t<=.0031308?t*12.92:1.055*t**(1/2.4)-.055,Tt=(t,e)=>t.map(i=>i[0]*e[0]+i[1]*e[1]+i[2]*e[2]),Ii=[[.4122214708,.5363325363,.0514459929],[.2119034982,.6806995451,.1073969566],[.0883024619,.2817188376,.6299787005]],Di=[[.2104542553,.793617785,-.0040720468],[1.9779984951,-2.428592205,.4505937099],[.0259040371,.7827717662,-.808675766]],Hi=[[1,.3963377774,.2158037573],[1,-.1055613458,-.0638541728],[1,-.0894841775,-1.291485548]],Fi=[[4.0767416621,-3.3077115913,.2309699292],[-1.2684380046,2.6097574011,-.3413193965],[-.0041960863,-.7034186147,1.707614701]],Re=t=>Tt(Di,Tt(Ii,t.slice(0,3).map(_i)).map(Math.cbrt)),Wi=t=>Tt(Fi,Tt(Hi,t).map(e=>e**3)).map(e=>Xi(N(0,e)));function Se(t,e,i,n){let a=t[3]+(e[3]-t[3])*i,[s,r]=n?[Re(t),Re(e)]:[t,e],l=[0,1,2].map(c=>(s[c]*t[3]*(1-i)+r[c]*e[3]*i)/N(a,1e-6)),[o,h,u]=(n?Wi(l):l).map(c=>c*255);return`rgb(${o} ${h} ${u} / ${a})`}function Ni(t,e,i){let n=[];for(let s of t){let r=U(s," "),l=r.filter(Et),o=r.find(u=>!Et(u));if(!o)continue;let h=l.length>0?l.map(u=>i&&!u.endsWith("%")?Dt(u)/(2*st):X(u,e)/e):[void 0];for(let u of h)n.push({color:Ht(o),at:u})}if(n.length===0)return[];n[0].at??=0,n.at(-1).at??=1;let a=0;for(let s=1;s<n.length;s++){let r=n[s];if(r.at===void 0)continue;let l=n[a].at;r.at=N(r.at,l);for(let o=a+1;o<s;o++)n[o].at=l+(r.at-l)*(o-a)/(s-a);a=s}return n}function qe(t,e,i){let{width:n,height:a}=i,[,s,r,l=""]=/^(repeating-)?(\w+)-gradient\((.*)\)$/s.exec(e.trim())??[];if(!r||n<=0||a<=0)return null;let o=U(l,","),h=U(o[0]??""," "),u=Et(h[0])||/^(to|at|from|in|circle|ellipse|closest|farthest)/.test(o[0]),c=u?h:[];u&&o.shift();let d=c.indexOf("in"),f=d>=0&&/^okl/.test(c[d+1]??"");d>=0&&c.splice(d,c[d+3]==="hue"?4:2);let p=c.indexOf("at"),[x="center",g="center"]=p<0?[]:c.slice(p+1),y=i.x+X(x,n),v=i.y+X(g,a),w=p<0?c:c.slice(0,p),m,k=1,T;if(r==="linear"){let M=st;if(w[0]==="to"){let E=w.includes("right")?1:w.includes("left")?-1:0,$=w.includes("bottom")?1:w.includes("top")?-1:0;M=E&&$?Math.atan2(E*a,-$*n):Math.atan2(E,-$)}else w[0]&&(M=Dt(w[0]));m=at(n*Me(M))+at(a*we(M)),T=(E,$)=>{let b=R=>[i.x+n/2+Me(M)*m*(R-.5),i.y+a/2-we(M)*m*(R-.5)];return t.createLinearGradient(...b(E),...b($))}}else if(r==="conic"){m=1;let M=w[0]==="from"?Dt(w[1]??"0"):0;T=()=>t.createConicGradient(M-st/2,y,v)}else{let M=w.filter(Et),E=w.includes("circle")||M.length===1&&!w.includes("ellipse"),$=!w.some(ut=>ut.startsWith("closest")),b=w.some(ut=>ut.endsWith("side")),R=$?N:ke,I=R(at(y-i.x),at(i.x+n-y)),F=R(at(v-i.y),at(i.y+a-v)),et;M[0]?(m=X(M[0],n),et=E?m:X(M[1]??M[0],a)):E?m=et=b?R(I,F):be(I,F):[m,et]=b?[I,F]:[I*ye,F*ye],m=N(m,.001),k=N(et,.001)/m,T=(ut,ui)=>t.createRadialGradient(y,v,N(0,ut)*m,y,v,ui*m)}let S=Ni(o,m,r==="conic");if(S.length===0)return null;let P=ke(0,S[0].at),L=N(1,S.at(-1).at);if(s){let M=S[0].at,E=S.at(-1).at-M;if(r==="radial"&&(L=be(n,a*k)/m),[P,L]=[0,N(1,L)],E>1e-4&&L/E<2e3){let $=S;S=[];for(let b=Math.floor(-M/E);M+b*E<L;b++)for(let R of $)S.push({color:R.color,at:R.at+b*E})}}r==="conic"&&([P,L]=[0,1]);let O=T(P,L),C=(M,E)=>{let $=(M-P)/(L-P);$>=0&&$<=1&&O.addColorStop($,E)};for(let[M,E]of S.entries()){let $=S[M+1];if(C(E.at,Se(E.color,E.color,0,!1)),!$)continue;let b=!f&&E.color[3]===$.color[3];for(let R=1;!b&&R<8;R++)C(E.at+($.at-E.at)*R/8,Se(E.color,$.color,R/8,f))}return{style:O,squash:k,centre:v}}function Yi(t,e,i){let n=qe(t,e,i);if(!n)return;let{style:a,squash:s,centre:r}=n;t.save(),t.beginPath(),t.rect(i.x,i.y,i.width,i.height),t.clip(),t.translate(0,r),t.scale(1,s),t.translate(0,-r),t.fillStyle=a,t.fillRect(i.x,r+(i.y-r)/s,i.width,i.height/s),t.restore()}var Ui={"50%":"ultra-condensed","62.5%":"extra-condensed","75%":"condensed","87.5%":"semi-condensed","112.5%":"semi-expanded","125%":"expanded","150%":"extra-expanded","200%":"ultra-expanded"};function Gi(t,e){let i=t.textDecorationLine;return i==="none"||i===""?e:[...e,{line:i,color:t.textDecorationColor,thickness:t.textDecorationThickness,offset:B(t.textUnderlineOffset)}]}function Ot(t,e){let i=B(t.fontSize),n={font:`${t.fontStyle.split(" ")[0]} ${t.fontWeight} ${i}px ${t.fontFamily}`,size:i,color:t.webkitTextFillColor||t.color,direction:t.direction,letterSpacing:t.letterSpacing==="normal"?"0px":t.letterSpacing,wordSpacing:B(t.wordSpacing),kerning:t.fontKerning,stretch:Ui[t.fontStretch]??"normal",caps:t.fontVariantCaps,transform:t.textTransform,keepsSpace:/pre|break-spaces/.test(t.whiteSpace)&&t.whiteSpace!=="pre-line",tabSize:B(t.tabSize)||8,justified:t.textAlign==="justify",hyphenates:t.hyphens==="auto",shadows:Ye(t.textShadow,1).filter(a=>!J(a.color)),decorations:e};return{...n,key:JSON.stringify(n)}}var ji,At=()=>ji??=new OffscreenCanvas(1,1).getContext("2d"),Ft=new Map;function qi(){Ft.clear(),Nt=new WeakMap}function Ki({font:t}){let e=Ft.get(t);if(!e){At().font=t;let{fontBoundingBoxAscent:i,fontBoundingBoxDescent:n}=At().measureText("x");e={ascent:i,descent:n},Ft.set(t,e)}return e}function Ke(t,e){t.font=e.font,t.direction=e.direction,t.letterSpacing=e.letterSpacing,t.wordSpacing=`${e.wordSpacing}px`,t.fontKerning=e.kerning,t.fontStretch=e.stretch,t.fontVariantCaps=e.caps}function Wt(t,e){return Ke(At(),e),At().measureText(t).width}function Ve(t,e){let i=t;switch(i=e.keepsSpace?i.replace(/\r?\n/g,"").replace(/\t/g," ".repeat(e.tabSize)):i.replace(/[\t\n\r\f ]+/g," ").trim(),i=i.replaceAll("\xAD",""),e.transform){case"uppercase":return i.toUpperCase();case"lowercase":return i.toLowerCase();case"capitalize":return i.replace(/(^|[\s\p{P}])(\p{Ll})/gu,(n,a,s)=>a+s.toUpperCase());default:return i}}var G,Nt=new WeakMap;function Vi(t,e,i,n){(G??=document.createRange()).selectNodeContents(t);let a=[];for(let o of G.getClientRects()){if(o.width<=0||o.height<=0)continue;let h=a.at(-1);if(h&&kt(h.bottom,o.bottom)-dt(h.top,o.top)>o.height/2)h.left=kt(h.left,o.left),h.right=dt(h.right,o.right),h.top=kt(h.top,o.top),h.bottom=dt(h.bottom,o.bottom);else{let{left:u,right:c,top:d,bottom:f}=o;a.push({left:u,right:c,top:d,bottom:f})}}if(a.length===0)return[];let{data:s}=t,r=`${s} ${a.map(o=>((o.right-o.left)/i.scaleX/n).toFixed(1)).join()} ${e.key}`,l=Nt.get(t);if(l?.shape!==r){let o=a.length===1?[0]:Ji(t,a);l={shape:r,texts:o.map((h,u)=>{let c=s.slice(h,o[u+1]),d=Ve(c,e);if(u===0&&!e.keepsSpace&&/^\s/.test(c)&&(function(p,x){return G.setStart(p,x),G.setEnd(p,1),G.getBoundingClientRect().width})(t,0)>0)return` ${d}`;let f=s[o[u+1]??-1]??"";return(c.endsWith("\xAD")||e.hyphenates&&/\p{L}$/u.test(c))&&/\p{L}/u.test(f)?`${d}-`:d})},Nt.set(t,l)}return a.map(({left:o,right:h,top:u,bottom:c},d)=>({...i.into({x:o,y:u,width:h-o,height:c-u}),text:l.texts[d]}))}function Ji(t,e){let{data:i}=t,n=s=>{for(let r=s;r<i.length;r++){if(/\s/.test(i[r]))continue;let l=i.codePointAt(r)>65535?2:1;G.setStart(t,r),G.setEnd(t,kt(i.length,r+l));let o=G.getBoundingClientRect();if(o.height<=0)continue;let h=(o.top+o.bottom)/2,u=e.findIndex(c=>h<c.bottom);return u<0?e.length-1:u}return e.length},a=[0];for(let s=1;s<e.length;s++){let r=a[s-1],l=i.length;for(;r<l;){let o=r+l>>1;n(o)>=s?l=o:r=o+1}a.push(r)}return a}function Qi(t,e,i){if(Wt(t,e)<=i+1)return t;let n=[...t],a=0,s=n.length;for(;a<s;){let r=a+s+1>>1;Wt(`${n.slice(0,r).join("")}\u2026`,e)<=i?a=r:s=r-1}return`${n.slice(0,a).join("")}\u2026`}var{max:dt,min:kt}=Math;function $t(t,e,i,n,a){let{ascent:s,descent:r}=Ki(i),l=e.width/n,o=(e.height/n-s-r)/2+s;t.save(),t.translate(e.x,e.y),t.scale(n,n),Ke(t,i);let h=i.justified?e.text.split(" ").length-1:0;if(h>0){let d=(l-t.measureText(e.text).width)/h;d>0&&(t.wordSpacing=`${i.wordSpacing+d}px`)}t.textBaseline="alphabetic",t.textAlign="left",t.fillStyle=i.color;let u=t.getTransform().a;for(let d of i.shadows.toReversed())t.shadowColor=d.color,t.shadowBlur=d.blur*u,t.shadowOffsetX=(d.x+9999)*u,t.shadowOffsetY=d.y*u,t.fillText(e.text,-9999,o);t.shadowColor="transparent";let c=a&&qe(t,a.css,{x:(a.box.x-e.x)/n,y:(a.box.y-e.y)/n,width:a.box.width/n,height:a.box.height/n});c&&(t.fillStyle=c.style),t.fillText(e.text,0,o);for(let{line:d,color:f,thickness:p,offset:x}of i.decorations){t.fillStyle=f;let g=p.endsWith("px")?B(p):dt(1,i.size/10),y=v=>t.fillRect(0,v,l,g);d.includes("underline")&&y(o+x+dt(1,Math.ceil(g/2))),d.includes("overline")&&y(o-s),d.includes("line-through")&&y(o-s/3-g/2)}t.restore()}var Je=384,Zi=30,tn=class{#e;#t=new Map;#i;#a=new OffscreenCanvas(386,386).getContext("2d",{willReadFrequently:!0});#n=0;#l=1;constructor(t,e){this.#e=t,this.#a.imageSmoothingQuality="high",this.#i=e}reset(){this.#t.clear()}layers(t,e,i,n){this.#n++,this.#l=n;let a=[];for(let s of rn(t,e)){if("surface"in s){let{density:o}=e.get(s.surface);a.push({kind:"glass",surface:s.surface,density:o});continue}let[r]=s.items,l=r.live?[{id:this.#i.idOf(r.live),...r.box,inset:0,density:0}]:r.frost?[{id:0,...r.box,inset:0,density:0}]:this.#r(s);l.length!==0&&a.push({kind:"images",space:i(r.space),opacity:r.opacity,only:r.only,except:r.except,front:r.front,content:r.content,clips:r.cuts.filter(o=>Yt(r)||o.space!==r.space).map(({space:o,x:h,y:u,width:c,height:d,radius:f})=>({space:i(o),x:h,y:u,width:c,height:d,radius:f})),images:l,frost:r.frost})}for(let[s,r]of this.#t)this.#n-r.used<Zi||(this.#e.dropImage(r.id),this.#t.delete(s));return a}#r({items:t,under:e}){return t[0].front?this.#s(t,e,this.#l,0):[...Map.groupBy(e,i=>i.density)].flatMap(([i,n])=>this.#s(t,n,i,i))}#s(t,e,i,n){let{space:a}=t[0],s=Je/i,r=new Set,l=f=>Math.floor(f/s),{left:o,top:h,right:u,bottom:c}=Te(t);for(let{region:f,space:p}of e){let{x,y:g,width:y,height:v}=a.into(f),w=p===a?0:a.slackX/a.scaleX,m=p===a?0:a.slackY/a.scaleY,[k,T]=[l(Math.max(h,g-m)),l(Math.min(c,g+v+m))],[S,P]=[l(Math.max(o,x-w)),l(Math.min(u,x+y+w))];for(let L=k;L<=T;L++)for(let O=S;O<=P;O++)r.add(`${O} ${L}`)}let d=[];for(let f of r){let[p,x]=f.split(" ").map(Number),g={x:p*s,y:x*s,width:s,height:s},y=t.filter(S=>ht(S.box,g)&&S.cuts.every(P=>P.space!==a||ht(P,g))),v=y.findLastIndex(S=>S.solid&&Ee(S,g));if(v>0&&(y=y.slice(v)),y.length===0)continue;let w=y.length===1&&!!y[0].solid&&Ee(y[0],g),m=w?`flat ${y[0].solid}`:`${f} ${i} ${y.map(nn).join(" ")}`,k=w?g:en(g,Te(y),i),T=this.#t.get(m);T||(T={id:He(),used:0},this.#t.set(m,T),this.#o(T.id,y,k,i,w)),T.used=this.#n,d.push({id:T.id,...k,inset:+!w,density:n})}return d}#o(t,e,i,n,a){let s=this.#a;s.setTransform(1,0,0,1,0,0),s.clearRect(0,0,386,386);let r=+!a;for(let o of e){s.setTransform(n,0,0,n,r-i.x*n,r-i.y*n),s.save();for(let h of o.cuts)h.space===o.space&&(s.beginPath(),s.roundRect(h.x,h.y,h.width,h.height,h.radius),s.clip());o.paint(s),s.restore()}let l=o=>a?1:Math.round(o*n)+2;this.#e.setImage(t,s.canvas,l(i.width),l(i.height))}},Yt=t=>!!(t.live??t.frost),Ee=(t,e)=>{let i=n=>n.x<=e.x&&n.y<=e.y&&n.x+n.width>=e.x+e.width&&n.y+n.height>=e.y+e.height;return i(t.box)&&t.cuts.every(n=>n.space!==t.space||n.radius===0&&i(n))},Te=t=>({left:Math.min(...t.map(({box:e})=>e.x)),top:Math.min(...t.map(({box:e})=>e.y)),right:Math.max(...t.map(({box:e})=>e.x+e.width)),bottom:Math.max(...t.map(({box:e})=>e.y+e.height))});function en(t,e,i){let n=o=>Math.min(Je,Math.max(0,o*i)),a=Math.floor(n(e.left-t.x))/i,s=Math.floor(n(e.top-t.y))/i,r=Math.ceil(n(e.right-t.x))/i,l=Math.ceil(n(e.bottom-t.y))/i;return{x:t.x+a,y:t.y+s,width:r-a,height:l-s}}var Qe=(t,e)=>t.cuts.filter(i=>i.space===t.space===e).map(i=>[i.space.id,i.x,i.y,i.width,i.height,i.radius].join()).join(";"),Ae=new WeakMap;function nn(t){let e=Ae.get(t);return e===void 0&&Ae.set(t,e=an(`${t.key}${Qe(t,!0)}`)),e}function an(t){let e=3735928559,i=1103547991;for(let n=0;n<t.length;n++){let a=t.charCodeAt(n);e=Math.imul(e^a,2654435761),i=Math.imul(i^a,1597334677)}return e=Math.imul(e^e>>>16,2246822507)^Math.imul(i^i>>>13,3266489909),i=Math.imul(i^i>>>16,2246822507)^Math.imul(e^e>>>13,3266489909),(4294967296*(2097151&i)+(e>>>0)).toString(36)}function rn(t,e){let i=[],n=[],a;for(let s of t.toReversed()){if(s.kind==="glass"){let u=e.get(s.surface);if(!u)continue;n.push({...u,space:s.space}),i.push(s),a=void 0;continue}let{space:r}=s,l=r.outOf(s.box),o={x:l.x-r.slackX,y:l.y-r.slackY,width:l.width+2*r.slackX,height:l.height+2*r.slackY};if(!n.some(({id:u,region:c})=>u!==s.except&&(!s.only||s.only===u)&&ht(c,o)))continue;let h=`${r.id} ${s.opacity} ${s.only} ${s.except} ${s.front} ${s.content} ${Qe(s,!1)}`;if(a?.signature===h&&!Yt(s))a.group.items.unshift(s);else{let u={items:[s],under:n.filter(({id:c})=>c!==s.except&&(!s.only||s.only===c))};i.push(u),a=Yt(s)?void 0:{signature:h,group:u}}}return i.reverse()}var sn=new Set(["SCRIPT","STYLE","LINK","META","TITLE","HEAD","NOSCRIPT","TEMPLATE","BR"]),xt=64,ln=class{#e;#t;live=[];#i=new Set(document.querySelectorAll(":modal, :popover-open"));constructor(t){this.#e=t,this.#t=[...t.glass.values()].map(e=>e.region)}run(){let{root:t,spaces:e,backdrop:i}=this.#e;if(this.#t.length===0)return[];let n={space:e.root(),cuts:[],opacity:1,only:0,except:0,front:!1,content:0,zoom:1,angle:0,decorations:[]},a={x:-1e6,y:-1e6,width:2e6,height:2e6},s=Le(t)??i,r=this.#a(n,a,s),l=[],o=[];this.#s(t,n,o,l);let h=[r,...Pt(o,l)];for(let u of this.#i){let c=[],d=getComputedStyle(u,"::backdrop");this.#i.delete(u),J(d.backgroundColor)||h.push({...this.#a(n,a,d.backgroundColor),solid:void 0}),this.#s(u,n,h,c),h.push(...Pt([],c))}return h}#a(t,e,i){return{...vt(t),kind:"item",box:e,key:`fill ${i}`,solid:i,paint(n){n.fillStyle=i,n.fillRect(e.x,e.y,e.width,e.height)}}}#n(t,e){let i={x:t.x-xt-e.slackX,y:t.y-xt-e.slackY,width:t.width+2*(xt+e.slackX),height:t.height+2*(xt+e.slackY)};return this.#t.some(n=>ht(n,i))}#l(t,e){return this.#n(e.outOf(t),e)}#r(t,e,i,n,a){let s=t.shadowRoot??t,r,l=t instanceof HTMLSlotElement?t.assignedNodes({flatten:!0}):[];for(let o of l.length>0?l:s.childNodes)o instanceof Element?this.#s(o,e,i,n):o instanceof Text&&o.data.trim()&&a.visibility==="visible"&&this.#p(o,r??=Ot(a,e.decorations),e,i,t,a)}#s(t,e,i,n){if(sn.has(t.tagName)||t.hasAttribute("data-lg-ignore")||this.#i.has(t))return;let{spaces:a,glass:s,roles:r}=this.#e,l=t.getBoundingClientRect(),o=a.reachOf(t,l);if(o&&!this.#n(o,e.space))return;let h=getComputedStyle(t);if(h.display==="none")return;let u=r.get(t),c=u?.only?1:Number(h.opacity),d=Si(h),f=e.angle+d.angle,p=a.of(t,h,e.space,f!==0);if(c===0&&!p.moving||h.contentVisibility==="hidden")return;let{position:x,zIndex:g}=h,y=x!=="static",v={...e,space:p,opacity:e.opacity*(p.moving&&p!==e.space?1:c),...u,zoom:p!==e.space&&p.own?1:e.zoom*d.scale,angle:f,decorations:y||h.display.startsWith("inline-")?[]:e.decorations,cuts:x==="fixed"?[]:e.cuts};v={...v,decorations:Gi(h,v.decorations)};let w=p.into(l),m=pe(h),k=y&&g!=="auto"||x==="fixed"||x==="sticky"||c<1||h.transform!=="none"||h.scale!=="none"||h.translate!=="none"||h.rotate!=="none"||h.filter!=="none"||h.isolation==="isolate"||h.mixBlendMode!=="normal"||m!==null||h.willChange==="transform"||h.containerType!=="normal";if(!y&&!k&&g==="auto"){this.#o(t,w,h,v,i,n);return}let T=[],S=[];n.push({z:g==="auto"?0:Number(g),entries:T}),this.#o(t,w,h,v,T,k?S:n,s.get(t)),k&&T.splice(0,T.length,...Pt(T,S))}#o(t,e,i,n,a,s,r){let{space:l,zoom:o}=n,h=i.visibility==="visible",[u,c]=(t.getAttribute("data-lg-blur")??"").split(" "),d=c?{radius:Number(c),color:on}:pe(i);if(d&&h&&this.#l(e,l)){let x={radius:d.radius*o,color:d.color,side:hn[u]??0},g=Math.max(0,...ct(i,e,o).map(([v])=>v)),y=[...n.cuts,{...e,space:l,radius:g}];a.push({...vt({...n,cuts:y}),kind:"item",box:e,key:"frost",paint(){},frost:x})}if(c)return;i.display!=="contents"&&h&&this.#d(t,e,i,n,a),r&&a.push({kind:"glass",surface:r.id,space:l}),h&&i.display==="list-item"&&this.#c(t,e,i,n,a),h&&this.#f(t,"::before",e,i,n,a);let f=n;if(i.overflow!=="visible"||i.clipPath.startsWith("inset(")){let x=V(i,"border").map(w=>w*o),g=this.#u(e,x,i,o),y=pt(ct(i,e,o),-Math.max(...x)),v=Math.max(0,...y.map(([w,m])=>Math.min(w,m)));f={...n,cuts:[...n.cuts,{...Ce(g),space:l,radius:v}]}}let p=this.#e.spaces.content(t,i,l,n.angle!==0);p!==l&&(f={...f,space:p,zoom:p.own?1:o}),t instanceof HTMLImageElement?this.#g(t,e,i,n,a):t instanceof HTMLVideoElement||t instanceof HTMLCanvasElement?this.#x(t,e,i,n,a):t instanceof SVGSVGElement?this.#v(t,e,i,n,a):t instanceof HTMLInputElement||t instanceof HTMLTextAreaElement||t instanceof HTMLSelectElement?this.#y(t,e,i,{...n,cuts:f.cuts},a):t instanceof HTMLIFrameElement||this.#r(t,f,a,s,i),h&&this.#f(t,"::after",e,i,n,a)}#u(t,e,i,n){if(i.overflow!=="visible"){let u=W(t,e);return i.overflowX==="visible"?{...u,x:-1e6,width:2e6}:i.overflowY==="visible"?{...u,y:-1e6,height:2e6}:u}let[a=""]=i.clipPath.slice(6,-1).split(" round "),[s="0px",r=s,l=s,o=r]=U(a," "),h=(u,c)=>X(u,c/n)*n;return W(t,[h(s,t.height),h(r,t.width),h(l,t.height),h(o,t.width)])}#h(t,e,i,n,a,s,r=0){let{space:l,angle:o}=t;if(i.width<=0||i.height<=0||!this.#l(i,l))return;let h=Ce(i),{x:u,y:c,width:d,height:f}=h;e.push({...vt(t),kind:"item",box:Ut(o?un(h,o):h,r),key:`${u},${c},${d},${f} ${t.zoom} ${o} ${n}`,paint(p){if(!o)return a(p,h);let x=u+d/2,g=c+f/2;p.save(),p.translate(x,g),p.rotate(o);let[y,v]=cn(d,f,o);a(p,{x:-y/2,y:-v/2,width:y,height:v}),p.restore()},...s})}#d(t,e,i,n,a){let{zoom:s}=n,r=i.backgroundImage,l=i.backgroundColor,o=V(i,"border"),h=["Top","Right","Bottom","Left"].map((m,k)=>({width:i[`border${m}Style`]==="none"?0:o[k]*s,color:i[`border${m}Color`],style:i[`border${m}Style`]})),u=h.some(m=>m.width>0&&!J(m.color)),c=Ye(i.boxShadow,s).filter(m=>!J(m.color)),d=i.backgroundClip.includes("text"),f=!d&&!J(l),p=!d&&r!=="none";if(!f&&!u&&c.length===0&&!p||(t===document.body||t===document.documentElement)&&!u&&!p&&l===Le(this.#e.root))return;let x=ct(i,e,s),g=p?fn(i,e,s):null,y=Math.max(0,...c.map(m=>m.inset?0:m.blur+m.spread+Math.max(Math.abs(m.x),Math.abs(m.y)))),v=[l,r,i.boxShadow,JSON.stringify(h),JSON.stringify(x),g?.key].join("|"),w=f&&!u&&!p&&c.length===0&&x.length===0&&!n.angle&&Ri(l);this.#h(n,a,e,v,(m,k)=>{let T=(C,M)=>{m.beginPath(),m.roundRect(C.x,C.y,C.width,C.height,M.length?M.map(([E,$])=>({x:E,y:$})):0)},S=Math.hypot(m.getTransform().a,m.getTransform().b),P=(C,M)=>{m.save(),m.shadowColor=C.color,m.shadowBlur=C.blur*S,m.shadowOffsetX=(C.x+9999)*S,m.shadowOffsetY=C.y*S,M(),m.restore()};for(let C of c.toReversed())C.inset||(m.save(),m.beginPath(),m.rect(k.x-9e3,k.y-9e3,18e3+k.width,18e3+k.height),m.roundRect(k.x,k.y,k.width,k.height,x.length?x.map(([M,E])=>({x:M,y:E})):0),m.clip("evenodd"),P(C,()=>{let M=C.spread;T(W({...k,x:k.x-9999},[-M,-M,-M,-M]),pt(x,M)),m.fill()}),m.restore());f&&(m.fillStyle=l,T(k,x),m.fill());let L=W(k,h.map(C=>C.width)),O=pt(x,-Math.max(...h.map(C=>C.width)));g&&(m.save(),T(k,x),m.clip(),g.paint(m,k),m.restore());for(let C of c)C.inset&&(m.save(),T(L,O),m.clip(),P(C,()=>{let M=C.spread,E=W({...L,x:L.x-9999},[M,M,M,M]),$=pt(O,-M);m.beginPath(),m.rect(E.x-999,E.y-999,E.width+1998,E.height+1998),m.roundRect(E.x,E.y,E.width,E.height,$.length?$.map(([b,R])=>({x:b,y:R})):0),m.fill("evenodd")}),m.restore());u&&dn(m,k,L,x,O,h)},w?{solid:i.backgroundColor}:void 0,y)}#f(t,e,i,n,a,s){let r=getComputedStyle(t,e);if(r.content==="none"||r.content==="normal"||r.display==="none"||r.position!=="absolute"||n.position==="static"||r.visibility!=="visible")return;let{zoom:l}=a,o=W(i,V(n,"border").map(c=>c*l)),h={x:o.x+B(r.left)*l,y:o.y+B(r.top)*l,width:B(r.width)*l,height:B(r.height)*l};if(r.transform!=="none"){let{e:c,f:d}=new DOMMatrixReadOnly(r.transform);h.x+=c*l,h.y+=d*l}let u=Number(r.opacity);u>0&&this.#d(t,h,r,{...a,opacity:a.opacity*u},s)}#c(t,e,i,n,a){let s=i.listStyleType;if(s==="none"||i.listStylePosition==="inside")return;let{zoom:r}=n,l=Ot(getComputedStyle(t,"::marker"),[]),o={disc:"\u2022",circle:"\u25E6",square:"\u25AA"},h=[...t.parentElement.children].indexOf(t)+(Number(t.parentElement.getAttribute("start"))||1),u=o[s]??`${h}.`,c=Wt(u,l)*r,d=(B(i.lineHeight)||l.size*1.2)*r,f=e.x-c-l.size*.5*r,p=e.y+B(i.paddingTop)*r;this.#h(n,a,{x:f,y:p,width:c,height:d},`${u}|${l.key}`,(x,g)=>$t(x,{...g,text:u},l,r))}#p(t,e,i,n,a,s){let r=s.backgroundClip.includes("text")&&je(s.backgroundImage)?s.backgroundImage:"";if(J(e.color)&&!r&&e.shadows.length===0)return;let{zoom:l}=i,o=i.space.into(a.getBoundingClientRect());for(let h of Vi(t,e,i.space,l)){if(!h.text)continue;let{text:u,width:c}=h;s.textOverflow==="ellipsis"&&h.x+h.width>o.x+o.width+1&&(c=o.x+o.width-h.x-B(s.paddingRight)*l,u=Qi(u,e,c/l)),this.#h(i,n,{...h,width:c},`${u}|${e.key}|${r}`,(d,f)=>{let p=r?{css:r,box:{x:f.x+o.x-h.x,y:f.y+o.y-h.y,width:o.width,height:o.height}}:void 0;$t(d,{...f,text:u},e,l,p)},{box:Ut(h,e.size*.4+Math.max(0,...e.shadows.map(d=>d.blur+Math.abs(d.y))))})}}#m(t,e,i){let n=V(e,"border");return W(t,V(e,"padding").map((a,s)=>(a+n[s])*i))}#g(t,e,i,n,a){let s=i.visibility==="visible"&&Ti(t);if(!s)return;let r=ct(i,e,n.zoom);this.#h(n,a,e,`${t.currentSrc}|${i.objectFit}|${i.objectPosition}|${JSON.stringify(r)}`,(l,o)=>{let h=this.#m(o,i,n.zoom),u=ve(i,h,t.naturalWidth,t.naturalHeight);l.save(),l.beginPath(),l.roundRect(h.x,h.y,h.width,h.height,r.length?r.map(([c,d])=>({x:c,y:d})):0),l.clip(),l.drawImage(s,u.x,u.y,u.width,u.height),l.restore()})}#x(t,e,i,n,a){let{width:s,height:r}=Ne(t);if(s===0||r===0||!bi(t)||!this.#l(e,n.space))return;let l=this.#m(e,i,n.zoom),{space:o}=n,h=Math.max(0,...ct(i,e,n.zoom).map(([d])=>d));this.live.push(t);let u={...l,space:o,radius:h},c=ve(i,l,s,r);a.push({...vt({...n,cuts:[...n.cuts,u]}),kind:"item",box:c,key:"live",paint(){},live:t})}#v(t,e,i,n,a){if(i.visibility!=="visible"||!this.#l(e,n.space))return;let s=Li(t,i);s&&this.#h(n,a,e,s.src,(r,l)=>{let o=this.#m(l,i,n.zoom);r.drawImage(s,o.x,o.y,o.width,o.height)})}#y(t,e,i,n,a){if(i.visibility!=="visible"||t instanceof HTMLInputElement&&/^(checkbox|radio|range|file|color|hidden)$/.test(t.type))return;let s=t.value==="",r="placeholder"in t?t.placeholder:"",l=t instanceof HTMLSelectElement?t.selectedOptions[0]?.text??"":t.value||r;if(!l)return;!s&&t instanceof HTMLInputElement&&t.type==="password"&&(l="\u2022".repeat(l.length));let o=Ot(s&&r?getComputedStyle(t,"::placeholder"):i,[]),{zoom:h}=n,u=this.#m(e,i,h),c=(B(i.lineHeight)||o.size*1.2)*h,d=t instanceof HTMLTextAreaElement;for(let[f,p]of(d?l.split(`
`):[l]).entries()){let x=d?u.y+f*c-t.scrollTop*h:u.y+(u.height-c)/2,g=Ve(p,o);g&&this.#h(n,a,{...u,y:x,height:c},`${g}|${o.key}`,(y,v)=>$t(y,{...v,text:g},o,h))}}},on=[1,0,0,0,0,1,0,0,0,0,1,0],hn={top:1,right:2,bottom:3,left:4},vt=({space:t,cuts:e,opacity:i,only:n,except:a,front:s,content:r})=>({space:t,cuts:e,opacity:i,only:n,except:a,front:s,content:r}),Ce=({x:t,y:e,width:i,height:n})=>{let a=s=>Math.round(s*16)/16;return{x:a(t),y:a(e),width:a(i),height:a(n)}},Ut=(t,e)=>W(t,[-e,-e,-e,-e]);function Le(t){for(let e of[t.ownerDocument.documentElement,t.ownerDocument.body]){let{backgroundColor:i}=getComputedStyle(e);if(!J(i))return i}}function Pt(t,e){let i=e.toSorted((r,l)=>r.z-l.z),n=i.findIndex(r=>r.z>=0),a=n<0?i:i.slice(0,n),s=n<0?[]:i.slice(n);return[...a.flatMap(r=>r.entries),...t,...s.flatMap(r=>r.entries)]}function un(t,e){return Ut(t,Math.abs(Math.sin(e))*4)}function cn(t,e,i){let n=Math.abs(Math.cos(i)),a=Math.abs(Math.sin(i)),s=n*n-a*a;return Math.abs(s)<.05?[t/(n+a),e/(n+a)]:[(t*n-e*a)/s,(e*n-t*a)/s]}function dn(t,e,i,n,a,s){let r=c=>c.length?c.map(([d,f])=>({x:d,y:f})):0,l=s[0];if(s.every(c=>c.color===l.color&&c.style===l.style)&&l.style!=="dashed"&&l.style!=="dotted"){t.fillStyle=l.color,t.beginPath(),t.roundRect(e.x,e.y,e.width,e.height,r(n)),t.roundRect(i.x,i.y,i.width,i.height,r(a)),t.fill("evenodd");return}t.save(),t.beginPath(),t.roundRect(e.x,e.y,e.width,e.height,r(n)),t.clip();let o=e.x+e.width,h=e.y+e.height,u=[[e.x,e.y,o,e.y],[o,e.y,o,h],[o,h,e.x,h],[e.x,h,e.x,e.y]];for(let[c,d]of s.entries()){if(d.width<=0)continue;let[f,p,x,g]=u[c];t.strokeStyle=d.color,t.lineWidth=d.width*2,t.setLineDash(d.style==="dashed"?[d.width*2,d.width*2]:d.style==="dotted"?[d.width,d.width]:[]),t.beginPath(),t.moveTo(f,p),t.lineTo(x,g),t.stroke()}t.restore()}function fn(t,e,i){let n=d=>U(d,","),[a,s,r,l,o]=[n(t.backgroundSize),n(t.backgroundPositionX),n(t.backgroundPositionY),n(t.backgroundRepeat),n(t.backgroundOrigin)],h=V(t,"border"),u=V(t,"padding"),c=n(t.backgroundImage).map((d,f)=>{let p=g=>g[f%g.length],x=/^url\(["']?(.*?)["']?\)$/s.exec(d)?.[1];return{image:d,size:p(a),x:p(s),y:p(r),repeat:p(l),origin:p(o),source:x?ee(x):null}}).filter(d=>d.source||je(d.image));return{key:`${c.map(d=>d.source?.src??"").join()} ${t.backgroundSize} ${t.backgroundPosition} ${t.backgroundRepeat} ${e.width}`,paint(d,f){for(let p of c.toReversed()){let{source:x}=p,g=W(f,(p.origin==="border-box"?[0,0,0,0]:p.origin==="content-box"?h.map((b,R)=>b+u[R]):h).map(b=>b*i)),y={width:(x?.naturalWidth||g.width)*(x?i:1),height:(x?.naturalHeight||g.height)*(x?i:1)},v,w;if(p.size==="cover"||p.size==="contain"){let b=p.size==="cover"?Math.max:Math.min,R=x?b(g.width/y.width,g.height/y.height):1;v=y.width*R,w=y.height*R}else{let[b="auto",R="auto"]=U(p.size," "),I=(F,et)=>X(F,et/i)*i;v=b==="auto"?R==="auto"||!x?y.width:I(R,g.height)*y.width/y.height:I(b,g.width),w=R==="auto"?b==="auto"||!x?y.height:v*y.height/y.width:I(R,g.height)}if(v<.5||w<.5)continue;let m=(b,R,I)=>X(b,(R-I)/i)*i,k=g.x+m(p.x,g.width,v),T=g.y+m(p.y,g.height,w),[S,P=S]={"repeat-x":["repeat","no-repeat"],"repeat-y":["no-repeat","repeat"]}[p.repeat]??p.repeat.split(" "),L=S==="no-repeat"?k:k-Math.ceil((k-f.x)/v)*v,O=P==="no-repeat"?T:T-Math.ceil((T-f.y)/w)*w,C=S==="no-repeat"?k+v:f.x+f.width,M=P==="no-repeat"?T+w:f.y+f.height,E=(C-L)/v*((M-O)/w)>16,$=(b,R)=>{x?b.drawImage(x,R.x,R.y,R.width,R.height):Yi(b,p.image,R)};if(E){let b=d.getTransform().a,R=new OffscreenCanvas(Math.max(1,Math.round(v*b)),Math.max(1,Math.round(w*b))),I=R.getContext("2d");I.scale(R.width/v,R.height/w),$(I,{x:0,y:0,width:v,height:w});let F=d.createPattern(R,"repeat");F.setTransform(new DOMMatrix().translate(L,O).scale(v/R.width,w/R.height)),d.fillStyle=F,d.fillRect(L,O,C-L,M-O)}else for(let b=O;b<M-.01;b+=w)for(let R=L;R<C-.01;R+=v)$(d,{x:R,y:b,width:v,height:w})}}}}var Ct="innerAmount.innerHeight.outerAmount.outerHeight.outerOpacity.blur.blurDepth.blurAt0.blurAt1.blurAt2.blurAt3.fillBlur.fillDarken.fillLighten.fillNormal.faceWhite.faceBlack.faceSaturation.faceVeil.maxLuma.bleed.bleedBlur.bleedOpacity.bleedWhite.bleedBlack.bleedSaturation.bleedDarkens.ovalization.ringWidth.ringBlur.ringOffset.ringOpacity.ringMask.shadowOpacity.shadowRadius.shadowOffset.shadowRed.shadowGreen.shadowBlue.shadowAlpha.rimAmount.rimHeight.rimSpread.rimOffset.rimBias.highlight.highlightSpread.highlightSaturation.highlightGain.highlightLift.fringe.fringeAngle.fringeBand.warpAmount.warpHeight.labelAmount.labelHeight.contentAmount.contentHeight.tintRed.tintGreen.tintBlue.tintAmount.glowGain.glow.glowFill.glowX.glowY.glowRadius.opacity.sharp".split("."),pn=Ct.length,A=Object.fromEntries(Ct.map((t,e)=>[t,e]));function lt(t){return Float32Array.from(Ct,e=>t[e])}function ie(t,e,i){return i<=0?t:t.map((n,a)=>n+(e[a]-n)*i)}var{PI:Y,min:j,max:Z}=Math,Ze=t=>j(1,Z(0,t)),Gt=(t,e,i)=>t+(e-t)*i,ot={...Object.fromEntries(Ct.map(t=>[t,0])),innerHeight:1,outerHeight:1,blurDepth:-10,blurAt0:1,blurAt1:1,blurAt2:1,blurAt3:1,faceWhite:1,faceSaturation:1,maxLuma:1,bleedWhite:1,bleedSaturation:1,ringBlur:1,ringMask:1,shadowRadius:1,shadowOffset:8,shadowAlpha:1,rimAmount:.4,rimSpread:5*Y/12,highlightSpread:80*Y/180,highlightSaturation:1.1765,highlightGain:.9118,highlightLift:.1471,fringeAngle:Y/2,fringeBand:1,warpHeight:1,contentHeight:1,glowGain:1.67,opacity:1,sharp:1};function ne(t){let e=1/t;return e<.5?{rimHeight:1.6*e,rimOffset:-1.6*e,rimBias:-.3}:{rimHeight:e,rimOffset:-e,rimBias:-.25}}var ae=t=>Gt(80*Y/180,Y/2,Ze((t-96)/96));function gn(t,e,i){let n=Ze((t-64)/96);return{...ot,...ne(i),innerAmount:-j(t/2,60),innerHeight:j(t/4,20),outerAmount:Z(16,t/4),outerHeight:Z(16,t/5),outerOpacity:.6,blur:5,blurDepth:-t/2,blurAt0:.8*n,blurAt1:.4*n,blurAt2:.5,blurAt3:1,fillBlur:8,fillDarken:e?.9:0,fillLighten:e?0:.9,fillNormal:.5,faceWhite:e?1.125:1.03,faceBlack:e?.125:.4,faceSaturation:e?1.3:1.2,faceVeil:e?0:.2,maxLuma:e?Z(.35,.6*(1-n)):.94,bleed:.35*t,bleedBlur:n>0?j(.35*t,160):0,bleedOpacity:(e?.8:.5)*n,bleedWhite:e?.5:1,bleedBlack:e?.125:.9,bleedSaturation:e?1:1.2,bleedDarkens:+!e,ovalization:n>0?.5:0,ringWidth:4,ringBlur:5,ringOffset:8,ringOpacity:.06,ringMask:1,shadowOpacity:Gt(.04,e?.6:.4,n),shadowRadius:Gt(4,24,n),shadowAlpha:.3,rimSpread:e?5*Y/12:106*Y/180,highlight:1,highlightSpread:ae(t),glowGain:e?4:1.67,sharp:0}}function mn(t,e){return{...ot,...ne(e),innerAmount:-j(.65*t,60),innerHeight:j(.36*t,20),outerAmount:.2*t,outerHeight:.125*t,blur:.75,blurDepth:-t/2,blurAt0:1,blurAt1:.5,blurAt2:.5,blurAt3:1,faceWhite:1.08,faceBlack:.125,faceSaturation:1.06,ringMask:0,shadowAlpha:.1,highlight:1,highlightSpread:ae(t),highlightSaturation:1.3333,highlightGain:1.2667,highlightLift:.2}}function xn(t,e,i,n){let a=e!=="lens";return{...ot,innerAmount:-j((a?.3:.15)*t,60),innerHeight:j((a?.18:.1)*t,20),faceBlack:a?.1:0,bleedDarkens:+!i,ringWidth:4,ringBlur:3,ringOffset:8,ringOpacity:a?i?.4:.15:.1,ringMask:0,shadowOpacity:a?.0018:.001,shadowRadius:8,shadowOffset:7,rimAmount:.5,rimHeight:1,rimSpread:2*Y/3,rimOffset:-2/n,rimBias:ne(n).rimBias,highlight:1,highlightSpread:ae(t),fringe:a?0:t/19,fringeAngle:-Y/12,fringeBand:14,warpAmount:e==="thumb"?0:9,warpHeight:36,labelAmount:-17.5,labelHeight:11.2,contentAmount:a?0:-.2*t,contentHeight:a?1:.16*t}}function re(t,e){let i=`${t} ${e.side} ${e.dark} ${e.pixelRatio}`,n=yt.get(i);return n||(yt.size>200&&yt.clear(),yt.set(i,n=vn(t,e))),n}var yt=new Map;function vn(t,{side:e,dark:i,pixelRatio:n}){switch(t){case"regular":return lt(gn(e,i,n));case"clear":return lt(mn(e,n));default:return lt(xn(e,t,i,n))}}var ti={lens:lt(ot),knob:lt({...ot,blur:6,warpAmount:50,warpHeight:36}),thumb:lt({...ot,blur:6})};function ei(t){let e=t[A.shadowOpacity]>.002?t[A.shadowRadius]*1.7+t[A.shadowOffset]:0,i=t[A.ringMask]<1&&t[A.ringOpacity]>0?t[A.ringBlur]*2+t[A.ringOffset]+t[A.ringWidth]:0;return Math.ceil(Z(e,i,2))}function yn(t){let e=t[A.bleedOpacity]>0?t[A.bleed]:0,i=t[A.outerOpacity]>0?t[A.outerAmount]:0,n=Z(t[A.blur],t[A.fillBlur],t[A.bleedBlur]/2);return Z(e,i)+2*n+2}function se(t,e){return t[A.sharp]>.5?e:t[A.blurAt0]>.4?.75:Math.min(1.5,Math.max(1,e))}function wn(t,e){let i=se(t,e);return i<1?2*i:i}function jt(t,e){let i=1/0,n=1/0,a=-1/0,s=-1/0,{shapes:r}=t;for(let u=0;u<r.length;u+=8)i=Math.min(i,r[u]-r[u+2]),a=Math.max(a,r[u]+r[u+2]),n=Math.min(n,r[u+1]-r[u+3]),s=Math.max(s,r[u+1]+r[u+3]);let l=yn(t.recipe),o=se(t.recipe,e),h=u=>Math.floor(u*o)/o;return{x:h(t.x+(t.originX+i-l)*t.scaleX),y:h(t.y+(t.originY+n-l)*t.scaleY),width:Math.ceil((a-i+2*l)*t.scaleX)+2,height:Math.ceil((s-n+2*l)*t.scaleY)+2}}var ii=[.2126,.7152,.0722];function Oe(t,e,i,n){let a=1-n,s=new Float32Array(12);for(let r=0;r<3;r++){for(let l=0;l<3;l++)s[r*4+l]=a*(ii[l]*(t-e-i)+(r===l?i:0));s[r*4+3]=a*e+n}return s}function $e(t,e,i){let n=Math.max(...t),a=Math.min(...t),s=(n+a)/2,r=n-a,l=u=>1-Math.abs(2*u-1),o=s*i,h=e*l(o)/Math.max(l(s),1e-6);return t.map(u=>o+(r>0?(u-s)*h:0))}function bn(t,e,i,n){let a=[t,e,i],s=Math.max(...a),r=new Float32Array(12);if(s-Math.min(...a)<1/512){let c=Math.max(s+(1-s)*.8,.00390625),d=Math.min(s*.2,255/256);for(let f=0;f<3;f++)r[f*5]=.25/c/(1-d),r[f*4+3]=(.75*s/c+1-1/c)/(1-d);return r}let l=.15,o=n?.75:1,h=n?a:$e(a,1.2,.6).map(c=>Math.min(1,Math.max(0,c))),u=n?$e(a,.95,1.1):a;for(let c=0;c<3;c++){let d=(u[c]-h[c])/(o-l);for(let f=0;f<3;f++)r[c*4+f]=d*ii[f];r[c*4+3]=h[c]-d*l}return r}var kn=`#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform vec2 uTexel;
uniform float uLevel;
in vec2 vUnit;
out vec4 color;
vec4 tap(float x, float y) { return textureLod(uImage, vUnit + vec2(x, y) * uTexel, uLevel); }
void main() {
color = tap(0.0, 0.0) * 0.105004
+ (tap(-1.0, 0.0) + tap(1.0, 0.0) + tap(0.0, -1.0) + tap(0.0, 1.0)) * 0.089989
+ (tap(-1.0, -1.0) + tap(1.0, -1.0) + tap(-1.0, 1.0) + tap(1.0, 1.0)) * 0.077120
+ (tap(-2.0, 0.0) + tap(2.0, 0.0) + tap(0.0, -2.0) + tap(0.0, 2.0)) * 0.056640;
}
`,Mn=`#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform vec4 uBox;
uniform vec4 uClip;
uniform float uClipRadius;
uniform float uOpacity;
uniform float uBlur;
uniform int uSide;
uniform vec4 uColor[3];
in vec2 vUnit;
out vec4 color;
const float share[5] = float[](0.0625, 0.125, 0.25, 0.5, 1.0);
const float reach[5] = float[](1.0, 0.82, 0.66, 0.5, 0.36);
void main() {
vec2 q = abs(gl_FragCoord.xy - uClip.xy) - uClip.zw + uClipRadius;
float distance = min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - uClipRadius;
float inside = clamp(0.5 - distance, 0.0, 1.0) * uOpacity;
float radius = uBlur;
if (uSide > 0) {
vec2 depth = (gl_FragCoord.xy - uBox.xy) / uBox.zw;
float away = uSide == 1 ? depth.y : uSide == 2 ? 1.0 - depth.x : uSide == 3 ? 1.0 - depth.y : depth.x;
float sum = 0.0;
for (int i = 0; i < 5; i++) {
float part = share[i] * (1.0 - smoothstep(0.0, reach[i], away));
sum += part * part;
}
radius *= sqrt(sum);
}
float texels = radius * 1.6;
float level = max(0.0, log2(texels < 2.0 ? texels * 0.5 + 1.0 : texels));
vec4 soft = textureLod(uImage, vUnit, level);
vec4 c = vec4(soft.rgb / max(soft.a, 1e-4), 1.0);
c.rgb = clamp(vec3(dot(uColor[0], c), dot(uColor[1], c), dot(uColor[2], c)), 0.0, 1.0);
color = mix(textureLod(uImage, vUnit, 0.0), vec4(c.rgb * soft.a, soft.a), inside);
}
`,wt=class{#e;#t;#i;#a;constructor(t,e,i){this.#e=t,this.#i=t.getExtension("KHR_parallel_shader_compile"),this.#t=t.createProgram();for(let[n,a]of[[t.VERTEX_SHADER,e],[t.FRAGMENT_SHADER,i]]){let s=t.createShader(n);t.shaderSource(s,a),t.compileShader(s),t.attachShader(this.#t,s)}t.linkProgram(this.#t)}get ready(){let{COMPLETION_STATUS_KHR:t}=this.#i??{};return!t||this.#e.getProgramParameter(this.#t,t)}#n(){let t=this.#e;if(!t.getProgramParameter(this.#t,t.LINK_STATUS)){let n=t.getAttachedShaders(this.#t).map(a=>t.getShaderInfoLog(a));throw Error(`Shader failed: ${n.join(" ")} ${t.getProgramInfoLog(this.#t)}`)}let e=new Map,i=t.getProgramParameter(this.#t,t.ACTIVE_UNIFORMS);for(let n=0;n<i;n++){let{name:a,type:s}=t.getActiveUniform(this.#t,n),r=t.getUniformLocation(this.#t,a);e.set(a.replace("[0]",""),{location:r,type:s})}return e}draw(t){let e=this.#e;this.#a??=this.#n(),e.useProgram(this.#t);for(let[i,n]of Object.entries(t)){let a=this.#a.get(i);if(!a)continue;let{location:s,type:r}=a;typeof n=="number"?r===e.FLOAT?e.uniform1f(s,n):e.uniform1i(s,n):r===e.FLOAT?e.uniform1fv(s,n):r===e.FLOAT_VEC2?e.uniform2fv(s,n):e.uniform4fv(s,n)}e.drawArrays(e.TRIANGLE_STRIP,0,4)}};function qt(t,e,i,n=1){let a=t.createTexture();return t.bindTexture(t.TEXTURE_2D,a),t.texStorage2D(t.TEXTURE_2D,n,t.RGBA8,e,i),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_S,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_WRAP_T,t.CLAMP_TO_EDGE),t.texParameteri(t.TEXTURE_2D,t.TEXTURE_MIN_FILTER,n>1?t.LINEAR_MIPMAP_LINEAR:t.LINEAR),{texture:a,width:e,height:i,levels:n,framebuffers:Array.from({length:n},(s,r)=>{let l=t.createFramebuffer();return t.bindFramebuffer(t.FRAMEBUFFER,l),t.framebufferTexture2D(t.FRAMEBUFFER,t.COLOR_ATTACHMENT0,t.TEXTURE_2D,a,r),l})}}function Mt(t,e){t.deleteTexture(e.texture);for(let i of e.framebuffers)t.deleteFramebuffer(i)}var Rn=class{#e;#t=new Map;#i=0;constructor(t){this.#e=t}get(t,e,i,n){let a=`${t} ${e} ${i}`,s=n&&this.#t.get(a)?.target===n?`${a} other`:a,r=this.#t.get(s);return r||(r={target:qt(this.#e,t,e,i),used:0},this.#t.set(s,r)),r.used=this.#i,r.target}sweep(){this.#i++;for(let[t,{target:e,used:i}]of this.#t)this.#i-i<240||(Mt(this.#e,e),this.#t.delete(t))}},Sn=`#version 300 es
precision highp float;
#define SHAPES 8
uniform sampler2D uBackdrop;
uniform sampler2D uContent;
uniform bool uHasContent;
uniform vec4 uFragment;
uniform vec4 uMap;
uniform float uDensity;
uniform float uPixel;
uniform int uCount;
uniform vec4 uShape[SHAPES];
uniform vec4 uRadii[SHAPES];
uniform float uMelt;
uniform float uSoft;
uniform float uRecipe[RECIPE_LENGTH];
uniform vec4 uFace[3];
uniform vec4 uBleed[3];
uniform vec4 uTint[3];
uniform bool uTintOut;
out vec4 color;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);
const float EXPANSION = 1.516390;
float unit(float value) { return clamp(value, 0.0, 1.0); }
vec2 unit2(vec2 value) { return clamp(value, 0.0, 1.0); }
vec3 apply(vec4 rows[3], vec3 c) {
vec4 v = vec4(c, 1.0);
return vec3(dot(rows[0], v), dot(rows[1], v), dot(rows[2], v));
}
vec3 corner(vec2 p, vec2 halfSize, float radius) {
float extent = max(radius, 0.001) * EXPANSION;
vec2 circle = clamp((EXPANSION - halfSize / max(radius, 0.001)) / (EXPANSION - 1.0), 0.0, 1.0);
float inset = mix(extent, radius, max(circle.x, circle.y));
vec2 q = p - halfSize + inset;
vec2 u = max(vec2(0.0), (p - halfSize + extent) / extent);
float along = length(u);
float high = max(u.x, u.y);
float t = high > 0.0 ? min(u.x, u.y) / high : 0.0;
float ease = (((-0.5398552 * t + 1.8142069) * t - 1.9336953) * t + 0.3369532) * t + 0.4460091;
float smooth_ = along + 1.0 - 1.0 / (1.0 - t * t * unit(along) * ease);
float round_ = length(max(EXPANSION * u - (EXPANSION - 1.0), 0.0)) / EXPANSION
+ 1.0 - 1.0 / EXPANSION;
vec2 mixed = mix(vec2(smooth_), vec2(round_), circle);
float turn = u.y > u.x ? 1.0 : -1.0;
float contour = mix(mixed.x, mixed.y, unit(0.5 - turn + turn * t)) - 1.0;
vec2 outside = max(vec2(0.0), q);
vec2 normal = dot(outside, outside) > 0.0
? normalize(outside)
: (q.x > q.y ? vec2(1.0, 0.0) : vec2(0.0, 1.0));
return vec3(min(max(q.x, q.y), 0.0) + extent * contour, normal);
}
vec3 field(vec2 p) {
vec3 result = vec3(1e4, 0.0, 0.0);
vec2 slope = vec2(0.0);
for (int i = 0; i < SHAPES; i++) {
if (i >= uCount) break;
vec2 local = p - uShape[i].xy;
vec2 halfSize = uShape[i].zw;
vec2 side = vec2(local.x < 0.0 ? -1.0 : 1.0, local.y < 0.0 ? -1.0 : 1.0);
vec4 radii = uRadii[i];
float radius = side.y < 0.0
? (side.x < 0.0 ? radii.x : radii.y)
: (side.x < 0.0 ? radii.w : radii.z);
vec3 shape = corner(abs(local), halfSize, radius);
vec2 normal = shape.yz * side;
vec2 ellipse = vec2(local.x, halfSize.x * local.y / halfSize.y);
if (uRecipe[ovalization] > 0.0 && dot(ellipse, ellipse) > 0.0)
normal = normalize(mix(normal, normalize(ellipse), uRecipe[ovalization]));
vec2 steep = normal;
if (uSoft > 0.0) {
float half_ = min(halfSize.x, halfSize.y);
float middle = max(0.0, shape.x + half_);
float round_ = unit(radius / half_) * uSoft;
float blurred = sqrt(middle * middle + 1.57 * round_ * round_);
steep *= middle / max(blurred, 1e-3);
shape.x = blurred - half_;
}
if (i == 0) {
slope = steep;
result = vec3(shape.x, normal);
} else if (uSoft > 0.0) {
float spread = max(uSoft * distance(steep, slope), 1e-3);
float a = (result.x - shape.x) / spread;
float t = 1.0 / (1.0 + exp(-1.702 * a));
result = vec3(
mix(result.x, shape.x, t) - spread * 0.3989 * exp(-0.5 * a * a),
mix(result.yz, normal, t)
);
slope = mix(slope, steep, t);
} else {
float width = max(unit(0.5 - 0.5 * dot(normal, result.yz)) * uMelt, 1e-4);
float t = unit((result.x - shape.x) * 0.5 / width + 0.5);
result = vec3(
mix(result.x, shape.x, t) - width * t * (1.0 - t),
mix(result.yz, normal, t)
);
}
}
return result;
}
float level(float radius) {
float texels = radius * uDensity * 1.6;
return max(0.0, log2(texels < 2.0 ? texels * 0.5 + 1.0 : texels));
}
vec3 page(vec2 p, float radius) {
vec4 c = textureLod(uBackdrop, p * uMap.xy + uMap.zw, level(radius));
return c.rgb / max(c.a, 1e-4);
}
float bend(float depth, float amount, float height) {
float s = unit(depth / height);
return amount * (1.0 - sqrt((2.0 - s) * s));
}
float blurAt(float distance) {
float inner = unit((distance - uRecipe[blurDepth]) / (-1.0 - uRecipe[blurDepth]));
float edge = unit(distance + 1.0);
float share = mix(uRecipe[blurAt0], uRecipe[blurAt1], inner);
share -= (uRecipe[blurAt1] - uRecipe[blurAt2]) * edge;
share -= distance >= 0.0 ? uRecipe[blurAt2] - uRecipe[blurAt3] : 0.0;
return uRecipe[blur] * share;
}
vec3 lens(vec2 p, vec3 shape) {
vec2 normal = shape.yz;
float depth = -shape.x;
if (depth < 0.0) return page(p, 0.0);
vec2 local = p - uShape[0].xy;
vec2 ellipse = vec2(local.x, uShape[0].z * local.y / uShape[0].w);
vec2 lean = normalize(mix(normal, ellipse / max(length(ellipse), 1e-4), 0.5));
float inner = bend(depth, uRecipe[innerAmount], uRecipe[innerHeight]);
float warp = bend(depth - inner, uRecipe[warpAmount], uRecipe[warpHeight]);
vec2 half_ = uShape[0].zw - 0.5 * uPixel;
vec2 from = clamp(local + inner * normal + warp * lean, -half_, half_);
vec3 c = page(uShape[0].xy + from, uRecipe[blur]);
if (uHasContent) {
float outer = bend(depth, uRecipe[contentAmount], uRecipe[contentHeight]);
float label = bend(depth - outer, uRecipe[labelAmount], uRecipe[labelHeight]);
vec2 at = p + outer * normal + label * lean;
vec4 content = textureLod(uContent, at * uMap.xy + uMap.zw, 0.0);
c = c * (1.0 - content.a) + content.rgb;
}
return c;
}
vec3 fringed(vec2 p, vec3 shape) {
float band = uRecipe[fringe] != 0.0 ? unit(1.0 + shape.x / uRecipe[fringeBand]) : 0.0;
vec3 c = lens(p, shape);
if (band <= 0.0) return c;
float a = uRecipe[fringeAngle];
vec2 spread = uRecipe[fringe] * vec2(
sin(a) * shape.y + cos(a) * shape.z,
cos(a) * shape.y - sin(a) * shape.z
);
vec3 sum = vec3(0.0);
for (int i = -3; i <= 3; i++) {
float s = float(i) / 3.0;
vec2 q = p + s * spread;
sum += (i == 0 ? c : lens(q, field(q))) * vec3(max(0.0, s), 1.0 - abs(s), max(0.0, -s));
}
return mix(c, sum * vec3(0.5, 1.0 / 3.0, 0.5), band);
}
vec3 tone(vec3 c) {
float complement = 1.0 - unit(uRecipe[maxLuma]);
if (complement > 0.0) {
float luma = dot(LUMA, c);
float scale = unit(1.0 - luma * complement);
c = mix(vec3(scale * luma), scale * c, 1.0 + 0.3 * (1.0 - scale));
}
return apply(uFace, c);
}
vec3 face(vec2 p, float distance, vec2 normal) {
if (uRecipe[labelHeight] > 0.0) return tone(fringed(p, vec3(distance, normal)));
float depth = -distance;
float inner = bend(depth, uRecipe[innerAmount], uRecipe[innerHeight]);
vec3 c = page(p + inner * normal, blurAt(inner + distance));
if (uRecipe[fillNormal] > 0.0) {
vec3 fill = page(p, uRecipe[fillBlur]);
float light = uRecipe[fillLighten];
float dark = uRecipe[fillDarken];
c = light * max(c, fill) + dark * min(c, fill) + (1.0 - light - dark) * c;
c = mix(c, fill, uRecipe[fillNormal]);
}
float edge = unit(distance + 1.0);
if (uRecipe[outerOpacity] * edge > 0.0) {
float outer = bend(depth, uRecipe[outerAmount], uRecipe[outerHeight]);
c = mix(c, page(p + outer * normal, blurAt(outer + distance)), uRecipe[outerOpacity] * edge);
}
c = tone(c);
if (uRecipe[bleedOpacity] > 0.0) {
float shift = bend(depth, uRecipe[bleed], uRecipe[bleed]);
vec3 beyond = apply(uBleed, page(p + shift * normal, uRecipe[bleedBlur] * 0.5));
float luma = unit(dot(c, LUMA));
float amount = mix(1.0 - luma, luma, uRecipe[bleedDarkens]);
amount *= amount;
c = mix(c, beyond, amount * amount * uRecipe[bleedOpacity] * unit(1.0 - distance));
}
return c;
}
float falloff(float z) {
z = clamp(z, -2.0, 2.0);
float s = z * z;
return unit(0.5 + z * ((((-0.0005269 * s + 0.0076296) * s - 0.0482727) * s + 0.1836938) * s - 0.565899));
}
float lobe(float depth, float height, float cosine, float facing, bool hard) {
float t = unit(depth / height);
float band = hard ? mix(t < 1.0 ? 1.0 : 0.0, 1.0 - t, 0.75) : 1.0 - t;
band *= unit(depth / uPixel + 0.5) * unit((height - depth) / uPixel + 0.5);
return band * unit((facing - cosine) / max(1.0 - cosine, 1e-4));
}
float shine(float value, float amount) {
return value / ((1.0 - value) * (1.0 / amount - 2.0) + 1.0);
}
float rim(float distance, vec2 normal) {
float height = uRecipe[rimHeight];
if (height <= 0.0) return 0.0;
float shifted = distance + uRecipe[rimOffset];
float depth = -shifted;
bool stroke = uRecipe[rimOffset] < 0.0 && abs(height + uRecipe[rimOffset]) < 0.001;
float covered = unit(0.5 - distance / uPixel);
float radial = 1.0;
float inner = 1.0 - covered;
if (!stroke) {
float t = 1.0 - unit(depth / height);
radial = mix(t != 0.0 ? 1.0 : 0.0, t, 0.75);
inner = unit((shifted + height) / uPixel + 0.5);
}
float envelope = radial * inner * unit(depth / uPixel + 0.5);
float cosine = cos(uRecipe[rimSpread]);
vec2 lobes = unit2((vec2(normal.x, -normal.x) - cosine) / max(1.0 - cosine, 1e-4)) * envelope;
return shine(lobes.x, uRecipe[rimAmount]) + shine(lobes.y, uRecipe[rimAmount]);
}
vec3 tinted(vec3 c) {
float amount = uRecipe[tintAmount];
return amount > 0.0 ? mix(c, clamp(apply(uTint, c), 0.0, 1.0), amount) : c;
}
vec3 deepen(vec3 c, float hairline) {
return c * (1.0 + uRecipe[rimBias] * hairline * (3.0 - 2.0 * c));
}
void main() {
vec2 p = gl_FragCoord.xy * uFragment.xy + uFragment.zw;
vec3 shape = field(p);
float distance = shape.x;
vec2 normal = shape.yz;
float covered = unit(0.5 - distance / uPixel);
vec4 result = vec4(0.0);
if (covered < 1.0 && uRecipe[shadowOpacity] > 0.0) {
float d = field(p - vec2(0.0, uRecipe[shadowOffset])).x;
float a = falloff(d / uRecipe[shadowRadius]) * uRecipe[shadowOpacity];
result = vec4(vec3(uRecipe[shadowRed], uRecipe[shadowGreen], uRecipe[shadowBlue]), 1.0)
* (uRecipe[shadowAlpha] * a);
}
if (covered > 0.0) {
vec3 c = face(p, distance, normal);
result = mix(result, vec4(tinted(c), 1.0), covered);
}
if (uRecipe[ringOpacity] > 0.0 && (covered > 0.0 || uRecipe[ringMask] < 1.0)) {
float d = field(p - vec2(0.0, uRecipe[ringOffset])).x / uRecipe[ringBlur];
float band = unit(
falloff(d * 0.70710678) - falloff((d + uRecipe[ringWidth] / uRecipe[ringBlur]) * 0.70710678)
);
float ring = uRecipe[ringOpacity] * band * mix(1.0, covered, uRecipe[ringMask]);
result = result * (1.0 - ring) + vec4(0.0, 0.0, 0.0, ring);
}
float hairline = rim(distance, normal);
if (hairline > 1e-5) {
vec3 behind = vec3(0.0);
vec3 c = result.rgb;
float over = hairline;
if (result.a < 1.0) {
behind = page(p, 0.0);
vec3 toned = tone(behind);
toned = uRecipe[rimBias] < 0.0 ? min(toned, behind) : max(toned, behind);
toned = deepen(mix(behind, toned, hairline), hairline);
if (uTintOut && uRecipe[tintAmount] > 0.0) {
float reached = unit(0.5 - (distance + uRecipe[rimOffset]) / uPixel);
toned = mix(toned, tinted(toned), reached);
over = max(over, reached * uRecipe[tintAmount]);
}
c = deepen(c, hairline) + toned * (1.0 - result.a);
} else c = deepen(c, hairline);
float a = result.a + (1.0 - result.a) * over;
result = vec4(c - (1.0 - a) * behind, a);
}
if (uRecipe[highlight] > 0.0 && distance < uPixel) {
float cosine = cos(uRecipe[highlightSpread]);
float soft = cos(uRecipe[highlightSpread] * 0.65);
float light = 0.0;
for (float up = -1.0; up < 2.0; up += 2.0) {
light += shine(lobe(-distance, 1.0, cosine, normal.y * up, true), 0.5);
light += shine(lobe(-distance, 8.0, soft, normal.y * up, false), 0.5 * 0.15);
}
light = unit(light * uRecipe[highlight]);
float luma = dot(result.rgb, LUMA);
vec3 vivid = uRecipe[highlightSaturation] * (result.rgb - luma) + uRecipe[highlightGain] * luma
+ uRecipe[highlightLift] * result.a;
result.rgb = mix(result.rgb, clamp(vivid, 0.0, result.a), light);
}
if (uRecipe[glowFill] + uRecipe[glow] > 0.0 && covered > 0.0) {
float luma = dot(result.rgb, LUMA);
result.rgb = mix(result.rgb, luma + 1.2 * (result.rgb - luma) + 0.05, uRecipe[glowFill] * covered);
float d = length(p - vec2(uRecipe[glowX], uRecipe[glowY])) / uRecipe[glowRadius];
vec3 lit = (luma + 1.5 * (result.rgb - luma)) * uRecipe[glowGain];
result.rgb = mix(result.rgb, clamp(lit, 0.0, 1.0), uRecipe[glow] * covered * 0.393 * exp(-1.2 * d * d));
}
color = clamp(result, 0.0, 1.0) * uRecipe[opacity];
}
`,bt=`#version 300 es
uniform vec4 uRect;
uniform vec2 uTarget;
out vec2 vUnit;
void main() {
vUnit = vec2(gl_VertexID & 1, gl_VertexID >> 1);
vec2 position = (uRect.xy + vUnit * uRect.zw) / uTarget * 2.0 - 1.0;
gl_Position = vec4(position, 0.0, 1.0);
}
`,En=`#version 300 es
precision highp float;
uniform sampler2D uImage;
uniform vec4 uSource;
uniform vec4 uClip;
uniform float uClipRadius;
uniform float uOpacity;
in vec2 vUnit;
out vec4 color;
void main() {
vec2 q = abs(gl_FragCoord.xy - uClip.xy) - uClip.zw + uClipRadius;
float distance = min(max(q.x, q.y), 0.0) + length(max(q, 0.0)) - uClipRadius;
float inside = clamp(0.5 - distance, 0.0, 1.0);
vec4 texel = texture(uImage, uSource.xy + vUnit * uSource.zw);
color = texel * (uOpacity * inside);
}
`,Tn=8,An=240,Cn=`${Object.entries(A).map(([t,e])=>`#define ${t} ${e}`).join(`
`)}
#define RECIPE_LENGTH ${pn}
`,zt=(t,e)=>{let i=Math.max(t.x,e.x),n=Math.max(t.y,e.y);return{x:i,y:n,width:Math.min(t.x+t.width,e.x+e.width)-i,height:Math.min(t.y+t.height,e.y+e.height)-n}},Bt=t=>t.width<=0||t.height<=0,Ln=class{#e=new OffscreenCanvas(1,1);#t;#i;#a;#n;#l;#r;#s=new Map;#o=new Map;#u;#h=[];#d=[];#f=0;#c=0;#p=!1;lost=!1;constructor(t,e){this.#u=e,this.#e.addEventListener("webglcontextlost",n=>{n.preventDefault(),this.lost=!0}),this.#e.addEventListener("webglcontextrestored",()=>{this.lost=!1,this.#m(),t()});let i=this.#e.getContext("webgl2",{alpha:!0,antialias:!1,depth:!1,powerPreference:"high-performance"});if(!i)throw Error("WebGL2 isn't available in this browser");this.#t=i,this.#m()}#m(){let t=this.#t;this.#p=!1,this.#s.clear(),this.#h=[];for(let e of this.#o.values())e.signature=[],e.output=null;this.#i=new wt(t,bt,En),this.#a=new wt(t,bt,kn),this.#n=new wt(t,bt,Mn),this.#l=new wt(t,bt,Sn.replace("precision highp float;",`precision highp float;
${Cn}`)),this.#r=new Rn(t),t.pixelStorei(t.UNPACK_PREMULTIPLY_ALPHA_WEBGL,!0),t.blendFunc(t.ONE,t.ONE_MINUS_SRC_ALPHA),t.bindVertexArray(t.createVertexArray())}get ready(){return this.#p||=[this.#i,this.#a,this.#n,this.#l].every(t=>t.ready),this.#p&&!this.lost}addSurface(t,e){let i={id:t,canvas:e,context:e.getContext("2d"),signature:[],measured:!1,frame:null,output:null,outputUsed:0,version:0};e.addEventListener("contextrestored",()=>{i.signature=[],this.#u()}),this.#o.set(t,i)}removeSurface(t){let e=this.#o.get(t)?.output;e&&Mt(this.#t,e),this.#o.delete(t)}setImage(t,e,i,n){let a=this.#t,s=this.#s.get(t);s||(s={texture:a.createTexture(),version:0,width:0,height:0},a.bindTexture(a.TEXTURE_2D,s.texture),a.texParameteri(a.TEXTURE_2D,a.TEXTURE_WRAP_S,a.CLAMP_TO_EDGE),a.texParameteri(a.TEXTURE_2D,a.TEXTURE_WRAP_T,a.CLAMP_TO_EDGE),a.texParameteri(a.TEXTURE_2D,a.TEXTURE_MIN_FILTER,a.LINEAR),this.#s.set(t,s)),a.bindTexture(a.TEXTURE_2D,s.texture);let{RGBA:r,UNSIGNED_BYTE:l}=a;a.texImage2D(a.TEXTURE_2D,0,r,i,n,0,r,l,e),s.width=i,s.height=n,s.version=++this.#f}dropImage(t){let e=this.#s.get(t);e&&this.#t.deleteTexture(e.texture),this.#s.delete(t)}draw(t,e,i,n){this.#c++,this.#d=i;for(let l of n)this.#o.get(l.id).frame=l;let a=[],s=0,r=()=>{if(a.length===0)return;let l=this.#e.transferToImageBitmap();for(let{surface:o,row:h,width:u,height:c}of a){let{canvas:d,context:f}=o;(d.width!==u||d.height!==c)&&(d.width=u,d.height=c),f.globalCompositeOperation="copy",f.drawImage(l,0,h,u,c,0,0,u,c)}l.close(),a.length=0,s=0};for(let[l,o]of i.entries()){if(o.kind!=="glass")continue;let h=this.#o.get(o.surface),u=h?.frame;if(!h||!u||u.width<=0||u.height<=0)continue;let c=jt(u,t),d=[t],f=this.#g(l,e,c,d,t);if(Pn(u,d),(h.measured||!u.meter)&&zn(d,h.signature))continue;h.signature=d,h.measured=u.meter;let p=Math.round(u.width*t),x=Math.round(u.height*t);s>0&&s+x>Math.max(this.#e.height,2048)&&r();let g=s+x;(this.#e.width<p||this.#e.height<g)&&(r(),this.#e.width=Math.max(this.#e.width,p),this.#e.height=Math.max(Math.min(2*this.#e.height,2048),g)),this.#v(h,u,f,c,t,s),a.push({surface:h,row:s,width:p,height:x}),s+=x}r(),this.#r.sweep();for(let l of this.#o.values())l.output&&this.#c-l.outputUsed>An&&(Mt(this.#t,l.output),l.output=null)}#g(t,e,i,n,a){let s=(c,{x:d,y:f,width:p,height:x})=>{let g=c*5,y=e[g+2],v=e[g+3];return{x:e[g]+d*y,y:e[g+1]+f*v,width:p*y,height:x*v}},r=[],l=c=>{n.push(K(c.x-i.x),K(c.y-i.y)),n.push(K(c.width),K(c.height))},o=(c,d)=>{Bt(zt(c.rect,c.clip))||(r.push(c),n.push(d,K(c.opacity),K(c.clipRadius)),l(c.rect),c.clip!==i&&l(c.clip))},h=this.#d[t],u=h.surface;for(let[c,d]of this.#d.slice(0,t).entries()){if(d.kind==="glass"){let g=this.#o.get(d.surface);if(!g?.frame)continue;let{x:y,y:v,width:w,height:m,scaleX:k,scaleY:T}=g.frame,S={x:y,y:v,width:w*k,height:m*T};if(Bt(zt(S,i)))continue;g.output||this.#x(g,c,e,a),g.outputUsed=this.#c;let{texture:P}=g.output;o({texture:P,source:[0,0,1,1],rect:S,clip:i,clipRadius:0,opacity:1,front:!1,content:!1},g.version);continue}if(d.only&&d.only!==u||d.except===u)continue;let f=d.opacity*e[d.space*5+4],p=i,x=0;for(let g of d.clips){let y=s(g.space,g),v=g.radius*e[g.space*5+2];v>0&&!On(y,p,v)&&(x=v),p=zt(p,y)}if(!(Bt(p)||f<=0))for(let g of d.images){if(g.density&&g.density!==h.density)continue;let y=d.frost&&{...d.frost,radius:d.frost.radius*e[d.space*5+2]},v=y?$n:this.#s.get(g.id);if(!v)continue;y&&n.push(K(y.radius),...y.color);let[w,m]=[g.inset/v.width,g.inset/v.height];o({texture:v.texture,source:[w,m,1-2*w,1-2*m],rect:s(d.space,g),clip:p,clipRadius:x,opacity:f,front:d.front,content:d.content===u,frost:y},v.version)}}return r}#x(t,e,i,n){let a=t.frame,s=Math.max(1,Math.round(a.width*n)),r=Math.max(1,Math.round(a.height*n));t.output=qt(this.#t,s,r);let l=jt(a,n),o=this.#g(e,i,l,[],n);this.#v(t,a,o,l,n,-1)}#v(t,e,i,n,a,s){let r=this.#t,l=e.recipe,o=se(l,a),h=Math.max(l[A.blur]*Math.max(l[A.blurAt0],l[A.blurAt2],l[A.blurAt3]),l[A.fillNormal]>0?l[A.fillBlur]:0,l[A.bleedOpacity]>0?l[A.bleedBlur]/2:0),u=Math.max(0,...i.map(({frost:b})=>b?1.2*b.radius:0)),c=Math.max(h,u),d=c>0?Math.max(2,Math.ceil(Math.log2(c*o*1.6))+1):1,f=Math.max(64,2**(d-1)),p=Math.ceil(n.width*o/f)*f,x=Math.ceil(n.height*o/f)*f,g=this.#r.get(p,x,d);r.enable(r.BLEND),r.bindFramebuffer(r.FRAMEBUFFER,g.framebuffers[0]),r.viewport(0,0,p,x),r.clearColor(0,0,0,0),r.clear(r.COLOR_BUFFER_BIT);let y=[p,x];for(let b of i)b.front||b.content||(b.frost?g=this.#y(g,b,b.frost,n,o):this.#w(b,n,o,o,y));let v=i.filter(b=>b.content),w=v.length>0?this.#r.get(p,x,1,g):void 0;if(w){r.bindFramebuffer(r.FRAMEBUFFER,w.framebuffers[0]),r.viewport(0,0,p,x),r.clear(r.COLOR_BUFFER_BIT);for(let b of v)this.#w(b,n,o,o,y);r.activeTexture(r.TEXTURE1),r.bindTexture(r.TEXTURE_2D,w.texture),r.activeTexture(r.TEXTURE0)}r.disable(r.BLEND),this.#b(g);let m=Math.min(Tn,e.shapes.length/8),k=new Float32Array(32),T=new Float32Array(32);for(let b=0;b<m;b++){let R=b*8;k.set(e.shapes.subarray(R,R+4),b*4),T.set(e.shapes.subarray(R+4,R+8),b*4)}let S=1/a,P={uBackdrop:0,uContent:1,uHasContent:+!!w,uCount:m,uShape:k,uRadii:T,uMelt:e.melt,uSoft:e.soft,uRecipe:l,uPixel:S,uDensity:o*e.scaleX,uMap:[e.scaleX*o/p,e.scaleY*o/x,(e.x+e.originX*e.scaleX-n.x)*o/p,(e.y+e.originY*e.scaleY-n.y)*o/x],uFace:Oe(l[A.faceWhite],l[A.faceBlack],l[A.faceSaturation],l[A.faceVeil]),uBleed:Oe(l[A.bleedWhite],l[A.bleedBlack],l[A.bleedSaturation],0),uTint:bn(l[A.tintRed],l[A.tintGreen],l[A.tintBlue],e.dark),uTintOut:+!e.dark};e.meter&&this.#k(e.id,g,k,m,P.uMap);let L=Math.round(e.width*a),O=Math.round(e.height*a);if(r.bindTexture(r.TEXTURE_2D,g.texture),t.output&&((t.output.width!==L||t.output.height!==O)&&(Mt(r,t.output),t.output=qt(r,L,O),r.bindTexture(r.TEXTURE_2D,g.texture)),r.bindFramebuffer(r.FRAMEBUFFER,t.output.framebuffers[0]),r.viewport(0,0,L,O),this.#l.draw({...P,uTarget:[L,O],uRect:[0,0,L,O],uFragment:[S,S,-e.originX,-e.originY]}),t.version=++this.#f),s<0)return;let C=this.#e.height-s-O,M=[this.#e.width,this.#e.height];r.bindFramebuffer(r.FRAMEBUFFER,null),r.viewport(0,0,...M),t.output?(r.bindTexture(r.TEXTURE_2D,t.output.texture),this.#i.draw({uTarget:M,uRect:[0,C,L,O],uSource:[0,1,1,-1],uClip:[L/2,C+O/2,L,O],uClipRadius:0,uOpacity:1})):this.#l.draw({...P,uTarget:M,uRect:[0,C,L,O],uFragment:[S,-S,-e.originX,(C+O)*S-e.originY]}),r.enable(r.BLEND);let E=a/e.scaleX,$={x:e.x,y:e.y+(C+O)/E};for(let b of i)b.front&&this.#w(b,$,E,-E,M)}#y(t,e,{radius:i,color:n,side:a},s,r){let l=this.#t,{width:o,height:h,levels:u}=t;l.disable(l.BLEND),this.#b(t);let c=this.#r.get(o,h,u,t);return l.bindTexture(l.TEXTURE_2D,t.texture),l.bindFramebuffer(l.FRAMEBUFFER,c.framebuffers[0]),l.viewport(0,0,o,h),this.#n.draw({uTarget:[o,h],uRect:[0,0,o,h],uBox:Pe(e,s,r,r),...ze(e,s,r,r),uOpacity:e.opacity,uBlur:i*r,uSide:a,uColor:n}),l.enable(l.BLEND),c}#w(t,e,i,n,a){let s=this.#t;s.bindTexture(s.TEXTURE_2D,t.texture),this.#i.draw({uTarget:a,uRect:Pe(t,e,i,n),uSource:t.source,...ze(t,e,i,n),uOpacity:t.opacity})}#b({texture:t,width:e,height:i,levels:n}){let a=this.#t;if(n===1)return;let s=this.#r.get(e>>1||1,i>>1||1,1);a.bindTexture(a.TEXTURE_2D,t),a.bindFramebuffer(a.FRAMEBUFFER,s.framebuffers[0]);for(let r=1;r<n;r++){let l=e>>r||1,o=i>>r||1;a.viewport(0,0,l,o),this.#a.draw({uTarget:[l,o],uRect:[0,0,l,o],uTexel:[1/l,1/o],uLevel:r-1}),a.copyTexSubImage2D(a.TEXTURE_2D,r,0,0,0,0,l,o)}}#k(t,e,i,n,[a,s,r,l]){let o=this.#t,h=e.levels-1,[u,c]=[e.width>>h||1,e.height>>h||1],[d,f,p,x]=[1,1,0,0];for(let S=0;S<n*4;S+=4){let[P,L,O,C]=i.subarray(S,S+4);d=Math.min(d,r+(P-O)*a),p=Math.max(p,r+(P+O)*a),f=Math.min(f,l+(L-C)*s),x=Math.max(x,l+(L+C)*s)}let g=Math.min(u-1,Math.max(0,Math.round(d*u))),y=Math.min(c-1,Math.max(0,Math.round(f*c))),v=Math.max(1,Math.min(u,Math.round(p*u))-g),w=Math.max(1,Math.min(c,Math.round(x*c))-y),m=v*w*4,k=o.createBuffer();o.bindBuffer(o.PIXEL_PACK_BUFFER,k),o.bufferData(o.PIXEL_PACK_BUFFER,m,o.STREAM_READ),o.bindFramebuffer(o.FRAMEBUFFER,e.framebuffers[h]),o.readPixels(g,y,v,w,o.RGBA,o.UNSIGNED_BYTE,0),o.bindBuffer(o.PIXEL_PACK_BUFFER,null);let T=o.fenceSync(o.SYNC_GPU_COMMANDS_COMPLETE,0);this.#h.push({id:t,buffer:k,bytes:m,done:T})}get measuring(){return this.#h.length>0}*measured(){let t=this.#t;for(;this.#h[0];){let{id:e,buffer:i,bytes:n,done:a}=this.#h[0];if(t.getSyncParameter(a,t.SYNC_STATUS)!==t.SIGNALED)return;this.#h.shift();let s=new Uint8Array(n);t.bindBuffer(t.PIXEL_PACK_BUFFER,i),t.getBufferSubData(t.PIXEL_PACK_BUFFER,0,s),t.bindBuffer(t.PIXEL_PACK_BUFFER,null),t.deleteBuffer(i),t.deleteSync(a);let r=0,l=0;for(let o=0;o<n;o+=4)r+=.2126*s[o]+.7152*s[o+1]+.0722*s[o+2],l+=s[o+3];yield[e,l>0?r/l:1]}}};function On(t,e,i){return t.x+i<=e.x&&t.y+i<=e.y&&t.x+t.width-i>=e.x+e.width&&t.y+t.height-i>=e.y+e.height}var Pe=({rect:t},e,i,n)=>[(t.x-e.x)*i,(t.y-e.y)*n,t.width*i,t.height*n],ze=({clip:t,clipRadius:e},i,n,a)=>({uClip:[(t.x+t.width/2-i.x)*n,(t.y+t.height/2-i.y)*a,t.width/2*n,t.height/2*Math.abs(a)],uClipRadius:e*n}),$n={texture:null,version:0,width:1,height:1},K=t=>Math.round(t*64);function Pn(t,e){e.push(t.scaleX,t.scaleY,t.width,t.height),e.push(t.originX,t.originY,t.melt,t.soft,+!!t.dark),e.push(...t.shapes,...t.recipe)}function zn(t,e){return t.length===e.length&&t.every((i,n)=>i===e[n])}var Bn=1/30,_n=class{#e;#t;#i=document.createElement("span");#a=0;#n;#l=0;#r=!1;constructor(t,e){this.#e=t,this.#t=e,this.#i.setAttribute("data-lg-ignore",""),this.#i.style.cssText="position:fixed;contain:strict;visibility:hidden;width:1px",document.documentElement.append(this.#i),new ResizeObserver(this.#o).observe(this.#i)}wake(){this.#a||=requestAnimationFrame(this.#s)}#s=t=>{this.#l=Math.min(Bn,(t-(this.#n??t-1e3/120))/1e3),this.#n=t,this.#a=requestAnimationFrame(this.#s),this.#i.style.height=this.#i.style.height==="1px"?"2px":"1px",this.#r=!0,this.#e(t,this.#l)};#o=()=>{this.#r&&(this.#r=!1,cancelAnimationFrame(this.#a),this.#a=0,this.#t(this.#n,this.#l)?this.wake():this.#n=void 0)}},Xn=`[data-lg-layer] {
position: absolute;
inset: 0;
z-index: -1;
contain: layout;
pointer-events: none;
& > canvas {
position: absolute;
max-width: none;
margin: 0;
transform-origin: 0 0;
}
}
[data-lg-layer="above"] {
z-index: 1;
}
:is([data-lg-menu-popup], [data-lg-row]):focus {
outline: none;
}
[data-lg-held],
[data-lg-held] * {
-webkit-user-select: none;
user-select: none;
}
@layer liquid-glass {
:where([data-lg-surface]) {
position: relative;
isolation: isolate;
}
[data-lg-flipped][data-lg-tone="dark"] {
color-scheme: dark;
color: #fff;
}
[data-lg-flipped][data-lg-tone="light"] {
color-scheme: light;
color: #000;
}
:where([data-lg-button], [data-lg-switch], [data-lg-item], [data-lg-toolbar-button]) {
appearance: none;
border: 0;
margin: 0;
padding: 0;
background: none;
color: inherit;
font: inherit;
text-decoration: none;
cursor: default;
}
:where(:root) {
--lg-button-height: 44px;
--lg-button-padding: 16px;
--lg-toolbar-item-size: 36px;
--lg-toolbar-item-padding: 0px;
--lg-toolbar-gap: 0px;
--lg-toolbar-padding: 4px;
--lg-toolbar-space: 8px;
--lg-tab-bar-height: 62px;
--lg-switch-height: 28px;
--lg-slider-height: 34px;
--lg-menu-font: 17px;
--lg-menu-row: 2.471em;
--lg-menu-padding: 0.588em;
--lg-menu-width: 14.706em;
}
@media (pointer: fine) {
:where(:root:not([data-lg-sizes="touch"])) {
--lg-button-height: 32px;
--lg-button-padding: 12px;
--lg-toolbar-item-size: 28px;
--lg-toolbar-padding: 2px;
--lg-tab-bar-height: 48px;
--lg-segmented-height: 28px;
--lg-switch-height: 20px;
--lg-slider-height: 24px;
--lg-menu-font: 13px;
--lg-menu-row: 28px;
--lg-menu-padding: 6px;
--lg-menu-width: 176px;
}
}
:where(
[data-lg-button],
[data-lg-switch],
[data-lg-slider],
[data-lg-pad],
[data-lg-segmented],
[data-lg-tabbar],
[data-lg-toolbar],
[data-lg-menu-trigger],
[data-lg-menu-layer]
) {
-webkit-tap-highlight-color: transparent;
-webkit-touch-callout: none;
-webkit-user-select: none;
user-select: none;
touch-action: manipulation;
}
:where(
[data-lg-button],
[data-lg-switch],
[data-lg-slider],
[data-lg-pad],
[data-lg-item],
[data-lg-toolbar-button]
) {
&:disabled,
&[data-disabled] {
opacity: 0.5;
}
&:focus-visible {
outline: var(--lg-focus-ring, 2px solid light-dark(#0088ff, #0091ff));
outline-offset: 2px;
}
}
:where([data-lg-thumb], [data-lg-pill]) {
position: absolute;
left: 0;
top: 0;
border-radius: 999px;
transform-origin: 0 0;
pointer-events: none;
}
:where([data-lg-lens]) {
position: absolute;
inset: 0;
z-index: 1;
pointer-events: none;
}
:where([data-lg-button], [data-lg-toolbar-button]) {
transition: -webkit-text-fill-color 0.4s;
& > :not([data-lg-ignore]) {
transition: opacity 0.4s;
}
&:is([data-lg-pressed], [data-lg-menu-trigger][data-popup-open]) {
-webkit-text-fill-color: color-mix(in srgb, currentcolor 60%, transparent);
transition-duration: 0.1s;
& > :not([data-lg-ignore]) {
-webkit-text-fill-color: currentcolor;
opacity: 0.6;
transition-duration: 0.1s;
}
}
}
:where([data-lg-button]) {
display: inline-flex;
align-items: center;
justify-content: center;
gap: 6px;
height: var(--lg-button-height);
padding: 0 var(--lg-button-padding);
box-sizing: border-box;
border-radius: 999px;
white-space: nowrap;
}
:where([data-lg-switch]) {
--height: var(--lg-switch-height);
position: relative;
flex: none;
display: inline-block;
width: calc(var(--height) * 2.25);
height: var(--height);
border-radius: 999px;
vertical-align: middle;
touch-action: none;
& > [data-lg-track] {
position: absolute;
inset: 0;
overflow: hidden;
border-radius: inherit;
background: light-dark(rgb(60 60 67 / 0.298), rgb(235 235 245 / 0.298));
}
& [data-lg-fill] {
--on: var(--lg-switch-on, light-dark(#34c759, #30d158));
position: absolute;
left: 0;
top: 0;
width: calc(var(--height) * 22.5);
height: 100%;
background: linear-gradient(to right, var(--on) 10%, rgb(from var(--on) r g b / 0) 90%);
&:dir(rtl) {
left: auto;
right: 0;
background-image: linear-gradient(
to left,
var(--on) 10%,
rgb(from var(--on) r g b / 0) 90%
);
}
}
& > [data-lg-thumb] {
background: #fff;
}
}
:where([data-lg-pad]) {
position: relative;
touch-action: none;
& > [data-lg-thumb] {
box-sizing: border-box;
border: 3px solid #fff;
background: var(--lg-pad-fill, transparent);
box-shadow: 0 1px 10px rgb(0 0 0 / 0.3);
}
}
:where([data-lg-slider]) {
position: relative;
--height: var(--lg-slider-height);
height: var(--height);
min-width: 80px;
border-radius: 999px;
touch-action: pan-y;
& > [data-lg-track] {
position: absolute;
left: 0;
top: 50%;
translate: 0 -50%;
width: 100%;
height: 6px;
overflow: hidden;
border-radius: 999px;
background: var(--lg-slider-track, light-dark(rgb(0 0 0 / 0.1), rgb(255 255 255 / 0.1)));
}
& [data-lg-fill] {
display: block;
height: 100%;
border-radius: 999px;
background: var(--lg-slider-fill, light-dark(#0088ff, #0091ff));
}
& > [data-lg-ticks] {
position: absolute;
inset: calc(50% + var(--height) * 0.235) calc(var(--height) / 2) auto;
display: flex;
justify-content: space-between;
& > span {
width: 3px;
height: 3px;
border-radius: 50%;
background: currentColor;
opacity: 0.3;
}
}
& > [data-lg-thumb] {
background: #fff;
box-shadow: 0 1px 10px rgb(0 0 0 / 0.14);
&::after {
content: "";
position: absolute;
inset: -8px -6px;
pointer-events: auto;
touch-action: none;
}
}
}
:where([data-lg-segmented]) {
position: relative;
display: inline-grid;
grid-auto-flow: column;
grid-auto-columns: 1fr;
height: var(--lg-segmented-height, 32px);
border-radius: 999px;
background: light-dark(rgb(118 118 128 / 0.12), rgb(118 118 128 / 0.24));
font-size: 13px;
touch-action: pan-y;
& > [data-lg-pill] {
background: light-dark(#fff, rgb(235 235 245 / 0.3));
}
&[data-lg-segmented="glass"] {
--height: var(--lg-segmented-height, 48px);
height: var(--height);
background: none;
font-size: clamp(13px, var(--height) * 0.3125, 15px);
& > [data-lg-pill] {
background: none;
}
& > [data-lg-segment] {
font-weight: 400;
}
}
}
:where([data-lg-segment]) {
position: relative;
display: flex;
align-items: center;
justify-content: center;
gap: 6px;
min-width: 32px;
padding: 0 9px;
border-radius: 999px;
white-space: nowrap;
transition: opacity 0.2s ease;
&[data-selected] {
font-weight: 500;
}
&[data-pressed] {
opacity: 0.3;
}
}
:where([data-lg-segmented="glass"], [data-lg-tabbar]) > [data-lg-pill] {
backdrop-filter: blur(2px) saturate(1.062) brightness(0.807) contrast(1.4);
}
:where([data-lg-segmented="glass"], [data-lg-tabbar]):is(
[data-lg-tone="dark"],
[data-lg-tone="dark"] *
)
> [data-lg-pill] {
backdrop-filter: blur(2px) saturate(1.379) brightness(0.763) contrast(1.14);
}
:where([data-lg-tabbar]) {
--tint: var(--lg-tab-tint, light-dark(#0088ff, #0091ff));
--height: var(--lg-tab-bar-height);
--icon: var(--lg-tab-icon-size, calc(var(--height) * 28 / 62));
position: relative;
width: max-content;
max-width: 100%;
height: var(--height);
border-radius: 999px;
font-size: 10px;
font-weight: 500;
line-height: 12px;
touch-action: none;
& > [data-lg-tabs] {
position: relative;
display: flex;
height: 100%;
padding: 0 8px;
box-sizing: border-box;
}
& > [data-lg-tabs="tinted"] {
position: absolute;
inset: 0;
color: var(--tint);
font-weight: 600;
opacity: 0;
pointer-events: none;
}
&:not([data-lg-lifted]) [data-lg-tab][data-selected] {
color: var(--tint);
font-weight: 600;
}
}
:where([data-lg-tab]) {
position: relative;
flex: 1 1 auto;
width: calc(var(--height) * 1.5 + 1px);
min-width: 0;
height: calc(100% - 8px);
box-sizing: border-box;
margin: 4px -4px;
padding: calc((var(--height) - var(--icon) - 22px) / 2) 4px 0;
display: flex;
flex-direction: column;
align-items: center;
gap: 1px;
border-radius: 999px;
font: inherit;
& > [data-lg-tab-icon] {
flex: none;
display: grid;
width: var(--icon);
height: var(--icon);
& > * {
width: 100%;
height: 100%;
}
}
& > [data-lg-tab-label] {
max-width: 100%;
overflow: hidden;
text-overflow: ellipsis;
white-space: nowrap;
}
}
:where([data-lg-toolbar]) {
display: inline-flex;
align-items: center;
gap: var(--lg-toolbar-gap);
padding: var(--lg-toolbar-padding);
box-sizing: border-box;
border-radius: 999px;
}
:where([data-lg-toolbar-button]) {
position: relative;
flex: none;
display: inline-flex;
align-items: center;
justify-content: center;
gap: 6px;
min-width: var(--lg-toolbar-item-size);
height: var(--lg-toolbar-item-size);
padding: 0 var(--lg-toolbar-item-padding);
border-radius: 999px;
white-space: nowrap;
&[aria-pressed="true"] {
background: var(--lg-highlight, light-dark(rgb(0 0 0 / 0.12), rgb(255 255 255 / 0.15)));
}
}
:where([data-lg-toolbar-separator]) {
flex: none;
align-self: center;
width: 1px;
height: 50%;
margin: 0 4px;
background: currentColor;
opacity: 0.15;
}
:where([data-lg-spacer]) {
flex: none;
width: calc(var(--lg-toolbar-space) + 2 * var(--lg-toolbar-padding));
}
:where([data-lg-highlight]) {
position: absolute;
left: 0;
top: 0;
border-radius: var(--lg-menu-corner, var(--lg-row-radius, 22px));
background: var(--lg-highlight, light-dark(rgb(0 0 0 / 0.12), rgb(255 255 255 / 0.15)));
opacity: 0;
pointer-events: none;
transition:
transform 0.16s cubic-bezier(0.2, 0.8, 0.3, 1),
opacity 0.3s cubic-bezier(0.2, 0.8, 0.3, 1);
}
:where([data-lg-menu-layer]) {
position: fixed;
inset: 0;
width: auto;
height: auto;
margin: 0;
padding: 0;
border: 0;
overflow: visible;
background: none;
&[data-lg-closing] {
pointer-events: none;
}
}
:where([data-lg-menu-popup]) {
position: absolute;
display: flex;
--row: var(--lg-menu-row);
--around: var(--lg-menu-padding);
--lg-menu-corner: min(var(--lg-row-radius, 999px), var(--row) * 0.524);
border-radius: calc(var(--lg-menu-corner) + var(--around));
width: var(--lg-menu-width);
max-width: calc(100vw - 16px);
max-height: min(30.6em, 100dvh - 16px);
box-sizing: border-box;
outline: none;
color: light-dark(rgb(0 0 0 / 0.96), rgb(255 255 255 / 0.96));
font-size: var(--lg-menu-font);
line-height: 1.1765;
&[data-lg-closing] {
pointer-events: none;
}
}
:where([data-lg-menu-list]) {
--lead: 1.059em;
--indent: 0em;
position: relative;
flex: 1;
min-width: 0;
padding: var(--around);
overflow: hidden auto;
overscroll-behavior: contain;
scrollbar-width: none;
touch-action: pan-y;
}
:where([data-lg-row]) {
position: relative;
display: flex;
align-items: center;
min-height: var(--row);
padding-block: 0.45em;
padding-inline: var(--lead) 1.059em;
box-sizing: border-box;
border-radius: var(--lg-menu-corner);
outline: none;
color: inherit;
text-decoration: none;
cursor: default;
&[data-current] {
background: var(--lg-highlight, light-dark(rgb(0 0 0 / 0.12), rgb(255 255 255 / 0.15)));
}
&[data-destructive] {
color: light-dark(#ff383c, #ff4245);
}
&[aria-disabled="true"] {
opacity: 0.3;
}
&[data-lg-title] {
font-weight: calc(400 + 200 * var(--lg-unfolded, 1));
}
&[data-lg-open] {
opacity: 0;
}
}
:where([data-lg-title] ~ *) {
opacity: var(--lg-unfolded, 1);
}
:where([data-lg-menu-list]:has([data-lg-row]:not([data-lg-title]) > [data-lg-check])) {
--lead: 1.941em;
}
:where([data-lg-check]) {
position: absolute;
inset-inline-start: 0.647em;
width: 0.765em;
fill: none;
stroke: currentColor;
stroke-width: 2;
stroke-linecap: round;
stroke-linejoin: round;
}
:where([data-lg-row-icon]) {
flex: none;
display: grid;
place-items: center;
width: 1.412em;
height: 1.412em;
margin-block: -0.2em;
margin-inline-end: 0.706em;
& > :is(svg, img) {
width: 1.176em;
height: 1.176em;
}
}
:where([data-lg-menu-list]:has([data-lg-row]:not([data-lg-title]) > [data-lg-row-icon])) {
--indent: 2.118em;
}
:where([data-lg-row]:not(:has(> [data-lg-row-icon])) > [data-lg-row-text]) {
padding-inline-start: var(--indent);
}
:where([data-lg-row-text]) {
flex: 1;
min-width: 0;
overflow-wrap: break-word;
}
:where([data-lg-row-detail]) {
display: block;
margin-top: 0.077em;
font-size: 0.765em;
line-height: 1.385;
opacity: 0.6;
}
:where([data-lg-chevron]) {
flex: none;
width: 0.529em;
margin-inline: 0.235em -0.05em;
fill: none;
stroke: currentColor;
stroke-width: 2.2;
stroke-linecap: round;
stroke-linejoin: round;
&:dir(rtl) {
--down: -90deg;
scale: -1 1;
}
[data-lg-title] > & {
rotate: calc(var(--down, 90deg) * var(--lg-unfolded, 1));
}
}
:where([data-lg-menu-heading]) {
padding-block: 0.92em 0.46em;
padding-inline: 1.385em 2.153em;
font-size: 0.765em;
font-weight: 500;
line-height: 1.385;
opacity: 0.6;
}
:where([data-lg-menu-separator]) {
height: 1px;
margin: var(--around) 0.824em;
background: light-dark(rgb(0 0 0 / 0.08), rgb(255 255 255 / 0.08));
}
}
`;function In(){let t=new CSSStyleSheet;t.replaceSync(Xn),document.adoptedStyleSheets=[t,...document.adoptedStyleSheets]}function Dn(t){let{x:e,y:i,width:n,height:a}=t.getBoundingClientRect(),s=(o,h)=>h>0&&Math.abs(o-h)>.5?o/h:1,r=s(n,t.offsetWidth),l=s(a,t.offsetHeight);return{x:e,y:i,width:n/r,height:a/l,scaleX:r,scaleY:l}}function Hn(t,e){let i={x:0,y:0},n=a=>Number.isInteger(rt(a*devicePixelRatio));if(n(e.x)&&n(e.y))return i;for(let a=t;a;a=a.parentElement){let{transform:s,translate:r}=getComputedStyle(a);if(s!=="none"){let{e:l,f:o}=new DOMMatrixReadOnly(s);i.x+=l,i.y+=o}if(r!=="none"){let[l="0px",o="0px"]=r.split(" "),{offsetWidth:h=0,offsetHeight:u=0}=a;i.x+=X(l,h),i.y+=X(o,u)}}return i}function ni(t,e=getComputedStyle(t)){let[i,n,a,s]=[e.borderTopLeftRadius,e.borderTopRightRadius,e.borderBottomRightRadius,e.borderBottomLeftRadius].map(r=>{let l=Number.parseFloat(r);return r.endsWith("%")?l/100*Math.min(t.offsetWidth,t.offsetHeight):l});return[i,n,a,s]}function le(t,e){let{x:i,y:n,width:a,height:s}=t,r=Math.min(a,s)/2,l=typeof e=="object"?e:[0,0,0,0].map(()=>e==="capsule"?r:e);return[i+a/2,n+s/2,a/2,s/2,...l.map(o=>Math.min(o,r))]}var Fn=0,Wn=class{id=++Fn;host;canvas=document.createElement("canvas");#e=document.createElement("span");options;look;glow;away=new Set;darkness=0;luma;covered;place={x:0,y:0,width:0,height:0,scaleX:1,scaleY:1};#t;#i="light";#a="light";#n=new Set;#l=0;#r={x:0,y:0};#s;#o;#u="";#h;#d=!1;constructor(t,e,i=!1){this.host=t,this.options=e,this.#h=i,this.#e.setAttribute("aria-hidden","true"),this.#e.setAttribute("data-lg-layer",i?"above":"");for(let n of[this.#e,this.canvas])n.setAttribute("data-lg-ignore","");this.#e.append(this.canvas),t.setAttribute("data-lg-surface",""),this.attach()}attach(){this.host.prepend(this.#e)}get tone(){return this.#t??"light"}onTone(t){return this.#n.add(t),()=>{this.#n.delete(t)}}restyle(){let t=getComputedStyle(this.host);t.overflow!=="visible"&&!this.#d&&(this.#d=!0,console.warn("[liquid-glass] `overflow` on glass cuts off its shadow and rim. Put it on a child:",this.host));let{radius:e,tint:i,appearance:n="auto"}=this.options;this.#l=e??ni(this.host,t),this.#r=Hn(this.host,this.place),this.canvas.style.color=i??"",this.#s=i?Ht(getComputedStyle(this.canvas).color):void 0;let a=getComputedStyle(this.host.parentElement??this.host),s=a.colorScheme;this.#i=/^(only )?dark$/.test(s)?"dark":/^(only )?light$/.test(s)?"light":s==="normal"?Nn(Ht(a.color))>.5?"dark":"light":matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light",this.#a=n==="auto"?this.#i:n}get adapts(){let{appearance:t="auto",tint:e}=this.options;return t==="auto"&&!e&&!this.#h&&Math.min(this.place.width,this.place.height)<=88}settle(t){let e=this.#a;if(this.adapts&&this.luma!==void 0){let a=this.#t??e,[s,r]=this.#a==="light"?[.1,.3]:[.7,.9];e=this.luma<s?"dark":this.luma>r?"light":a}let i=+(e==="dark");if(e!==this.#t){this.#t===void 0&&(this.darkness=i),this.#t=e,this.host.setAttribute("data-lg-tone",e),this.host.toggleAttribute("data-lg-flipped",e!==this.#i);for(let a of this.#n)a()}let n=t/.3;return this.darkness+=Math.max(-n,Math.min(n,i-this.darkness)),this.darkness===i}recipe(t,e,i=this.options.material??"regular"){let n=s=>re(i,{side:t,dark:s,pixelRatio:e}),a=ie(n(!1),n(!0),this.darkness).slice();if(this.#s){let[s,r,l,o]=this.#s;a.set([s,r,l,o],A.tintRed)}if(this.glow){let{amount:s,fill:r,x:l,y:o,radius:h}=this.glow;a.set([s,r,l,o,h],A.glow)}return a}looks(t){let{place:e}=this;if(this.look)return this.look(e,this);if(this.away.has(this.host))return null;let{width:i,height:n}=e;if(i<1||n<1)return null;let a=this.recipe(Math.min(i,n),t),s=ei(a);return{recipe:a,box:{x:-s,y:-s,width:i+2*s,height:n+2*s},shapes:Float32Array.from(le({x:0,y:0,width:i,height:n},this.#l))}}position(t,e){if(this.#o=void 0,!t||t.shapes.length===0)return;let{box:i}=t,{place:n,host:a}=this,s=p=>Math.round(p*e)/e,r=n.scaleX===1&&n.scaleY===1,l=r?s(n.x+i.x)-n.x:i.x,o=r?s(n.y+i.y)-n.y:i.y,h=Math.ceil(i.width*e)/e,u=Math.ceil(i.height*e)/e,c={x:n.x-this.#r.x,y:n.y-this.#r.y},d=s(c.x+i.x)-c.x,f=s(c.y+i.y)-c.y;return this.#o={x:l,y:o,width:h,height:u,pixelRatio:e,left:d-a.clientLeft,top:f-a.clientTop,shiftX:l-d,shiftY:o-f},{x:l,y:o,width:h,height:u}}put(){let t=this.#o,e=t&&Object.values(t).map(rt).join();e!==this.#u&&(this.#u=e,this.canvas.hidden=!t,t&&Object.assign(this.canvas.style,{left:`${rt(t.left)}px`,top:`${rt(t.top)}px`,translate:`${rt(t.shiftX)}px ${rt(t.shiftY)}px`,width:`${Math.round(t.width*t.pixelRatio)}px`,height:`${Math.round(t.height*t.pixelRatio)}px`,scale:String(1/t.pixelRatio)}))}detach(){this.#e.remove();for(let t of["data-lg-surface","data-lg-tone","data-lg-flipped"])this.host.removeAttribute(t)}},Nn=([t=0,e=0,i=0])=>.2126*t+.7152*e+.0722*i,rt=t=>Math.round(t*1e3)/1e3,Yn=250,Un=96,Gn=300,jn=/^(transform|translate|scale|opacity|offset|computedOffset|easing|composite)$/,qn=class{#e=new Ln(()=>{this.#a.reset(),this.#i.reset(),this.invalidate()},()=>this.invalidate());#t=document.createElement("style");#i=new ki(this.#e,()=>this.wake());#a=new tn(this.#e,this.#i);#n=new Map;#l=new Set;roles=new Map;#r=new zi;#s=new Map;#o=new Set;#u=!0;#h=!0;#d=[];#f=[];#c="";#p=0;#m=0;#g=!1;#x=[];#v=new ResizeObserver(()=>this.invalidate());#y=new _n((t,e)=>{for(let i of this.#l)i(e,t)||this.#l.delete(i)},(t,e)=>this.#S(t,e));constructor(){In(),this.#t.setAttribute("data-lg-ignore",""),document.head.append(this.#t),this.backdrop="Canvas",Ei(()=>this.invalidate()),this.#w()}set backdrop(t){this.#t.style.color=t,this.invalidate()}add(t,e={},i=!1){let n=new Wn(t,e,i);return this.#n.set(t,n),this.#v.observe(t),this.#e.addSurface(n.id,n.canvas),this.invalidate(),n}remove(t){this.#n.delete(t.host),this.#v.unobserve(t.host),this.#e.removeSurface(t.id),t.detach(),this.#n.size===0&&this.#i.reset(),this.invalidate()}surfaceOf(t){return this.#n.get(t)}animate(t){this.#l.add(t),this.wake()}drive(t){let e=this.#s.get(t)??0;return this.#s.set(t,e+1),this.#r.moving.add(t),e===0&&this.invalidate(),()=>{let i=this.#s.get(t)-1;this.#s.set(t,i),i>0||(this.#s.delete(t),this.#r.moving.delete(t),this.#r.forget(t),this.invalidate())}}drawn(){return this.invalidate(),new Promise(t=>this.#x.push(t))}invalidate(){this.#u=this.#h=!0,this.wake()}wake(){this.#p=performance.now()+Gn,this.#n.size>0&&document.visibilityState==="visible"&&this.#y.wake()}#w(){let t=()=>this.invalidate(),e=()=>this.wake(),i={capture:!0,passive:!0};addEventListener("scroll",e,i);let n=()=>{this.#r.forgetAll(),this.invalidate()};addEventListener("resize",n);let a=()=>{matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener("change",()=>(a(),n()),{once:!0})};a(),document.addEventListener("pointerover",({buttons:s})=>s===0&&t(),i);for(let s of["pointerdown","pointerup","focusin","focusout","input","change","toggle"])addEventListener(s,t,i);for(let s of["transitionrun","animationstart","transitionend","transitioncancel","animationend"])addEventListener(s,()=>{this.#g=!0,t()},i);for(let s of["load","loadeddata","emptied"])document.addEventListener(s,t,i);document.addEventListener("visibilitychange",t),document.fonts.addEventListener("loadingdone",()=>{qi(),this.#r.forgetAll(),this.invalidate()}),matchMedia("(prefers-color-scheme: dark)").addEventListener("change",t),new MutationObserver(s=>this.#b(s)).observe(document,{subtree:!0,childList:!0,attributes:!0,characterData:!0})}#b(t){let e=!1;for(let{target:i,type:n,attributeName:a,addedNodes:s,removedNodes:r}of t){if(n==="attributes"){let l=i;if(l.hasAttribute("data-lg-ignore")||a?.startsWith("data-lg-")||a==="style"&&this.#s.has(l))continue}else if(n==="childList"){let l=this.#n.get(i);l&&!l.canvas.isConnected&&l.attach();let o=h=>h instanceof Element&&h.hasAttribute("data-lg-ignore");if([...s,...r].every(o))continue}this.#r.forget(i),Ci(i),e=!0}e&&(this.#g=!0,this.invalidate())}#k(){this.#g=!1;let t=this.#o.size,e=new Set;for(let i of document.getAnimations()){let{effect:n}=i;if(i.playState!=="running"||!(n instanceof KeyframeEffect))continue;let{target:a}=n;if(!a||n.pseudoElement||a.closest("[data-lg-ignore]"))continue;this.#g=!0;let s=n.getKeyframes().every(r=>Object.keys(r).every(l=>jn.test(l))&&!/rotate|skew|matrix|3d/.test(String(r.transform)));a.matches("svg *")||e.add(a),!s&&this.#R(a)&&(this.#u=!0)}for(let i of this.#o)e.has(i)||(this.#o.delete(i),this.#s.has(i)||this.#r.moving.delete(i),this.#r.forget(i),this.#u=!0);for(let i of e)this.#o.has(i)||(this.#o.add(i),this.#r.moving.add(i),this.#r.forget(i),this.#u=!0);t!==this.#o.size&&(this.#u=!0)}#M(t,e){let i=(n,a)=>e.x>=n&&e.y>=a&&e.x+e.width<=n+t.width&&e.y+e.height<=a+t.height;return i(t.x,t.y)||i(t.x+t.scrollX-scrollX,t.y+t.scrollY-scrollY)}#R(t){let e=t.getBoundingClientRect();return[...this.#n.values()].some(i=>{let{x:n,y:a,width:s,height:r,scaleX:l,scaleY:o}=i.place;return ht(e,{x:n-100,y:a-100,width:s*l+200,height:r*o+200})})}#S(t,e){if(this.#n.size===0||document.visibilityState!=="visible")return!1;if(!this.#e.ready)return this.#l.size>0||!this.#e.lost;this.#g&&this.#k();let i=devicePixelRatio,n=t-this.#m>Yn;n&&(this.#m=t);let a=!0,s=[],r=new Map,l=new Map,o={x:-64,y:-64,width:innerWidth+128,height:innerHeight+128},h=[...this.#n.values()];for(let[f,p]of this.#e.measured())for(let x of h)x.id===f&&(x.luma=p);for(let f of h)f.place=Dn(f.host),this.#h&&f.restyle();this.#h=!1;for(let f of this.#r.used)f.measure();for(let f of h){f.settle(e)||(a=!1);let p=f.looks(i),x=f.position(p,i);if(!p||!x)continue;let{place:g}=f,y={id:f.id,x:g.x+x.x*g.scaleX,y:g.y+x.y*g.scaleY,scaleX:g.scaleX,scaleY:g.scaleY,width:x.width,height:x.height,originX:-x.x,originY:-x.y,recipe:p.recipe,dark:f.darkness>.5,shapes:p.shapes,melt:p.melt??0,soft:p.soft??0,meter:n&&f.adapts},v=jt(y,i);if(!ht(v,o))continue;s.push(y);let w=f.covered!==void 0&&!this.#M(f.covered,v);w&&(this.#u=!0);let m=w?Un:0,k={id:f.id,region:{x:v.x-m,y:v.y-m,width:v.width+2*m,height:v.height+2*m},density:wn(p.recipe,i)};r.set(f.host,k),l.set(f.id,k)}let u=s.map(f=>f.id).join(),c=[...this.#r.used].some(f=>f.strayed);if(this.#u||c||u!==this.#c){this.#u=!1,this.#c=u;for(let f of h){let p=l.get(f.id)?.region;f.covered=p&&{...p,scrollX,scrollY}}this.#E(r,l,i)}let d=new Float32Array(this.#f.length*5);for(let[f,{x:p,y:x,scaleX:g,scaleY:y,opacity:v}]of this.#f.entries())d.set([p,x,g,y,v],f*5);for(let f of h)f.put();this.#i.send(),this.#e.draw(i,d,this.#d,s);for(let f of this.#x.splice(0))f();return this.#l.size>0||this.#g||this.#i.restless||this.#e.measuring||!a||t<this.#p}#E(t,e,i){this.#r.begin();let n=new ln({root:document.documentElement,spaces:this.#r,glass:t,roles:this.roles,backdrop:getComputedStyle(this.#t).color}),a=n.run();this.#i.watch(n.live),this.#f=[];let s=new Map;this.#d=this.#a.layers(a,e,r=>{let l=s.get(r);return l===void 0&&(l=this.#f.push(r)-1,s.set(r,l)),l},i)}},Kn;function tt(){return Kn??=new qn}function Vn(t,{interactive:e,...i}={}){let n=tt(),a=n.add(t,i),s=e?te(n,t,r=>{a.glow=r}):void 0;return{get tone(){return a.tone},onTone:r=>a.onTone(r),update(r){a.options=r,n.invalidate()},remove(){s?.(),n.remove(a)}}}var Jn=()=>tt().drawn(),Qn=()=>tt().invalidate();var Zn=t=>{tt().backdrop=t};var ta=()=>({});var H=ta;var Ya=H({});var Ua=H(null);var Ga=H(null);var ja=[[1/16,100],[1/8,82],[.25,66],[.5,50],[1,36]],qa=Array.from({length:9},(t,e)=>{let i=e/8;return[i,i*i*(3-2*i)]});var ai={up:{size:[.27,.625],impulse:.032},down:{size:[.5,.7],impulse:.016}},ri={size:[.25,1],impulse:0},si={knob:ai,thumb:ai,lens:{up:ri,down:ri}},ea=[.4,1],ia=.22,hi=class{surface;size=new _(0,[.25,1]);glass=new _(0,[.25,1]);#e=new Xe;#t;#i;#a;#n=document.createElement("span");#l={x:0,y:0};#r=[0,0];#s=[0,0];#o=!1;#u=0;#h="";constructor(t,e){this.#i=t,this.#t=e,this.#n.setAttribute("data-lg-lens",""),e.control.append(this.#n),this.surface=t.add(this.#n,{},!0),this.surface.look=i=>this.#c(i.width,i.height),this.#a=t.drive(e.pill),e.material!=="lens"&&t.roles.set(e.pill,{content:this.surface.id})}get lifted(){return this.#o||this.glass.value>0}lift(){this.#o=!0,this.#u=0;let{size:t,impulse:e}=si[this.#t.material].up;this.size.to(1,t,e),this.glass.to(1,t,e)}lower(){this.#o=!1}place(t,e,i){this.#l=t,this.#r=e,this.#s=i}step(t){if(this.#u+=t,!this.#o&&this.size.target===1&&this.#u>=ia){let{size:n,impulse:a}=si[this.#t.material].down;this.size.to(0,n,a),this.glass.to(0,ea)}let e=this.glass.value>0||this.glass.target>0,i=[this.size.step(t),this.glass.step(t,.002)].includes(!0);if(e){this.#e.step(t)&&(i=!0);let[n,a]=this.size.target===1?this.#s:this.#r,s={x:this.#l.x+this.#e.x.value,y:this.#l.y+this.#e.y.value};this.#e.follow(s,n,a,this.#o,t)}return this.#t.control.toggleAttribute("data-lg-lifted",this.glass.value>.5),this.#f(),i||this.size.target===1}#d(){let t=this.size.value,{scaleX:e,scaleY:i,x:n,y:a}=this.#e,s=z(this.#r[0],this.#s[0],t)*e.value,r=z(this.#r[1],this.#s[1],t)*i.value;return{x:this.#l.x+n.value*e.value-s/2,y:this.#l.y+a.value*i.value-r/2,width:s,height:r}}#f(){let{pill:t}=this.#t,[e,i]=this.#r,n=`${e}px ${i}px`;n!==this.#h&&(this.#h=n,t.style.width=`${e}px`,t.style.height=`${i}px`,this.#i.invalidate());let a=this.#d(),[s,r]=[a.width/(e||1),a.height/(i||1)];t.style.transform=s===1&&r===1?`translate(${a.x}px, ${a.y}px)`:`translate(${a.x}px, ${a.y}px) scale(${s}, ${r})`,t.style.opacity=String(1-D(this.glass.value))}#c(t,e){let i=D(this.glass.value);if(i===0)return null;let{margin:n=32,material:a}=this.#t,s=this.#d(),r=Math.min(s.width,s.height),l=re(a,{side:r,dark:this.surface.darkness>.5,pixelRatio:devicePixelRatio});return{recipe:ie(ti[a],l,i),box:{x:-n,y:-n,width:t+2*n,height:e+2*n},shapes:Float32Array.from(le(s,"capsule"))}}remove(){this.#a(),this.#i.roles.delete(this.#t.pill),this.#i.remove(this.surface),this.#n.remove()}};var[na,li]=[63,28],q={off:20.5,on:42.5,rest:[37,24],lifted:[58,38.33]},oi=25,aa=class{#e;#t;#i;#a;#n;#l;#r;#s=0;#o=1;#u=0;#h=0;#d=!1;#f=!1;#c;#p;constructor(t,e,i,n){this.#e=t,this.#t=e,this.#c=this.#p=i,this.#a=new _(i?q.on:q.off,[.3,1]),this.#n=new _(i?0:-567,[.68,1]),this.#i=new hi(t,{material:"knob",control:e.control,pill:e.pill}),this.#r=t.drive(e.fill),this.#l=Zt(e.control,{down:({x:a},s)=>{if(e.control.matches(":disabled"))return!1;this.#d=this.#f=!0,this.#u=a,this.#o=Qt(s),this.#p=this.#c,this.#h=this.#s=0,this.#i.lift(),this.#y()},move:({x:a})=>{this.#s=(a-this.#u)/this.#g*(this.#m?-1:1);let s=this.#c?-25:oi,r=this.#s-this.#h;Math.sign(r)!==Math.sign(s)||Math.abs(r)<=oi||(this.#f=!1,this.#h=this.#s,this.#x(!this.#c))},up:(a,s)=>{this.#d=!1,s?this.#x(this.#p):this.#f&&this.#x(!this.#c),this.#i.lower(),this.#c!==this.#p&&n(this.#c),this.#y()}}),this.#v(0)}get#m(){return Ie(this.#t.control)}get#g(){return this.#t.control.offsetHeight/li||1}set(t){t===this.#c||this.#d||(this.#x(t),this.#y())}#x(t){t!==this.#c&&(this.#c=t,this.#n.velocity=0,this.#n.to(t?0:-567,t?[.68,1]:[.4,1]))}#v=t=>{let e=((this.#d?this.#p:this.#c)?q.on:q.off)+(this.#d?this.#s:0),i=D(e,q.off,q.on);this.#a.to(i+Kt(e-i,this.#o));let n=[this.#a.step(t,.01),this.#n.step(t,.5)].includes(!0),a=this.#g,s=this.#m?-1:1,r=na*a/2,l=([o,h])=>[o*a,h*a];return this.#i.place({x:r+(this.#a.value*a-r)*s,y:li/2*a},l(q.rest),l(q.lifted)),this.#t.fill.style.transform=`translateX(${this.#n.value*a*s}px)`,this.#i.step(t)||n};#y(){this.#e.animate(this.#v)}layout(){this.#y()}remove(){this.#l(),this.#r(),this.#i.remove()}};var Ka=16/62;var Va=H({value:null,choose:()=>{}});var Ja=H("radio");var Qa=H(!1);var{max:Za,min:tr}=Math;var er=H(null);var ir=H(null);var nr=H(null);export{hi as Lens,_ as Spring,aa as SwitchMotion,Kt as band,D as clamp,Vn as glass,Jn as glassDrawn,z as mix,Qt as pullOf,Qn as refreshGlass,Zn as setGlassBackdrop,tt as theEngine};
