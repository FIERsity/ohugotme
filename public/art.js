// Drawn on a shared 100-unit grid. The same paths are used on the canvas keepsake.
const animals = [
  // Chick
  `<path fill="#ffd766" d="M44 26C40 16 31 15 34 10Q38 5 49 18C47 5 54 3 56 9L55 21Q65 10 68 17Q69 21 58 26C80 29 91 48 90 67C89 85 71 91 50 91C23 92 9 82 10 65C10 45 24 29 44 26Z"/>
   <path stroke="none" fill="#fff1ac" d="M26 78Q50 65 75 78Q71 89 50 89Q30 89 26 78"/>
   <path fill="#f69845" stroke-width="3.1" d="M40 65Q51 56 60 65Q50 76 40 65Z"/>`,
  // Little penguin
  `<path fill="#73b4d4" d="M10 64C12 36 26 18 50 18C74 18 88 37 90 64C91 85 72 92 50 91C25 91 9 85 10 64Z"/>
   <path fill="#fffdf2" stroke="none" d="M50 52C37 33 16 48 15 67Q15 89 50 89Q85 89 85 67C84 47 63 33 50 52Z"/>
   <path fill="#f7b644" stroke-width="3" d="M41 65Q51 58 59 65L51 71Q49 72 41 65Z"/>
   <path fill="none" stroke="#a2d3e8" stroke-width="5" d="M30 35Q34 30 40 29"/>`,
  // Frog
  `<path fill="#a6d388" d="M14 47C5 18 38 12 45 33Q51 32 56 33C65 11 96 21 86 47C105 76 85 90 51 90C14 91-4 75 14 47Z"/>
   <path stroke="none" fill="#e5f3c4" d="M19 77Q48 58 81 77Q75 88 49 88Q25 88 19 77"/>
   <path fill="none" stroke-width="3.6" d="M33 57Q48 71 67 57"/>
   <path stroke-width="3" d="M46 48v1m8-1v1"/>`,
  // Bunny, one floppy ear
  `<path fill="#f6c5ce" d="M26 38C12 30 4 14 14 10C22 5 38 16 43 32Q51 30 57 32C56 12 63 2 72 5C83 8 76 30 72 39C84 45 92 57 90 71Q87 92 49 91Q8 92 10 68Q10 49 26 38Z"/>
   <path stroke="#e38e9f" stroke-width="6" d="M22 19l9 10M68 15l-3 11"/>
   <path stroke-width="3.5" fill="none" d="M40 69Q45 74 50 66Q56 74 60 69M48 64h4"/>`
];
export function animal(color, mood='idle', paws=false) {
  const frog=color===2;
  const dx=frog?21:17, y=frog?37:58;
  const eyes=[-dx,dx].map(d=>`<g transform="translate(${50+d} ${y})">
    <ellipse class="eye" display="${mood==='happy'?'none':'inline'}" rx="3.65" ry="4.7" fill="#503c30" stroke="none"/>
    <path class="smile-eye" d="M-5 1q5-9 10 0" fill="none" display="${mood==='happy'?'inline':'none'}"/>
    <path class="sleep-eye" d="M-5 0q5 6 10 0" fill="none" display="none"/>
  </g>`).join('');
  return `<svg class="pet ${mood}" data-pet="${color}" viewBox="0 0 100 100" width="100" height="100" fill="none" aria-hidden="true" stroke="#563f30" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" xmlns="http://www.w3.org/2000/svg">
    ${animals[color]}
    <g stroke="none" fill="#f18073" opacity=".64" transform="translate(0 ${frog?57:68})"><ellipse cx="23" rx="7" ry="4"/><ellipse cx="77" rx="7" ry="4"/></g>
    <g class="eyes">${eyes}</g>
    ${paws?pawsFor(color):''}
  </svg>`;
}

export const icons = {
  plus:'M12 5v14M5 12h14',
  code:'M5 9h14M5 15h14M11 4 8 20M17 4l-3 16',
  help:'M21.5 12a9.5 9.5 0 1 1-19 0 9.5 9.5 0 0 1 19 0ZM9 9a3 3 0 1 1 5 2.2q-2 1.2-2 2.7M12 17v.1',
  edit:'M5 15 16 4a2.8 2.8 0 0 1 4 4L9 19l-6 2 2-6Zm9-9 4 4',
  up:'M5 11l7-7 7 7M12 4v16',
  time:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2',
  send:'M3 10 21 3l-7 18-3-8-8-3Zm8 3 10-10',
  check:'M4 12l5 5L20 6',
  again:'M4 11a8 8 0 1 1 2 7M4 5v6h6',
  share:'M12 15V3m-4 4 4-4 4 4M5 11H4v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8h-1',
  settings:'M3 7h5m5 0h8M3 17h9m5 0h4M13 7a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0ZM17 17a2.5 2.5 0 1 1-5 0 2.5 2.5 0 1 1 5 0Z',
  close:'M6 6l12 12M18 6 6 18',
  copy:'M10 8h8q2 0 2 2v9q0 2-2 2h-8q-2 0-2-2v-9q0-2 2-2ZM15 5q0-2-2-2H5Q3 3 3 5v9q0 2 2 2'
};
export const icon = name=>`<svg class="glyph" viewBox="0 0 24 24" width="21" height="21" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${icons[name]}"/></svg>`;

// Lettered as strokes so the title keeps its shape without a display font.
export const titleArt=`<svg class="lettering" viewBox="0 0 531 123" fill="none" stroke="#53392a" stroke-width="9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M211 105Q306 91 396 101Q307 99 253 112" stroke="#f6cd6c" stroke-width="9" opacity=".85"/>
  <g transform="translate(5 10) rotate(-5 45 45)">
    <path d="M7 19L42 18M26 5L25 51M22 22Q18 35 4 43M28 27L42 38M54 50L53 9Q68 7 87 8L85 50M55 22L83 21M55 36L83 35M55 49L84 48"/>
    <path d="M15 65Q12 77 5 81M33 62Q28 88 48 87Q69 88 69 76M49 60L57 68M78 61L89 76"/>
  </g>
  <g transform="translate(110 9) rotate(3 43 46)">
    <path d="M5 14L54 10M27 14Q18 33 7 41Q29 39 48 35M42 25L55 41M9 58L52 55M32 45L31 78M4 84Q30 81 55 74M68 20L67 60M88 4L88 76Q89 94 71 85"/>
  </g>
  <path d="M220 58Q253 52 295 53" stroke-width="12"/>
  <g transform="translate(310 8) rotate(-3 44 45)">
    <path d="M5 36L32 33M19 13L17 70M4 77L32 66M43 26L79 24L78 49M36 51L91 49M60 5Q62 40 56 56Q49 78 32 88M62 55Q71 78 90 85"/>
  </g>
  <path d="M420 28Q448 23 480 23Q465 43 449 50Q461 78 455 92Q451 101 435 94" stroke-width="10"/>
  <path d="M518 23L510 67" stroke="#b45838" stroke-width="13"/><circle cx="506" cy="89" r="7.5" fill="#b45838" stroke="none"/>
</svg>`;

// Keep paws separate so the animals can hold the notes from behind.
function pawsFor(color) {
  return `<g fill="${['#ffda70','#88bfd9','#acd98f','#f8cdd3'][color]}" stroke-width="3.5">
    <path d="M15 89C15 75 34 75 34 89C35 99 15 99 15 89Z"/><path d="M66 89C65 75 86 76 85 89C85 99 66 99 66 89Z"/>
  </g>`;
}

function note(x, angle, paper, fold) {
  return `<g transform="translate(${x} 243) rotate(${angle})">
    <path fill="${paper}" d="M-100-95H100Q133-95 133-62V43Q133 51 126 58L96 88Q89 95 80 95H-100Q-133 95-133 62V-62Q-133-95-100-95Z"/>
    <path fill="${fold}" d="M82 95V65Q82 44 102 44H133Q133 51 126 58L96 88Q89 95 82 95Z"/>
  </g>`;
}

export function cover() {
  const seats = [[152,148,-5],[239,141,-5],[361,141,5],[448,148,5]];
  const layer = draw => seats.map(([x,y,angle],i)=>
    `<g transform="translate(${x} ${y}) rotate(${angle}) translate(-50 -89)">${draw(i)}</g>`
  ).join('');
  return `<svg class="cover" viewBox="0 0 600 400" xmlns="http://www.w3.org/2000/svg" role="img"
      aria-label="小鸡、企鹅、青蛙和兔子趴在黄蓝纸条上，铅笔和钢笔各写下一笔"
      fill="none" stroke="#563f30" stroke-width="4.8" stroke-linecap="round" stroke-linejoin="round">
    ${layer(i=>animal(i,i===2?'happy':'idle'))}
    ${note(157,-5,'#ffecab','#ffcd5b')}
    ${note(443,5,'#c6e8fa','#83c3e6')}
    ${layer(pawsFor)}
    <g class="writing">
      <path class="ink" stroke="#98613f" stroke-width="6" d="M233 249C214 277 196 231 177 255Q163 273 145 269"/>
      <g class="pen" transform="translate(145 269) rotate(-33)">
        <rect x="-24" y="-224" width="48" height="52" rx="17" fill="#ff9e90"/>
        <path fill="#ffd05d" d="M-24-178H24V-47L0-3-24-47Z"/>
        <path fill="#fff1cb" d="M-24-47Q-12-61 0-47Q12-61 24-47L4-5Q0 3-4-5Z"/>
        <path fill="#563f30" d="M-10-18H10L3-4Q0 2-3-4Z"/>
        <rect x="-26" y="-194" width="52" height="20" rx="6" fill="#fffaf0"/>
        <path stroke="#fff0a0" stroke-width="8" d="M-11-153V-89"/>
      </g>
    </g>
    <g class="writing">
      <path class="ink" stroke="#416f95" stroke-width="6" d="M367 258C400 219 414 296 455 269"/>
      <g class="pen" transform="translate(455 269) rotate(33)">
        <path fill="#ffda78" d="M-14-58L-20-33-3-5Q0 1 3-5L20-33 14-58Z"/>
        <path d="M0-28V-4" stroke-width="4"/><circle cy="-30" r="4" fill="#563f30" stroke="none"/>
        <path fill="#79bde4" d="M-24-197Q-24-224 0-224Q24-224 24-197V-111L18-55H-18L-24-111Z"/>
        <path d="M-11-191V-146" stroke="#c0eaff" stroke-width="8"/>
        <path d="M12-206H25Q36-206 36-195V-156" stroke-width="6"/>
        <rect x="-26" y="-126" width="52" height="17" rx="6" fill="#ffdb79"/>
        <rect x="-21" y="-67" width="42" height="14" rx="5" fill="#ffdb79"/>
      </g>
    </g>
    <path stroke="#e3a045" stroke-width="6" d="M-14 171l-19-8m26-7-11-16m25 7-4-17"/>
    <path stroke="#d69551" fill="#ffdc7e" transform="translate(11 14)" d="M605 119Q603 142 587 145Q603 147 605 170Q608 147 624 145Q608 142 605 119Z"/>
    <path stroke="#79a8ad" d="M635 114v17m-8-8h16M-10 311v22m-11-11h22"/>
    <path stroke="#d77b68" fill="#ffa79a" d="M300 32C281 8 265 38 300 55C335 38 319 8 300 32Z"/>
  </svg>`;
}

// Keep the nib on the visible end of the ink, including at the resting pose.
export function writeCover(){
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const cover=document.querySelector('.home .cover');
  if(!cover || reduced.matches)return;
  const pens=[...cover.querySelectorAll('.writing')].map(group=>{
    const ink=group.querySelector('.ink');
    const pen=group.querySelector('.pen');
    const length=ink.getTotalLength();
    const rest=pen.getAttribute('transform');
    ink.setAttribute('stroke-dasharray',length);
    return {ink,pen,length,rest};
  });
  const start=performance.now();
  function draw(now) {
    if(!cover.isConnected)return;
    let moving=false;
    for(const [index,{ink,pen,length,rest}] of pens.entries()){
      const t=Math.max(0, (now-start-index*140)/1050);
      if(t>=1 || reduced.matches){
        pen.setAttribute('transform',rest);
        ink.removeAttribute('stroke-dasharray');
        ink.removeAttribute('stroke-dashoffset');
        continue;
      }
      const distance=length*t*t*(3-2*t);
      const {x,y}=ink.getPointAtLength(distance);
      // Pivot at the outside of each sheet to clear the animals' paws.
      const tilt=Math.atan2((index?532:68)-x,y-150)*180/Math.PI;
      pen.setAttribute('transform',`translate(${x} ${y}) rotate(${tilt})`);
      ink.setAttribute('stroke-dashoffset',length-distance);
      moving=true;
    }
    if(moving)requestAnimationFrame(draw);
  }
  draw(start);
}
