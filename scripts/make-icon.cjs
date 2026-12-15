// Draws the ATMOS MV app icon (cyclone spiral with an atoll eye) as icon.svg, bleed.svg and maskable.svg in the current folder.
// The PNG sizes were made from these with a headless browser (see the commit that added this file).
const fs=require('fs');
// tapered spiral arms (log spiral), filled
function arm(phase,{r0=52,r1=205,turn=1.35,w0=58,n=80}={}){
 const pts=[],back=[];
 for(let i=0;i<=n;i++){const t=i/n, a=phase+t*turn*Math.PI*2*0.5, r=r0+(r1-r0)*Math.pow(t,1.1), w=w0*Math.pow(Math.sin(Math.PI*Math.min(1,t*1.0+0.12)),1.1)*(1-0.55*t);
  const ca=Math.cos(a), sa=Math.sin(a);
  pts.push([256+ca*(r+w/2),256+sa*(r+w/2)]); back.push([256+ca*(r-w/2),256+sa*(r-w/2)]);}
 const all=pts.concat(back.reverse());
 return 'M'+all.map(p=>p[0].toFixed(1)+' '+p[1].toFixed(1)).join('L')+'Z';}
function art(s){return `<g transform="translate(256 256) scale(${s}) translate(-256 -256)">
 <circle cx="256" cy="256" r="170" fill="url(#halo)"/>
 <g fill="#fff">${[0,1,2].map(k=>`<path d="${arm(k*2*Math.PI/3-Math.PI/2)}" opacity="${[1,.95,.9][k]}"/>`).join('')}</g>
 <circle cx="256" cy="256" r="40" fill="url(#lagoon)"/>
 <circle cx="256" cy="256" r="36" fill="none" stroke="#f0fdfa" stroke-width="9" stroke-dasharray="26 8" stroke-linecap="round" transform="rotate(20 256 256)"/>
</g>`;}
const defs=`<defs>
 <linearGradient id="bg" x1="0" y1="0" x2=".35" y2="1"><stop offset="0" stop-color="#0b2a6b"/><stop offset=".6" stop-color="#0b4a86"/><stop offset="1" stop-color="#0891b2"/></linearGradient>
 <radialGradient id="halo"><stop offset="0" stop-color="#7dd3fc" stop-opacity=".45"/><stop offset="1" stop-color="#7dd3fc" stop-opacity="0"/></radialGradient>
 <radialGradient id="lagoon" cx=".45" cy=".4" r=".65"><stop offset="0" stop-color="#99f6e4"/><stop offset=".7" stop-color="#2dd4bf"/><stop offset="1" stop-color="#0d9488"/></radialGradient>
 <radialGradient id="sun" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#fef3c7"/><stop offset="1" stop-color="#fbbf24"/></radialGradient>
</defs>`;
const any=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${defs}<rect width="512" height="512" rx="114" fill="url(#bg)"/>${art(1)}</svg>`;
const bleed=s=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">${defs}<rect width="512" height="512" fill="url(#bg)"/>${art(s)}</svg>`;
fs.writeFileSync('icon.svg',any);fs.writeFileSync('bleed.svg',bleed(.9));fs.writeFileSync('maskable.svg',bleed(.88));
