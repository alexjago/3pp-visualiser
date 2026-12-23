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
  let preferenceSource=document.querySelector('#preference-source').value;
  if(preferenceSource==='victoria' && typeof fourpartyVictoriaTransfers==='undefined') {
    preferenceSource='senate'; document.querySelector('#preference-source').value='senate';
    document.querySelector('#preference-source option[value="victoria"]').disabled=true;
    error.textContent='Victorian transfer data could not be loaded; using Senate preferences.';
  }
  // Ties are shown as unresolved, rather than deciding them by party order.
  const dotTally=(a,b)=>a.reduce((sum,v,i)=>sum+v*b[i],0);
  function winner(shares) {
    const active = [true,true,true,true], eliminated=[];
    for (let round=0; round<3; round++) {
      const continuing=active.map((on,i)=>on?i:-1).filter(i=>i>=0);
      const counts=parties.map((_,i)=>dotTally(tally(i,continuing,eliminated),shares));
      const remaining=counts.map((v,i)=>({v,i})).filter(x=>active[x.i]).sort((a,b)=>a.v-b.v);
      if (Math.abs(remaining[0].v-remaining[1].v)<1e-10) return -1;
      active[remaining[0].i]=false; eliminated.push(remaining[0].i);
    }
    return active.indexOf(true);
  }
  const canvas=document.querySelector('#plot'), gl=canvas.getContext('webgl',{antialias:true});
  if(!gl){error.textContent='WebGL is unavailable in this browser.';return;}
  const shader=(type,source)=>{const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));return s;};
  const program=gl.createProgram();
  gl.attachShader(program,shader(gl.VERTEX_SHADER,'attribute vec3 position; attribute vec4 colour; uniform vec2 offset; uniform float zoom; uniform vec2 rotation; uniform float aspect; uniform float roll; uniform float pointSize; varying vec4 c; varying float depth; void main(){ float cy=cos(rotation.x),sy=sin(rotation.x),cx=cos(rotation.y),sx=sin(rotation.y); vec3 p=vec3(cy*position.x+sy*position.z,position.y,-sy*position.x+cy*position.z); p=vec3(p.x,cx*p.y-sx*p.z,sx*p.y+cx*p.z); p=vec3(cos(roll)*p.x-sin(roll)*p.y,sin(roll)*p.x+cos(roll)*p.y,p.z); gl_Position=vec4((p.x*zoom+offset.x)/aspect,p.y*zoom+offset.y,0.,1.); gl_PointSize=pointSize; depth=p.z; c=colour; }'));
  gl.attachShader(program,shader(gl.FRAGMENT_SHADER,'precision mediump float; varying vec4 c; varying float depth; uniform int mode; uniform float pointDepth; uniform vec2 pointCentre; uniform float pointRadius; void main(){ if(mode==1){float d=length(gl_PointCoord-vec2(0.5)); if(d>0.5) discard; gl_FragColor=d>0.36?vec4(1.0,1.0,1.0,c.a):c;}else{if(mode==2 && (depth<=pointDepth || distance(gl_FragCoord.xy,pointCentre)>pointRadius))discard; gl_FragColor=mode==2?vec4(c.rgb,c.a*0.35):c;} }'));
  gl.linkProgram(program); gl.useProgram(program);
  const pos=gl.createBuffer(), col=gl.createBuffer(), pointPos=gl.createBuffer(), pointCol=gl.createBuffer();
  const renderMode=gl.getUniformLocation(program,'mode');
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
  function victoriaTransfer(excluded,active) {
    return typeof fourpartyVictoriaTransfers==='undefined'?null:fourpartyVictoriaTransfers[excluded+':'+active.slice().sort().join('')];
  }
  function transferRates(excluded,active) {
    const observed=victoriaTransfer(excluded,active);
    if(observed && observed.pile>0)return observed.to.map(n=>n/observed.pile);
    // Pool Senate ballots currently held by the excluded party. The fallback
    // reflects the whole pile, which may contain earlier transfers.
    const rates=[0,0,0,0]; let pile=0;
    for(const group of ballots)for(const ballot of group) {
      if(ballot.order.find(i=>active.includes(i))!==excluded)continue;
      pile+=ballot.count;
      const next=ballot.order.find(i=>i!==excluded && active.includes(i));
      if(next!==undefined)rates[next]+=ballot.count;
    }
    const continuing=rates.reduce((a,b)=>a+b,0), denominator=normaliseExhaustion?continuing:pile;
    return rates.map(n=>denominator?n/denominator:0);
  }
  function tally(party, active, eliminated=[]) {
    if(preferenceSource==='victoria') {
      let continuing=[0,1,2,3];
      const allocation=parties.map((_,i)=>parties.map((_,j)=>+(i===j)));
      for(const excluded of eliminated) {
        const rates=transferRates(excluded,continuing), pile=allocation[excluded];
        for(const recipient of continuing)if(recipient!==excluded)
          allocation[recipient]=allocation[recipient].map((value,i)=>value+rates[recipient]*pile[i]);
        allocation[excluded]=[0,0,0,0];
        continuing=continuing.filter(i=>i!==excluded);
      }
      return allocation[party];
    }
    return ballots.map(group=>{
      const continuing=group.filter(b=>b.order.some(i=>active.includes(i)));
      const weight=continuing.reduce((sum,b)=>sum+b.weight,0);
      const assigned=continuing.reduce((sum,b)=>sum+(b.order.find(i=>active.includes(i))===party?b.weight:0),0);
      return normaliseExhaustion && weight>0 ? assigned/weight : assigned;
    });
  }
  const unit=parties.map((_,i)=>parties.map((_,j)=>+(i===j)));
  const initialFaces=[[unit[0],unit[1],unit[2]],[unit[0],unit[1],unit[3]],[unit[0],unit[2],unit[3]],[unit[1],unit[2],unit[3]]];
  const triangles=[], regions=[], fullRegions=[];
  let bounds=parties.map(()=>({min:0,max:1}));
  const point3=p=>[0,1,2].map(k=>p.reduce((sum,v,i)=>sum+v*vertices[i][k],0));
  function addRegion(order) {
    let faces=initialFaces.map(face=>face.slice()), active=[0,1,2,3];
    for(let round=0;round<3 && faces.length;round++) {
      const eliminated=order[round], eliminatedTally=tally(eliminated,active,order.slice(0,round));
      for(const other of active) if(other!==eliminated) {
        const otherTally=tally(other,active,order.slice(0,round));
        faces=clip(faces,otherTally.map((v,i)=>v-eliminatedTally[i]));
      }
      active=active.filter(p=>p!==eliminated);
    }
    if(faces.length) fullRegions.push({faces:faces.map(face=>face.slice()),w:order[3],order:order.slice()});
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
    triangles.length=0; regions.length=0; fullRegions.length=0;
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
    if(!message && proposed.some(b=>b.min>b.max)) message='Each minimum must be less than or equal to its maximum.';
    if(!message && (proposed.reduce((s,b)=>s+b.min,0)>=1 || proposed.reduce((s,b)=>s+b.max,0)<=1 || proposed.some(b=>b.min===b.max))) message='The limits must leave room for a volume: minimums must add to less than 100%, and maximums to more than 100%.';
    document.querySelector('#bounds-error').textContent=message;
    if(message) return;
    bounds=proposed; rebuildRegions();draw();
  }
  boundsBox.addEventListener('input',e=>{if(e.target.type==='number') applyBounds();});
  document.querySelector('#bounds-reset').addEventListener('click',()=>{
    boundsBox.querySelectorAll('input[type=number]').forEach(input=>input.value=input.dataset.kind==='minimum'?0:100);
    applyBounds();
  });
  const poiSelection=new Set();
  const poiLayer=document.querySelector('#poi-layer');
  const poiStatus=document.querySelector('#poi-status');
  const poiDetail=document.querySelector('#poi-detail');
  const poiSource=document.querySelector('#poi-source');
  const poiMode=document.querySelector('#poi-mode');
  const outcomeCodes=['ALP','GRN','LNP','ON'];
  const senatePoints=Object.entries(district_prefs.data).map(([name,row])=>{
    const values=parties.map(p=>district_prefs.field_names.reduce((sum,field,i)=>sum+(field.startsWith(p)?row[i]:0),0));
    const total=values.reduce((a,b)=>a+b,0);
    return {name,shares:values.map(v=>v/total),actual:null};
  }).filter(p=>p.shares.every(Number.isFinite));
  const victoriaPoints=(typeof fourpartyVictoria2026==='undefined'?[]:fourpartyVictoria2026).map(p=>{
    const total=p.values.reduce((a,b)=>a+b,0);
    return {name:p.name,shares:p.values.map(v=>v/total),actual:outcomeCodes.indexOf(p.actual)};
  });
  let poiVisible=[], selectedPoint=null;
  let poiDistances=new Map();
  function dataset() {return poiSource.value==='victoria'?victoriaPoints:senatePoints;}
  // A region is convex. Within each of the 16 sign orthants around the
  // observation, total vote moved is linear; its minimum is at a vertex.
  function nearestRegion(shares,targets) {
    let best=Infinity, nearest=null;
    for(const region of fullRegions) {
      if(!targets.includes(region.w)) continue;
      for(let mask=0;mask<16;mask++) {
        let faces=region.faces;
        for(let i=0;i<4 && faces.length;i++) {
          const sign=(mask & (1<<i))?1:-1;
          const plane=unit[i].map(v=>sign*(v-shares[i]));
          faces=clip(faces,plane);
        }
        for(const face of faces) for(const point of face) {
          const d=point.reduce((sum,x,i)=>sum+Math.abs(x-shares[i]),0)/2;
          if(d<best-1e-10){best=d;nearest={point,region};}
        }
      }
    }
    return nearest ? {distance:best,...nearest} : null;
  }
  function distanceToRegions(shares,targets) {
    return nearestRegion(shares,targets)?.distance ?? Infinity;
  }
  function distances(point) {
    if(poiDistances.has(point)) return poiDistances.get(point);
    let w=winner(point.shares);
    const toParty={};
    if(w<0) {
      // An elimination tie is not necessarily a winner boundary.
      for(let i=0;i<4;i++)toParty[i]=distanceToRegions(point.shares,[i]);
      const possible=[0,1,2,3].filter(i=>toParty[i]<1e-8);
      if(possible.length===1)w=possible[0];
    }
    const otherRegion=w<0?null:nearestRegion(point.shares,[0,1,2,3].filter(i=>i!==w));
    const result={winner:w,others:w<0?0:otherRegion?.distance ?? Infinity,otherRegion,toParty,prospects:{}};
    poiDistances.set(point,result); return result;
  }
  function toParty(point,party) {
    const d=distances(point);
    if(d.winner===party)return d.others;
    if(!(party in d.toParty))d.toParty[party]=distanceToRegions(point.shares,[party]);
    return -d.toParty[party];
  }
  // Check the two transfers needed to determine a winner on each path.
  function pathUsesSenateFallback(order) {
    if(preferenceSource!=='victoria')return false;
    let active=[0,1,2,3];
    for(const excluded of order.slice(0,2)) {
      const observed=victoriaTransfer(excluded,active);
      if(!observed || !observed.pile)return true;
      active=active.filter(i=>i!==excluded);
    }
    return false;
  }
  function startingCountUsesSenateFallback(shares,active=[0,1,2,3],eliminated=[]) {
    if(preferenceSource!=='victoria' || active.length<=2)return false;
    const counts=active.map(i=>({i,value:dotTally(tally(i,active,eliminated),shares)}));
    const lowest=Math.min(...counts.map(c=>c.value));
    return counts.filter(c=>Math.abs(c.value-lowest)<1e-10).some(({i})=>{
      const observed=victoriaTransfer(i,active);
      return !observed || !observed.pile || startingCountUsesSenateFallback(shares,active.filter(p=>p!==i),[...eliminated,i]);
    });
  }
  // Identify the count where crossing the nearest winning/losing region
  // changes the elimination order. The tally gap is distinct from the amount
  // of starting vote that must move to reach that boundary.
  function criticalContest(point,party) {
    const data=distances(point);
    if(party in data.prospects)return data.prospects[party];
    const wins=data.winner===party;
    const nearest=wins?data.otherRegion:nearestRegion(point.shares,[party]);
    if(!nearest || data.winner<0 || nearest.distance<1e-9)return data.prospects[party]=null;
    let active=[0,1,2,3], eliminated=[];
    for(let round=0;round<3;round++) {
      const totals=active.map(i=>({i,value:dotTally(tally(i,active,eliminated),point.shares)})).sort((a,b)=>a.value-b.value);
      const original=totals[0].i, alternative=nearest.region.order[round];
      if(original!==alternative) {
        // A closest region can meet the source at a higher-order intersection;
        // only name a contest if its two tallies really tie at the boundary.
        const a=tally(original,active,eliminated), b=tally(alternative,active,eliminated);
        const tied=dotTally(a,nearest.point);
        if(Math.abs(tied-dotTally(b,nearest.point))>1e-7 || active.some(i=>dotTally(tally(i,active,eliminated),nearest.point)<tied-1e-7))break;
        const gap=Math.abs(dotTally(a,point.shares)-dotTally(b,point.shares));
        return data.prospects[party]={margin:(wins?1:-1)*gap, contest:names[original]+' / '+names[alternative]+(round===0?' (fourth)':round===1?' (third)':' (final)'), senateFallback:startingCountUsesSenateFallback(point.shares)||pathUsesSenateFallback(nearest.region.order)};
      }
      active=active.filter(i=>i!==original); eliminated.push(original);
    }
    return data.prospects[party]=null;
  }
  function formatDistance(d) {return Number.isFinite(d)?(100*d).toFixed(2)+' percentage points':'unavailable';}
  function describePoint(point) {
    selectedPoint=point;
    const data=distances(point), heading=document.createElement('h3'), shares=document.createElement('dl');
    heading.textContent=point.name;shares.className='poi-detail-shares';
    point.shares.forEach((value,i)=>{
      const row=document.createElement('div'), party=document.createElement('dt'), share=document.createElement('dd'), swatch=document.createElement('span');
      row.className='poi-detail-share';swatch.className='swatch';swatch.setAttribute('aria-hidden','true');
      swatch.style.background=`rgb(${colours[i].map(x=>Math.round(x*255)).join(',')})`;
      party.append(swatch,document.createTextNode(names[i]));share.textContent=(100*value).toFixed(1)+'%';
      row.append(party,share);shares.append(row);
    });
    const summary=document.createElement('div'), results=document.createElement('div');
    summary.className='poi-detail-summary';results.className='poi-detail-results';summary.append(heading,shares);
    const addResult=(label,value)=>{
      const line=document.createElement('p'), title=document.createElement('strong');
      title.textContent=label+': ';line.append(title,document.createTextNode(value));results.append(line);
    };
    if(point.actual!==null)addResult('Actual winner',point.actual<0?'unknown':names[point.actual]);
    addResult('Modelled winner',data.winner<0?'unresolved tie':names[data.winner]);
    addResult('Smallest vote movement to a different winner',formatDistance(data.others));
    if(poiMode.value==='best') {
      const party=+document.querySelector('#poi-party').value,d=toParty(point,party);
      addResult(names[party]+(data.winner===party?' — smallest movement to lose':' — smallest movement to win'),formatDistance(Math.abs(d)));
      const critical=criticalContest(point,party);
      if(critical)addResult('Critical contest',critical.contest+(critical.senateFallback?' (uses Senate fallback)':'')+'; signed tally margin: '+(critical.margin>=0?'+':'−')+formatDistance(Math.abs(critical.margin)));
    }
    const context=document.createElement('p');context.className='poi-detail-context';
    context.textContent=poiSource.value==='senate'?'Shares are based on each Senate ballot’s first-listed party among these four. Ballots listing none of the four are excluded.':'The modelled winner uses the selected preference assumptions. In some districts, the actual final four included other candidates.';
    results.append(context);poiDetail.replaceChildren(summary,results);
  }
  function rebuildPoiList() {
    const list=document.querySelector('#poi-list'), query=document.querySelector('#poi-search').value.trim().toLocaleLowerCase();
    list.replaceChildren();
    for(const point of dataset().filter(p=>p.name.toLocaleLowerCase().includes(query)).sort((a,b)=>a.name.localeCompare(b.name))) {
      const label=document.createElement('label'), input=document.createElement('input');
      input.type='checkbox'; input.checked=poiSelection.has(point.name); input.addEventListener('change',()=>{if(input.checked)poiSelection.add(point.name);else poiSelection.delete(point.name);updatePois();});
      label.append(input,document.createTextNode(' '+point.name));list.append(label);
    }
  }
  let tableSort={key:null,direction:1};
  function exclusions(shares) {
    let active=[0,1,2,3]; const eliminated=[], order=[];
    for(let round=0;round<2;round++) {
      const totals=active.map(i=>({i,value:dotTally(tally(i,active,order),shares)})).sort((a,b)=>a.value-b.value);
      if(Math.abs(totals[0].value-totals[1].value)<1e-10)break;
      eliminated.push(names[totals[0].i]);order.push(totals[0].i);active=active.filter(i=>i!==totals[0].i);
    }
    return [eliminated[0]||'Unresolved tie',eliminated[1]||'Unresolved tie'];
  }
  function renderPoiTable() {
    const body=document.querySelector('#poi-results-body');body.replaceChildren();
    const best=poiMode.value==='best', party=+document.querySelector('#poi-party').value;
    const senate=poiSource.value==='senate';
    const sourceNote=document.querySelector('#poi-table-source');
    if(senate) sourceNote.textContent='Senate figures derived by Alex Jago from AEC published results. The plot and table use Senate preferences. Shares use each ballot’s first-listed party among these four; ballots listing none are excluded.';
    else {
      const credit=document.createElement('a');credit.href='https://tallyroom.com.au/';credit.textContent='Ben Raue, The Tally Room';
      sourceNote.replaceChildren(document.createTextNode('Victorian district figures supplied by '),credit,document.createTextNode(', derived from VEC published results. Figures are scaled to add to 100% across these four parties; in some districts, the actual final four included other candidates.'));
    }
    names.forEach((name,i)=>{document.querySelector(`[data-key=share${i}] button`).textContent=name+(senate?' share':' 4PP');});
    ['prospect','critical','contest'].forEach(key=>{document.querySelector(`[data-key="${key}"]`).hidden=!best;});
    const rows=poiVisible.map(point=>{
      const data=distances(point), excluded=exclusions(point.shares), critical=best?criticalContest(point,party):null;
      return {point, name:point.name, shares:point.shares, first:excluded[0],second:excluded[1],
        model:data.winner<0?'Unresolved tie':names[data.winner],
        actual:point.actual===null?'—':point.actual<0?'Unknown':names[point.actual],
        boundary:data.others,prospect:best?toParty(point,party):null,
        critical:critical?.margin,contest:critical?.contest,senateFallback:critical?.senateFallback};
    });
    if(tableSort.key) rows.sort((a,b)=>{
      const key=tableSort.key, x=key.startsWith('share')?a.shares[+key.slice(5)]:a[key],y=key.startsWith('share')?b.shares[+key.slice(5)]:b[key];
      return tableSort.direction*(typeof x==='number'?x-y:String(x).localeCompare(String(y)))||a.name.localeCompare(b.name);
    });
    for(const row of rows) {
      const tr=document.createElement('tr'),heading=document.createElement('th'),button=document.createElement('button');
      heading.scope='row';button.type='button';button.textContent=row.name;button.addEventListener('click',()=>{describePoint(row.point);poiDetail.focus();});heading.append(button);tr.append(heading);
      const values=[...row.shares.map(v=>(100*v).toFixed(1)+'%'),row.first,row.second,row.model,row.actual,Number.isFinite(row.boundary)?(100*row.boundary).toFixed(2):'—'];
      if(best)values.push(Number.isFinite(row.prospect)?(row.prospect>=0?'+':'−')+(100*Math.abs(row.prospect)).toFixed(2):'—',row.contest?row.contest+(row.senateFallback?' *':''):'—',Number.isFinite(row.critical)?(row.critical>=0?'+':'−')+(100*Math.abs(row.critical)).toFixed(2):'—');
      values.forEach((value,i)=>{const td=document.createElement('td');td.textContent=value;if(i<4||i===8||i===9||i===11)td.className='numeric';tr.append(td);});
      body.append(tr);
    }
    document.querySelectorAll('#poi-results-table thead th').forEach(th=>{
      th.removeAttribute('aria-sort');
      if(th.dataset.key===tableSort.key)th.setAttribute('aria-sort',tableSort.direction===1?'ascending':'descending');
    });
  }
  document.querySelectorAll('#poi-results-table thead th button').forEach(button=>button.addEventListener('click',()=>{
    const key=button.parentElement.dataset.key;
    tableSort.direction=tableSort.key===key?-tableSort.direction:1;tableSort.key=key;renderPoiTable();
  }));
  document.querySelector('#poi-table-search').addEventListener('input',updatePois);
  function updatePois() {
    const mode=poiMode.value, source=dataset();
    document.querySelector('#poi-selection').hidden=mode!=='selected';
    document.querySelector('#poi-near').hidden=mode!=='near';
    document.querySelector('#poi-best').hidden=mode!=='best';
    if(mode==='selected') {if(!document.querySelector('#poi-list').children.length)rebuildPoiList();poiVisible=source.filter(p=>poiSelection.has(p.name));}
    else if(mode==='all')poiVisible=source.slice();
    else if(mode==='near') {const threshold=Math.max(0,Number(document.querySelector('#poi-threshold').value)||0)/100;poiVisible=source.filter(p=>distances(p).others<=threshold+1e-9);}
    else if(mode==='best') {const party=+document.querySelector('#poi-party').value,n=Math.max(1,Math.min(200,Number(document.querySelector('#poi-count').value)||1));poiVisible=source.slice().sort((a,b)=>toParty(b,party)-toParty(a,party)||a.name.localeCompare(b.name)).slice(0,n);}
    else poiVisible=[];
    const query=document.querySelector('#poi-table-search').value.trim().toLocaleLowerCase();
    if(query)poiVisible=poiVisible.filter(p=>p.name.toLocaleLowerCase().includes(query));
    if(selectedPoint && !poiVisible.includes(selectedPoint)){selectedPoint=null;poiDetail.replaceChildren();}
    else if(selectedPoint)describePoint(selectedPoint);
    const results=document.querySelector('#poi-results');results.hidden=mode==='none';
    renderPoiTable();
    draw();
  }
  let victorianPreferenceSource=preferenceSource;
  function syncPreferenceSource() {
    const selector=document.querySelector('#preference-source');
    const victoriaOption=selector.querySelector('option[value="victoria"]');
    const previous=preferenceSource;
    if(poiSource.value==='senate') {
      if(!victoriaOption.disabled)victorianPreferenceSource=preferenceSource;
      victoriaOption.disabled=true;
      preferenceSource='senate';
    } else {
      victoriaOption.disabled=typeof fourpartyVictoriaTransfers==='undefined';
      preferenceSource=victoriaOption.disabled?'senate':victorianPreferenceSource;
    }
    selector.value=preferenceSource;
    if(preferenceSource!==previous){rebuildRegions();poiDistances.clear();}
  }
  poiMode.addEventListener('change',()=>{tableSort.key=null;updatePois();});
  poiSource.addEventListener('change',()=>{syncPreferenceSource();tableSort.key=null;poiSelection.clear();selectedPoint=null;poiDetail.replaceChildren();document.querySelector('#poi-list').replaceChildren();updatePois();});
  document.querySelector('#poi-search').addEventListener('input',rebuildPoiList);
  for(const id of ['poi-threshold','poi-party','poi-count']) document.querySelector('#'+id).addEventListener('change',updatePois);
  function drawPois(aspect) {
    poiLayer.replaceChildren();let shown=0;const markers=[];
    for(const point of poiVisible) {
      const p=project(point3(point.shares));const x=50+50*(p[0]*zoom+ox)/aspect,y=50-50*(p[1]*zoom+oy);
      if(x<0||x>100||y<0||y>100)continue;
      const button=document.createElement('button');button.type='button';button.className='poi-marker';button.style.left=x+'%';button.style.top=y+'%';button.setAttribute('aria-label',point.name+' district details');
      const tooltip=document.createElement('span');tooltip.className='poi-tooltip';tooltip.id='poi-tooltip-'+shown;tooltip.setAttribute('role','tooltip');
      const tooltipName=document.createElement('strong');tooltipName.textContent=point.name;
      tooltip.append(tooltipName,document.createTextNode('\n'+point.shares.map((v,i)=>names[i]+' '+(100*v).toFixed(1)+'%').join('\n')));
      if(x<15)tooltip.style.left='0';else if(x>85){tooltip.style.left='auto';tooltip.style.right='0';}
      if(y<25){tooltip.style.top='100%';tooltip.style.bottom='auto';}
      button.setAttribute('aria-describedby',tooltip.id);button.append(tooltip);button.addEventListener('click',()=>describePoint(point));poiLayer.append(button);markers.push({xyz:point3(point.shares),depth:p[2],x,y});shown++;
    }
    poiStatus.textContent=poiSource.value==='victoria' && !victoriaPoints.length?'Victoria dataset could not be loaded.':poiMode.value==='none'?'':`${shown} of ${poiVisible.length} points in view.`;
    return markers;
  }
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
    document.querySelector('#slice-status').textContent=sliceOutside?'The selected slice is outside the vote-share limits.':'';
    const selected=slicing?cutawaySurfaces(party,share):triangles.filter(p=>enabled[p.w]);
    if (slicing) selected.push(...sliceRegions(party,share));
    selected.sort((a,b)=>project(a.xyz)[2]-project(b.xyz)[2]);
    const markers=drawPois(aspect).sort((a,b)=>a.depth-b.depth);
    gl.uniform1f(gl.getUniformLocation(program,'pointSize'),16*ratio);
    gl.uniform1i(renderMode,0);
    gl.bindBuffer(gl.ARRAY_BUFFER,pos);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(selected.flatMap(p=>p.points.flat())),gl.DYNAMIC_DRAW);attribute(pos,'position',3);
    gl.bindBuffer(gl.ARRAY_BUFFER,col);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(selected.flatMap(p=>Array(3).fill([...colours[p.w],p.slice?1:opacity]).flat())),gl.DYNAMIC_DRAW);attribute(col,'colour',4);gl.drawArrays(gl.TRIANGLES,0,selected.length*3);
    gl.bindBuffer(gl.ARRAY_BUFFER,pointPos);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(markers.flatMap(p=>p.xyz)),gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER,pointCol);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(markers.flatMap(()=>[0.07,0.07,0.07,1])),gl.DYNAMIC_DRAW);
    // Repaint only the surface fragments in front of each marker. Scissoring
    // keeps the extra blending confined to the marker's circular footprint.
    // Foreground surfaces use reduced opacity here so points remain legible.
    markers.forEach((marker,i)=>{
      attribute(pointPos,'position',3);attribute(pointCol,'colour',4);gl.uniform1i(renderMode,1);gl.drawArrays(gl.POINTS,i,1);
      const x=marker.x*canvas.width/100, y=(100-marker.y)*canvas.height/100, radius=8*ratio;
      gl.enable(gl.SCISSOR_TEST);gl.scissor(Math.max(0,Math.floor(x-radius)),Math.max(0,Math.floor(y-radius)),Math.ceil(2*radius)+1,Math.ceil(2*radius)+1);
      gl.uniform1i(renderMode,2);gl.uniform1f(gl.getUniformLocation(program,'pointDepth'),marker.depth);
      gl.uniform2f(gl.getUniformLocation(program,'pointCentre'),x,y);gl.uniform1f(gl.getUniformLocation(program,'pointRadius'),radius);
      attribute(pos,'position',3);attribute(col,'colour',4);gl.drawArrays(gl.TRIANGLES,0,selected.length*3);gl.disable(gl.SCISSOR_TEST);
    });
    gl.uniform1i(renderMode,0);
    const edges=[];for(let i=0;i<4;i++)for(let j=i+1;j<4;j++)edges.push(...vertices[i],...vertices[j]);gl.bindBuffer(gl.ARRAY_BUFFER,pos);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(edges),gl.DYNAMIC_DRAW);attribute(pos,'position',3);gl.bindBuffer(gl.ARRAY_BUFFER,col);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(Array(12).fill([0.14,0.20,0.25,0.8]).flat()),gl.DYNAMIC_DRAW);attribute(col,'colour',4);gl.drawArrays(gl.LINES,0,12);
    vertices.forEach((v,i)=>{const p=project(v);labels.children[i].style.display=slicing && document.querySelector('#slice-face-on').checked && i===party?'none':'';labels.children[i].style.left=(50+50*(p[0]*zoom+ox)/aspect)+'%';labels.children[i].style.top=(50-50*(p[1]*zoom+oy))+'%';});
  }
  let drag=null;canvas.addEventListener('contextmenu',e=>e.preventDefault());canvas.addEventListener('pointerdown',e=>{drag={x:e.clientX,y:e.clientY,pan:e.shiftKey||e.button===2};canvas.setPointerCapture(e.pointerId)});canvas.addEventListener('pointermove',e=>{if(!drag)return;const dx=e.clientX-drag.x,dy=e.clientY-drag.y;drag.x=e.clientX;drag.y=e.clientY;if(drag.pan){ox+=2*dx/canvas.clientHeight;oy-=2*dy/canvas.clientHeight}else if(!document.querySelector('#slice-face-on').checked){yaw+=dx*0.01;pitch+=dy*0.01}draw()});canvas.addEventListener('pointerup',()=>drag=null);canvas.addEventListener('pointercancel',()=>drag=null);canvas.addEventListener('wheel',e=>{e.preventDefault();zoom=Math.max(.2,Math.min(2,zoom*Math.exp(-e.deltaY*.001)));draw()},{passive:false});document.querySelector('#preference-mode').addEventListener('change',e=>{normaliseExhaustion=e.target.value==='normalise';rebuildRegions();poiDistances.clear();updatePois();});document.querySelector('#preference-source').addEventListener('change',e=>{preferenceSource=poiSource.value==='senate'?'senate':e.target.value;e.target.value=preferenceSource;if(poiSource.value==='victoria')victorianPreferenceSource=preferenceSource;rebuildRegions();poiDistances.clear();updatePois();});document.querySelector('#opacity').addEventListener('input',draw);['slice-enabled','slice-party','slice-share'].forEach(id=>document.querySelector('#'+id).addEventListener('input',()=>{if(id==='slice-enabled'&&!document.querySelector('#slice-enabled').checked){document.querySelector('#slice-face-on').checked=false;if(previousView){[yaw,pitch,roll]=previousView;previousView=null;}}if(id==='slice-party'&&document.querySelector('#slice-face-on').checked)alignSlice();draw();}));document.querySelector('#slice-face-on').addEventListener('change',e=>{if(e.target.checked){previousView=[yaw,pitch,roll];document.querySelector('#slice-enabled').checked=true;alignSlice();}else if(previousView){[yaw,pitch,roll]=previousView;previousView=null;}draw();});document.querySelector('#reset').addEventListener('click',()=>{yaw=2.3654;pitch=2.8731;roll=Math.PI;zoom=.72;ox=oy=0;previousView=null;document.querySelector('#slice-face-on').checked=false;draw()});new ResizeObserver(draw).observe(canvas);syncPreferenceSource();updatePois();
})();
