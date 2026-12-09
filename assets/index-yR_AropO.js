const n={state:"Idle",wpos:[0,0,0],mpos:[0,0,0],feed:0,spindle:0,feedOv:100,rapidOv:100,spindleOv:100,sdFile:null,sdPct:0},G={X:0,Y:1,Z:2,A:3,B:4,C:5};function P(){const{state:t,wpos:e,mpos:s,feed:i,spindle:o,feedOv:a,rapidOv:r,spindleOv:l,sdFile:c,sdPct:d}=n,f=e.map(M=>M.toFixed(3)).join(","),u=s.map(M=>M.toFixed(3)).join(",");let m=`<${t}|WPos:${f}|MPos:${u}|FS:${i},${o}|Ov:${a},${r},${l}>`;return c&&(m=m.slice(0,-1)+`|SD:${d.toFixed(2)},${c}>`),m}let b=0;function C(){return b}function I(t){t===33?(n.state==="Run"||n.state==="Jog")&&(n.state="Hold"):t===126?n.state==="Hold"&&(n.state="Run"):t===24?(n.state="Idle",n.feed=0,n.spindle=0,b++):t===133?n.state==="Jog"&&(n.state="Idle"):t===144?n.feedOv=100:t===145?n.feedOv=Math.min(200,n.feedOv+10):t===146?n.feedOv=Math.max(10,n.feedOv-10):t===149?n.rapidOv=100:t===150?n.rapidOv=50:t===151?n.rapidOv=25:t===153?n.spindleOv=100:t===154?n.spindleOv=Math.min(200,n.spindleOv+10):t===155&&(n.spindleOv=Math.max(10,n.spindleOv-10))}const w=/\$J=.*?F(\d+(?:\.\d+)?)\s+([XYZABC])(-?\d+(?:\.\d+)?)/i,v=/G10\s+L20\s+P0\s+([XYZABC])(-?\d+(?:\.\d+)?)/i,_=/G91\s+G0\s+([XYZ])(-?\d+(?:\.\d+)?)/i,O=/G90\s+G53\s+G0\s+([XYZ])(-?\d+(?:\.\d+)?)/i,D=/S(\d+)\s+(M3|M4)/i,S=t=>new Promise(e=>setTimeout(e,t));async function F(t,e){let s=0;for(;s<t||n.state==="Hold";){if(b!==e)return!1;if(n.state==="Hold"){await S(50);continue}const i=Math.min(50,t-s);await S(i),s+=i}return b===e}async function x(t,e,s=b){if(t=t.trim(),!t||t.startsWith("PING"))return!0;if(s!==b&&(/\bG38\.\d\b/i.test(t)||v.test(t)||_.test(t)||O.test(t)||w.test(t)))return!1;if(t==="?")return e(P()+`
`),!0;if(t==="$H"||t.toUpperCase()==="$HOME")return n.state="Home",n.feed=2e3,await S(1500),n.wpos=[0,0,0],n.mpos=[0,0,0],n.state="Idle",n.feed=0,e(`ok
`),!0;let i=t.match(/\$H([XYZABC])/i);if(i){const o=G[i[1].toUpperCase()]??0;return n.state="Home",await S(800),n.wpos[o]=n.mpos[o]=0,n.state="Idle",e(`ok
`),!0}if(i=t.match(w),i){const o=parseFloat(i[1]),a=G[i[2].toUpperCase()]??0,r=parseFloat(i[3]);return n.state="Jog",n.feed=Math.round(o),await S(Math.min(Math.abs(r)/(o/60)*1e3,2e3)),n.state==="Jog"&&(a<n.wpos.length&&(n.wpos[a]+=r,n.mpos[a]+=r),n.state="Idle",n.feed=0),e(`ok
`),!0}if(/\bG38\.\d\b/i.test(t)){const o=t.match(/\bF(\d+(?:\.\d+)?)\b/i),a=t.match(/\b([XYZ])(-?\d+(?:\.\d+)?)\b/i);if(o&&a){const r=parseFloat(o[1]),l=G[a[1].toUpperCase()]??0,c=parseFloat(a[2]),d=b;if(n.state!=="Hold"&&(n.state="Run"),n.feed=Math.round(r),!await F(Math.min(Math.abs(c/2)/(r/60)*1e3,3e3),d))return!1;const f=/\bG38\.3\b/i.test(t),u=f?c:c/2;return l<n.wpos.length&&(n.wpos[l]+=u,n.mpos[l]+=u),n.state="Idle",n.feed=0,e(`[PRB:${n.mpos[0].toFixed(3)},${n.mpos[1].toFixed(3)},${n.mpos[2].toFixed(3)}:${f?0:1}]
`),e(`ok
`),!0}}if(i=t.match(_),i){const o=G[i[1].toUpperCase()]??0,a=parseFloat(i[2]);return await F(0,s)?(o<n.wpos.length&&(n.wpos[o]+=a,n.mpos[o]+=a),e(`ok
`),!0):!1}if(i=t.match(O),i){const o=G[i[1].toUpperCase()]??0,a=parseFloat(i[2]);if(!await F(0,s))return!1;if(o<n.mpos.length){const r=n.mpos[o]-n.wpos[o];n.mpos[o]=a,n.wpos[o]=a-r}return e(`ok
`),!0}if(i=t.match(D),i)return n.spindle=parseInt(i[1]),e(`ok
`),!0;if(/^M5\b/i.test(t))return n.spindle=0,e(`ok
`),!0;if(i=t.match(v),i){const o=G[i[1].toUpperCase()]??0;return o<n.wpos.length&&(n.wpos[o]=parseFloat(i[2])),e(`ok
`),!0}return t==="$SS"?(e(`[MSG:INFO: FluidNC v3.8 (Simulator)]
`),e(`[MSG:INFO: Connecting to STA SSID: SimNet]
`),e(`[MSG:INFO: Connected - IP is 127.0.0.1]
`),e(`[MSG:INFO: Probe Pin: GPIO_22]
`),e(`ok
`),!0):t==="$X"?(n.state="Idle",e(`ok
`),!0):t==="$Motors/Disable"?(e(`[MSG:INFO: Motors disabled]
`),e(`ok
`),!0):(i=t.match(/\$SD\/Run=(.*)/i),i?(k(i[1],e),!0):(e(`ok
`),!0))}async function k(t,e){n.state="Run",n.sdFile=t,n.sdPct=0,n.feed=1500;for(let s=0;s<=100&&n.state==="Run";s+=5)n.sdPct=s,await S(400);n.state="Idle",n.sdFile=null,n.sdPct=0,n.feed=0;try{e(`ok
`)}catch{}}class X extends EventTarget{static CONNECTING=0;static OPEN=1;static CLOSING=2;static CLOSED=3;CONNECTING=0;OPEN=1;CLOSING=2;CLOSED=3;readyState=0;binaryType="arraybuffer";url;protocol;bufferedAmount=0;extensions="";onopen=null;onclose=null;onerror=null;onmessage=null;statusTimer=null;constructor(e,s){super(),this.url=e,this.protocol=Array.isArray(s)?s[0]??"":s??"",setTimeout(()=>this._open(),80)}_open(){this.readyState=1;const e=String(Math.floor(Math.random()*9e3)+1e3),s=new Event("open");this.onopen?.(s),this.dispatchEvent(s),this._emit(`CURRENT_ID:${e}
`),this.statusTimer=setInterval(()=>{this.readyState===1&&this._emit(P()+`
`)},500)}_emit(e){const s=new MessageEvent("message",{data:e});this.onmessage?.(s),this.dispatchEvent(s)}send(e){if(this.readyState===1)if(e instanceof ArrayBuffer||ArrayBuffer.isView(e)){const s=e instanceof ArrayBuffer?new Uint8Array(e):new Uint8Array(e.buffer,e.byteOffset,e.byteLength);if(s.length===1){I(s[0]);return}this._handleText(new TextDecoder().decode(s))}else typeof e=="string"&&this._handleText(e)}commandQueue=Promise.resolve();_handleText(e){for(const s of e.split(`
`)){if(!s.trim())continue;const i=C();this.commandQueue=this.commandQueue.then(()=>{if(this.readyState===1)return x(s,o=>this._emit(o),i)}).catch(()=>{})}}close(e,s){if(this.readyState===3)return;this.statusTimer&&(clearInterval(this.statusTimer),this.statusTimer=null),this.readyState=3;const i=new CloseEvent("close",{wasClean:!0,code:e??1e3,reason:s??""});this.onclose?.(i),this.dispatchEvent(i)}}const p=new Map([["/sd/demo.gcode",{isDir:!1,content:`; FigUI Demo G-code
G21         ; mm mode
G90         ; absolute positioning
G0 Z5 F3000 ; safe height
G0 X0 Y0
G1 Z-1 F100 ; plunge
G1 X50 F500
G1 Y50
G1 X0
G1 Y0
G0 Z5
M5
M30
`}],["/sd/square.gcode",{isDir:!1,content:`; Simple square pocket
G21 G90 G17
G0 Z5
G0 X10 Y10
G1 Z-2 F100
G1 X40 F600
G1 Y40
G1 X10
G1 Y10
G0 Z5
M30
`}],["/sd/circle.gcode",{isDir:!1,content:`; Circle arc demo
G21 G90
G0 Z5 F3000
G0 X25 Y0
G1 Z-1 F100
G2 X25 Y0 I-25 J0 F400
G0 Z5
M30
`}],["/localfs/config.yaml",{isDir:!1,content:`# FluidNC Simulator Config
name: FigUI Demo Machine
board: 6 Pack

axes:
  shared_stepper_disable_pin: gpio.2

  x:
    steps_per_mm: 200
    max_rate_mm_per_min: 5000
    acceleration_mm_per_sec2: 200
    max_travel_mm: 300
    motor0:
      stepstick:
        step_pin: gpio.12
        direction_pin: gpio.14

  y:
    steps_per_mm: 200
    max_rate_mm_per_min: 5000
    acceleration_mm_per_sec2: 200
    max_travel_mm: 300
    motor0:
      stepstick:
        step_pin: gpio.26
        direction_pin: gpio.27

  z:
    steps_per_mm: 400
    max_rate_mm_per_min: 1500
    acceleration_mm_per_sec2: 80
    max_travel_mm: 100
    motor0:
      stepstick:
        step_pin: gpio.15
        direction_pin: gpio.2
`}]]);function H(t){const e=p.get(t);return e&&!e.isDir?e.content:null}function g(t,e){p.set(t,{isDir:!1,content:e})}function R(t){p.delete(t);for(const e of p.keys())e.startsWith(t+"/")&&p.delete(e)}function N(t,e){const s=p.get(t);s&&(p.set(e,s),p.delete(t))}function A(t){const e=new Set,s=[],i=t.endsWith("/")?t:`${t}/`;for(const[o,a]of p){if(!o.startsWith(i))continue;const r=o.slice(i.length);if(!r)continue;const l=r.split("/")[0];if(e.has(l))continue;e.add(l);const c=r.includes("/");s.push({name:l,size:c?-1:new TextEncoder().encode(a.content).length,isDir:c})}return s.sort((o,a)=>o.name.localeCompare(a.name))}function Z(){let e=0;for(const[,s]of p)e+=new TextEncoder().encode(s.content).length;return{total:16777216,used:e,occupation:Math.round(e/16777216*100)}}const Y=["FW version:FluidNC v4.0.0-sim","FW target:grbl-embedded","FW HW:Direct SD","primary sd:/sd/","secondary sd:/ext/","authentication:no","webcommunication:Sync:8081:demo.sim","hostname:fluidnc-sim","axis:3"].join("#"),$=JSON.stringify({EEPROM:[{F:"nvs",P:"WiFi/Mode",H:"WiFi/Mode",T:"B",V:"1",M:"0",S:"0",O:[{OFF:0},{STA:1},{AP:2}]},{F:"nvs",P:"Hostname",H:"Hostname",T:"S",V:"fluidnc-sim",M:"0",S:"32"},{F:"nvs",P:"HTTP/Enable",H:"HTTP/Enable",T:"B",V:"1",M:"0",S:"0",O:[{Disabled:0},{Enabled:1}]},{F:"nvs",P:"Grbl/Resolution/X",H:"Grbl/Resolution/X",T:"R",V:"200.000",M:"0",S:"100000"},{F:"nvs",P:"Grbl/Resolution/Y",H:"Grbl/Resolution/Y",T:"R",V:"200.000",M:"0",S:"100000"},{F:"nvs",P:"Grbl/Resolution/Z",H:"Grbl/Resolution/Z",T:"R",V:"400.000",M:"0",S:"100000"},{F:"nvs",P:"Grbl/MaxRate/X",H:"Grbl/MaxRate/X",T:"R",V:"5000.000",M:"0",S:"100000"},{F:"nvs",P:"Grbl/MaxRate/Y",H:"Grbl/MaxRate/Y",T:"R",V:"5000.000",M:"0",S:"100000"},{F:"nvs",P:"Grbl/MaxRate/Z",H:"Grbl/MaxRate/Z",T:"R",V:"1500.000",M:"0",S:"100000"},{F:"nvs",P:"Grbl/Acceleration/X",H:"Grbl/Acceleration/X",T:"R",V:"200.000",M:"0",S:"100000"},{F:"nvs",P:"Grbl/Acceleration/Y",H:"Grbl/Acceleration/Y",T:"R",V:"200.000",M:"0",S:"100000"},{F:"nvs",P:"Grbl/Acceleration/Z",H:"Grbl/Acceleration/Z",T:"R",V:"80.000",M:"0",S:"100000"},{F:"nvs",P:"Grbl/MaxTravel/X",H:"Grbl/MaxTravel/X",T:"R",V:"300.000",M:"0",S:"100000"},{F:"nvs",P:"Grbl/MaxTravel/Y",H:"Grbl/MaxTravel/Y",T:"R",V:"300.000",M:"0",S:"100000"},{F:"nvs",P:"Grbl/MaxTravel/Z",H:"Grbl/MaxTravel/Z",T:"R",V:"100.000",M:"0",S:"100000"},{F:"nvs",P:"Grbl/MaxSpindleSpeed",H:"Grbl/MaxSpindleSpeed",T:"R",V:"24000.000",M:"0",S:"100000"},{F:"nvs",P:"Grbl/HomingCycleEnable",H:"Grbl/HomingCycleEnable",T:"B",V:"1",M:"0",S:"0",O:[{Disabled:0},{Enabled:1}]},{F:"nvs",P:"Grbl/HardLimitsEnable",H:"Grbl/HardLimitsEnable",T:"B",V:"0",M:"0",S:"0",O:[{Disabled:0},{Enabled:1}]},{F:"nvs",P:"Grbl/SoftLimitsEnable",H:"Grbl/SoftLimitsEnable",T:"B",V:"0",M:"0",S:"0",O:[{Disabled:0},{Enabled:1}]}]});function h(t,e="text/plain"){return new Response(t,{status:200,headers:{"Content-Type":e}})}function T(t,e){const s=A(t+(e==="/"?"":e)),i=Z();return h(JSON.stringify({files:s.map(o=>({name:o.name,shortname:o.name,size:o.isDir?-1:o.size,isDir:o.isDir,datetime:""})),path:e,total:i.total,used:i.used,occupation:i.occupation,status:"Ok"}),"application/json")}async function V(t){const e=t.get("cmd")??t.get("plain")??"";if(e==="[ESP800]")return h(Y);if(e==="[ESP800]json=yes")return h(JSON.stringify({data:{FWVersion:"FluidNC v4.0.0-sim",WebCommunication:"Synchronous",WebSocketPort:"8081",WebSocketIP:"demo.sim",HostName:"fluidnc-sim",Authentication:"Disabled",Axisletters:"XYZ"}}),"application/json");if(e==="[ESP400]")return h($,"application/json");const s=[];return await x(e,o=>{for(const a of o.split(`
`))a.trim()&&s.push(a)})?h(s.length>0?s.join(`
`)+`
`:"ok"):h("")}function E(t,e,s,i){const o=e.get("action")??"",a=e.get("path")??"/",r=e.get("filename")??"",l=e.get("newname")??"";return t==="POST"&&s?(s.forEach((c,d)=>{d==="myfile[]"&&c instanceof File&&c.text().then(f=>g(i+a+"/"+c.name,f))}),T(i,a)):(o==="delete"&&R(i+a+(r?"/"+r:"")),o==="deletedir"&&R(i+a+(r?"/"+r:"")),o==="createdir"&&g(i+a+"/"+r+"/.keep",""),o==="rename"&&r&&l&&N(i+a+"/"+r,i+a+"/"+l),T(i,a))}function W(t){let e=t;try{e=decodeURIComponent(t)}catch{return new Response("Bad request",{status:400})}const s=e.startsWith("/sd/")?e:"/localfs/"+e.split("/").slice(2).join("/"),i=H(s);return i!==null?h(i):new Response("Not found",{status:404})}function L(){const t=window.fetch.bind(window);window.fetch=async(e,s)=>{const i=typeof e=="string"?e:e instanceof URL?e.href:e.url,o=new URL(i,window.location.href),a=o.pathname,r=(s?.method??"GET").toUpperCase();if(a==="/command"||a==="/command_silent")return await V(o.searchParams);if(a==="/upload"){const c=r==="POST"&&s?.body instanceof FormData?s.body:null;return E(r,o.searchParams,c,"/sd")}if(a==="/files"){const c=r==="POST"&&s?.body instanceof FormData?s.body:null;return E(r,o.searchParams,c,"/localfs")}if(a.startsWith("/sd/")||a.startsWith("/localfs/")||a.startsWith("/ext/"))return W(a);const l=o.origin===window.location.origin?H("/localfs"+a):null;return r==="GET"&&l!==null?h(l):t(e,s)}}function U(){const t=window.XMLHttpRequest;window.XMLHttpRequest=function(){const s=new t;let i=!1,o=null;const a={onprogress:null};return new Proxy(s,{get(r,l){if(i&&l==="status")return 200;if(i&&l==="readyState")return 4;if(i&&l==="upload")return a;if(l==="open")return(d,f,...u)=>{const m=new URL(String(f),location.href).pathname;i=m==="/upload"||m==="/files",i||s.open.call(s,d,f,...u)};if(l==="send")return d=>{if(i){const f=d instanceof FormData?d:null;f&&f.forEach((u,m)=>{if(m==="myfile[]"&&u instanceof File){const M=f.get("path")??"/";u.text().then(y=>g("/sd"+M+u.name,y))}}),setTimeout(()=>o?.(new ProgressEvent("load",{loaded:100,total:100})),80)}else s.send.call(s,d)};if(l==="setRequestHeader")return(d,f)=>{i||s.setRequestHeader.call(s,d,f)};if(l==="abort")return()=>s.abort.call(s);const c=Reflect.get(r,l,r);return typeof c=="function"?c.bind(r):c},set(r,l,c){if(l==="onload"&&(o=c),i&&l==="onload")return!0;try{Reflect.set(r,l,c,r)}catch{}return!0}})}}function B(){window.WebSocket=X,L(),U(),document.addEventListener("DOMContentLoaded",()=>{const t=document.createElement("div");t.style.cssText=["position:fixed","top:0","left:50%","transform:translateX(-50%)","background:#f59e0b","color:#000","padding:2px 14px","font-size:11px","font-weight:700","letter-spacing:0.5px","border-radius:0 0 6px 6px","z-index:9999","pointer-events:none","font-family:sans-serif"].join(";"),t.textContent="DEMO — Simulated machine, no hardware needed",document.body.appendChild(t)})}export{B as installDemoMode};
