'use strict';
(() => {
  document.querySelectorAll('.info-button').forEach(button=>button.addEventListener('click',()=>{const panel=document.getElementById(button.getAttribute('aria-controls'));panel.hidden=!panel.hidden;button.setAttribute('aria-expanded',String(!panel.hidden));}));
  const parties = ['Lab', 'Grn', 'Lnp', 'Phn'];
  const names = ['Labor', 'Greens', 'Liberal National', 'One Nation'];
  const colours = [[0.82,0.16,0.23],[0.12,0.60,0.32],[0.12,0.38,0.76],[0.91,0.49,0.13]];
  const vertices = [[-1,-0.57735,0.40825],[0,1.1547,0.40825],[1,-0.57735,0.40825],[0,0,-1.22474]];
  const error = document.querySelector('#error');
  if (typeof district_prefs === 'undefined') { error.textContent = 'Preference data could not be loaded.'; return; }
  const totals = district_prefs.field_names.map((_,i) => Object.values(district_prefs.data).reduce((sum,row) => sum + row[i], 0));
  const ballots = parties.map(() => []);
  district_prefs.field_names.forEach((field,i) => {
    if (field === 'None' || field === 'Total') return;
    const ranking = field.match(/Lab|Grn|Lnp|Phn/g);
    if (!ranking) return;
    const order = ranking.map(p => parties.indexOf(p));
    ballots[order[0]].push({order, count:totals[i]});
  });
  ballots.forEach(group => { const total = group.reduce((s,b) => s+b.count,0); group.forEach(b => b.weight=b.count/total); });
  let normaliseExhaustion=document.querySelector('#preference-mode').value==='normalise';
  // Ties are shown as unresolved, rather than deciding them by party order.
  const dotTally=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
  function winner(shares) {
    const active = [true,true,true,true];
    for (let round=0; round<3; round++) {
      const continuing=active.map((on,i)=>on?i:-1).filter(i=>i>=0);
      const counts=parties.map((_,i)=>dotTally(tally(i,continuing),shares));
      const remaining=counts.map((v,i)=>({v,i})).filter(x=>active[x.i]).sort((a,b)=>a.v-b.v);
      if (Math.abs(remaining[0].v-remaining[1].v)<1e-10) return -1;
      active[remaining[0].i]=false;
    }
    return active.indexOf(true);
  }
  const canvas=document.querySelector('#plot'), gl=canvas.getContext('webgl',{antialias:true});
  if(!gl){error.textContent='WebGL is unavailable in this browser.';return;}
  const shader=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));return s;};
  const program=gl.createProgram();
  gl.attachShader(program,shader(gl.VERTEX_SHADER,'attribute vec3 position; attribute vec4 colour; uniform vec2 offset; uniform float zoom; uniform vec2 rotation; uniform float aspect; uniform float roll; varying vec4 c; void main(){ float cy=cos(rotation.x),sy=sin(rotation.x),cx=cos(rotation.y),sx=sin(rotation.y); vec3 p=vec3(cy*position.x+sy*position.z,position.y,-sy*position.x+cy*position.z); p=vec3(p.x,cx*p.y-sx*p.z,sx*p.y+cx*p.z); p=vec3(cos(roll)*p.x-sin(roll)*p.y,sin(roll)*p.x+cos(roll)*p.y,p.z); gl_Position=vec4((p.x*zoom+offset.x)/aspect,p.y*zoom+offset.y,0.,1.); gl_PointSize=3.0; c=colour; }'));
  gl.attachShader(program,shader(gl.FRAGMENT_SHADER,'precision mediump float; varying vec4 c; void main(){gl_FragColor=c;}'));
  gl.linkProgram(program); gl.useProgram(program);
  const pos=gl.createBuffer(), col=gl.createBuffer();
  function attribute(buffer,name,size){gl.bindBuffer(gl.ARRAY_BUFFER,buffer);const loc=gl.getAttribLocation(program,name);gl.enableVertexAttribArray(loc);gl.vertexAttribPointer(loc,size,gl.FLOAT,false,0,0);}
  // Each elimination order defines linear inequalities on the starting shares.
  // Clip the vote-share tetrahedron against those inequalities to get exact regions.
  const epsilon = 1e-9;
  const dot = (a,b) => a.reduce((sum,v,i)=>sum+v*b[i],0);
  const interpolate = (a,b,t) => a.map((v,i)=>v+t*(b[i]-v));
  const centre = points => points[0].map((_,i)=>points.reduce((sum,p)=>sum+p[i],0)/points.length);
  const same = (a,b) => a.every((v,i)=>Math.abs(v-b[i])<epsilon);
  function clip(faces, plane) {
    const result=[], cut=[];
    const distances=faces.flat().map(p=>dot(plane,p));
    const crosses=distances.some(d=>d>epsilon) && distances.some(d=>d< -epsilon);
    for (const face of faces) {
      const out=[];
      for (let i=0;i<face.length;i++) {
        const a=face[i], b=face[(i+1)%face.length], da=dot(plane,a), db=dot(plane,b);
        if (da>=-epsilon) out.push(a);
        if (Math.abs(da)<=epsilon && !cut.some(q=>same(a,q))) cut.push(a);
        if ((da>epsilon && db< -epsilon)||(da< -epsilon && db>epsilon)) {
          const p=interpolate(a,b,da/(da-db)); out.push(p);
          if (!cut.some(q=>same(p,q))) cut.push(p);
        }
      }
      if (out.length>=3) result.push(out);
    }
    if (crosses && cut.length>=3) {
      const c=centre(cut), xyz=p=>[p[0],p[1],p[2]];
      const v=xyz(cut[0]).map((x,i)=>x-c[i]);
      const cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
      let normal;
      for(let i=1;i<cut.length;i++) {normal=cross(v,xyz(cut[i]).map((x,j)=>x-c[j]));if(Math.hypot(...normal)>epsilon)break;}
      const axis=cross(normal,v);
      cut.sort((a,b)=>Math.atan2(dot(xyz(a).map((x,i)=>x-c[i]),axis),dot(xyz(a).map((x,i)=>x-c[i]),v))-Math.atan2(dot(xyz(b).map((x,i)=>x-c[i]),axis),dot(xyz(b).map((x,i)=>x-c[i]),v)));
      result.push(cut);
    }
    return result;
  }
  function tally(party, active) {
    return ballots.map(group=>{
      const continuing=group.filter(b=>b.order.some(i=>active.includes(i)));
      const weight=continuing.reduce((sum,b)=>sum+b.weight,0);
      const assigned=continuing.reduce((sum,b)=>sum+(b.order.find(i=>active.includes(i))===party?b.weight:0),0);
      return normaliseExhaustion && weight>0 ? assigned/weight : assigned;
    });
  }
  const unit=parties.map((_,i)=>parties.map((_,j)=>+(i===j)));
  const initialFaces=[[unit[0],unit[1],unit[2]],[unit[0],unit[1],unit[3]],[unit[0],unit[2],unit[3]],[unit[1],unit[2],unit[3]]];
  const triangles=[], regions=[];
  let bounds=parties.map(()=>({min:0,max:1}));
  const point3=p=>[0,1,2].map(k=>p.reduce((sum,v,i)=>sum+v*vertices[i][k],0));
  function addRegion(order) {
    let faces=initialFaces.map(face=>face.slice()), active=[0,1,2,3];
    for(let round=0;round<3 && faces.length;round++) {
      const eliminated=order[round], eliminatedTally=tally(eliminated,active);
      for(const other of active) if(other!==eliminated) {
        const otherTally=tally(other,active);
        faces=clip(faces,otherTally.map((v,i)=>v-eliminatedTally[i]));
      }
      active=active.filter(p=>p!==eliminated);
    }
    for(let i=0;i<4 && faces.length;i++) {
      if(bounds[i].min>0) faces=clip(faces,unit[i].map(v=>v-bounds[i].min));
      if(bounds[i].max<1) faces=clip(faces,unit[i].map(v=>bounds[i].max-v));
    }
    if(!faces.length) return;
    const interior=centre(faces.flat()), w=order[3];
    regions.push({faces,w});
    for(const face of faces) {
      const mid=centre(face), outward=mid.map((v,i)=>v+(v-interior[i])*1e-5);
      // Omit boundaries between two regions won by the same party.
      if(outward.every((v,i)=>v>=bounds[i].min-epsilon && v<=bounds[i].max+epsilon) && winner(outward)===w) continue;
      const xyz=face.map(point3);
      for(let i=1;i<xyz.length-1;i++) {
        const points=[xyz[0],xyz[i],xyz[i+1]];
        triangles.push({points,shares:[face[0],face[i],face[i+1]],xyz:centre(points),w});
      }
    }
  }
  function permutations(prefix, remaining) {
    if(!remaining.length) return addRegion(prefix);
    remaining.forEach(p=>permutations([...prefix,p],remaining.filter(q=>q!==p)));
  }
  function rebuildRegions() {
    triangles.length=0; regions.length=0;
    permutations([], [0,1,2,3]);
  }
  rebuildRegions();
  const enabled=[true,true,true,true];
  const boundsBox=document.querySelector('#bounds');
  boundsBox.innerHTML='<div class="bounds-row bounds-head"><span>Party</span><span>Min %</span><span>Max %</span></div>';
  names.forEach((name,i)=>{
    const row=document.createElement('div'); row.className='bounds-row';
    const title=document.createElement('label'); title.className='party-control';
    const check=document.createElement('input'); check.type='checkbox'; check.checked=true;
    check.setAttribute('aria-label',`Show ${name} winner region`);
    check.addEventListener('change',e=>{enabled[i]=e.target.checked;draw();});
    const swatch=document.createElement('span');swatch.className='swatch';
    swatch.style.background=`rgb(${colours[i].map(x=>Math.round(x*255)).join(',')})`;
    const text=document.createElement('span'); text.textContent=name;
    title.append(check,swatch,text);
    const min=document.createElement('input'), max=document.createElement('input');
    for(const [input,kind,value] of [[min,'minimum',0],[max,'maximum',100]]) {
      input.type='number'; input.min=0; input.max=100; input.step=1; input.value=value;
      input.setAttribute('aria-label',`${name} ${kind} percentage`); input.dataset.party=i; input.dataset.kind=kind;
    }
    row.append(title,min,max);boundsBox.append(row);
  });
  function applyBounds() {
    const inputs=[...boundsBox.querySelectorAll('input[type=number]')], proposed=parties.map(()=>({min:0,max:1}));
    let message='';
    for(const input of inputs) {
      if(input.value==='' || !input.validity.valid) {message='Enter percentages between 0 and 100.';break;}
      proposed[+input.dataset.party][input.dataset.kind==='minimum'?'min':'max']=+input.value/100;
    }
    if(!message && proposed.some(b=>b.min>b.max)) message='Each minimum must be no greater than its maximum.';
    if(!message && (proposed.reduce((s,b)=>s+b.min,0)>=1 || proposed.reduce((s,b)=>s+b.max,0)<=1 || proposed.some(b=>b.min===b.max))) message='These bounds must leave a volume: minimums must total less than 100% and maximums more than 100%.';
    document.querySelector('#bounds-error').textContent=message;
    if(message) return;
    bounds=proposed; rebuildRegions();draw();
  }
  boundsBox.addEventListener('input',e=>{if(e.target.type==='number') applyBounds();});
  document.querySelector('#bounds-reset').addEventListener('click',()=>{
    boundsBox.querySelectorAll('input[type=number]').forEach(input=>input.value=input.dataset.kind==='minimum'?0:100);
    applyBounds();
  });
  const labels=document.querySelector('#labels'); names.forEach(name=>{const el=document.createElement('span');el.className='label';el.textContent=name;labels.append(el)});
  // Keep the portion of each region surface on the selected party's side
  // of the cutting plane. Shares are barycentric, so edge intersections are linear.
  function cutawaySurfaces(party, share) {
    const result=[];
    for (const triangle of triangles) {
      if (!enabled[triangle.w]) continue;
      const face=triangle.shares, polygon=[];
      if (face.every(p=>Math.abs(p[party]-share)<epsilon)) continue;
      for (let i=0;i<face.length;i++) {
        const a=face[i], b=face[(i+1)%face.length];
        const da=a[party]-share, db=b[party]-share;
        if (da>=-epsilon) polygon.push(a);
        if ((da>epsilon && db< -epsilon)||(da< -epsilon && db>epsilon)) {
          polygon.push(interpolate(a,b,da/(da-db)));
        }
      }
      if (polygon.length<3) continue;
      const xyz=polygon.map(point3);
      for (let i=1;i<xyz.length-1;i++) {
        const points=[xyz[0],xyz[i],xyz[i+1]];
        result.push({points,xyz:centre(points),w:triangle.w});
      }
    }
    return result;
  }
  // Intersect the closed convex regions with a constant-party-share plane.
  function sliceRegions(party, share) {
    const result=[];
    for (const region of regions) {
      if (!enabled[region.w]) continue;
      const points=[];
      function add(p) { if (!points.some(q=>same(p,q))) points.push(p); }
      for (const face of region.faces) for (let i=0;i<face.length;i++) {
        const a=face[i], b=face[(i+1)%face.length];
        const da=a[party]-share, db=b[party]-share;
        if (Math.abs(da)<epsilon) add(a);
        if ((da>epsilon && db< -epsilon)||(da< -epsilon && db>epsilon)) add(interpolate(a,b,da/(da-db)));
      }
      if (points.length<3) continue;
      // The remaining three vote shares provide coordinates on the slice plane.
      const axes=[0,1,2,3].filter(i=>i!==party), c=centre(points);
      points.sort((a,b)=>Math.atan2(a[axes[1]]-c[axes[1]],a[axes[0]]-c[axes[0]])-Math.atan2(b[axes[1]]-c[axes[1]],b[axes[0]]-c[axes[0]]));
      const xyz=points.map(point3);
      for(let i=1;i<xyz.length-1;i++) {
        const triangle=[xyz[0],xyz[i],xyz[i+1]];
        result.push({points:triangle,xyz:centre(triangle),w:region.w,slice:true});
      }
    }
    return result;
  }
  let yaw=2.3654,pitch=2.8731,roll=Math.PI,zoom=0.72,ox=0,oy=0;
  let previousView=null;
  function alignSlice() {
    const [x,y,z]=vertices[+document.querySelector('#slice-party').value];
    const horizontal=Math.hypot(x,z);
    yaw=Math.atan2(x,-z);
    pitch=Math.atan2(-y,horizontal);
    roll=0;
    const party=+document.querySelector('#slice-party').value;
    const remaining=[0,1,2,3].filter(i=>i!==party);
    const apex=remaining.includes(1)?1:3;
    const base=remaining.filter(i=>i!==apex);
    const a=project(vertices[base[0]]), b=project(vertices[base[1]]);
    roll=-Math.atan2(b[1]-a[1],b[0]-a[0]);
    if(project(vertices[apex])[1]<project(vertices[base[0]])[1]) roll+=Math.PI;
  }
  function project(p){const cy=Math.cos(yaw),sy=Math.sin(yaw),cx=Math.cos(pitch),sx=Math.sin(pitch),x=cy*p[0]+sy*p[2],z=-sy*p[0]+cy*p[2];const y=cx*p[1]-sx*z;return [Math.cos(roll)*x-Math.sin(roll)*y,Math.sin(roll)*x+Math.cos(roll)*y,sx*p[1]+cx*z];}
  function draw(){
    const rect=canvas.getBoundingClientRect(),ratio=Math.min(devicePixelRatio||1,2);canvas.width=rect.width*ratio;canvas.height=rect.height*ratio;gl.viewport(0,0,canvas.width,canvas.height);gl.clearColor(1,1,1,1);gl.clear(gl.COLOR_BUFFER_BIT);gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
    const aspect=rect.width/rect.height;gl.uniform2f(gl.getUniformLocation(program,'rotation'),yaw,pitch);gl.uniform1f(gl.getUniformLocation(program,'roll'),roll);gl.uniform2f(gl.getUniformLocation(program,'offset'),ox,oy);gl.uniform1f(gl.getUniformLocation(program,'zoom'),zoom);gl.uniform1f(gl.getUniformLocation(program,'aspect'),aspect);
    const opacity=+document.querySelector('#opacity').value/100;document.querySelector('#opacity-value').value=Math.round(opacity*100)+'%';
    const slicing=document.querySelector('#slice-enabled').checked;
    const share=+document.querySelector('#slice-share').value/100;
    document.querySelector('#slice-value').value=Math.round(share*100)+'%';
    const party=+document.querySelector('#slice-party').value;
    const others=bounds.filter((_,i)=>i!==party);
    const sliceMin=Math.max(bounds[party].min,1-others.reduce((sum,b)=>sum+b.max,0));
    const sliceMax=Math.min(bounds[party].max,1-others.reduce((sum,b)=>sum+b.min,0));
    const sliceOutside=slicing && (share<sliceMin-epsilon || share>sliceMax+epsilon);
    document.querySelector('#slice-status').textContent=sliceOutside?'The slice is outside the allowed vote-share bounds.':'';
    const selected=slicing?cutawaySurfaces(party,share):triangles.filter(p=>enabled[p.w]);
    if (slicing) selected.push(...sliceRegions(party,share));
    selected.sort((a,b)=>project(a.xyz)[2]-project(b.xyz)[2]);
    gl.bindBuffer(gl.ARRAY_BUFFER,pos);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(selected.flatMap(p=>p.points.flat())),gl.DYNAMIC_DRAW);attribute(pos,'position',3);
    gl.bindBuffer(gl.ARRAY_BUFFER,col);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(selected.flatMap(p=>Array(3).fill([...colours[p.w],p.slice?1:opacity]).flat())),gl.DYNAMIC_DRAW);attribute(col,'colour',4);gl.drawArrays(gl.TRIANGLES,0,selected.length*3);
    const edges=[];for(let i=0;i<4;i++)for(let j=i+1;j<4;j++)edges.push(...vertices[i],...vertices[j]);gl.bindBuffer(gl.ARRAY_BUFFER,pos);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(edges),gl.DYNAMIC_DRAW);attribute(pos,'position',3);gl.bindBuffer(gl.ARRAY_BUFFER,col);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(Array(12).fill([0.14,0.20,0.25,0.8]).flat()),gl.DYNAMIC_DRAW);attribute(col,'colour',4);gl.drawArrays(gl.LINES,0,12);
    vertices.forEach((v,i)=>{const p=project(v);labels.children[i].style.display=slicing && document.querySelector('#slice-face-on').checked && i===party?'none':'';labels.children[i].style.left=(50+50*(p[0]*zoom+ox)/aspect)+'%';labels.children[i].style.top=(50-50*(p[1]*zoom+oy))+'%';});
  }
  let drag=null;canvas.addEventListener('contextmenu',e=>e.preventDefault());canvas.addEventListener('pointerdown',e=>{drag={x:e.clientX,y:e.clientY,pan:e.shiftKey||e.button===2};canvas.setPointerCapture(e.pointerId)});canvas.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;if(drag.pan){ox+=2*dx/canvas.clientHeight;oy-=2*dy/canvas.clientHeight}else if(!document.querySelector('#slice-face-on').checked){yaw+=dx*0.01;pitch+=dy*0.01}draw()});canvas.addEventListener('pointerup',()=>drag=null);canvas.addEventListener('pointercancel',()=>drag=null);canvas.addEventListener('wheel',e=>{e.preventDefault();zoom=Math.max(.2,Math.min(2,zoom*Math.exp(-e.deltaY*.001)));draw()},{passive:false});document.querySelector('#preference-mode').addEventListener('change',e=>{normaliseExhaustion=e.target.value==='normalise';rebuildRegions();draw();});document.querySelector('#opacity').addEventListener('input',draw);['slice-enabled','slice-party','slice-share'].forEach(id=>document.querySelector('#'+id).addEventListener('input',()=>{if(id==='slice-enabled'&&!document.querySelector('#slice-enabled').checked){document.querySelector('#slice-face-on').checked=false;if(previousView){[yaw,pitch,roll]=previousView;previousView=null;}}if(id==='slice-party'&&document.querySelector('#slice-face-on').checked)alignSlice();draw();}));document.querySelector('#slice-face-on').addEventListener('change',e=>{if(e.target.checked){previousView=[yaw,pitch,roll];document.querySelector('#slice-enabled').checked=true;alignSlice();}else if(previousView){[yaw,pitch,roll]=previousView;previousView=null;}draw();});document.querySelector('#reset').addEventListener('click',()=>{yaw=2.3654;pitch=2.8731;roll=Math.PI;zoom=.72;ox=oy=0;previousView=null;document.querySelector('#slice-face-on').checked=false;draw()});new ResizeObserver(draw).observe(canvas);draw();
})();
