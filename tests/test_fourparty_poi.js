'use strict';
// Exercise the production clipping and distance routines with simple regions
// whose vote-transfer distances can be calculated by hand.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('fourparty.js', 'utf8');
const geometry = source.slice(source.indexOf('  const epsilon ='), source.indexOf('  function tally('));
const distance = source.slice(source.indexOf('  function nearestRegion('), source.indexOf('  function distances('));
const test = `
const unit = Array.from({length:4}, (_,i)=>Array.from({length:4},(_,j)=>+(i===j)));
const tetra = [[unit[0],unit[1],unit[2]],[unit[0],unit[1],unit[3]],[unit[0],unit[2],unit[3]],[unit[1],unit[2],unit[3]]];
let fullRegions = [{w:1,faces:clip(tetra,[0,0,1,-1])}];
// Transfer 10 points from party 3 to party 2; neither is party 0.
assert.ok(Math.abs(distanceToRegions([.4,.2,.1,.3],[1])-.1)<1e-7);
assert.ok(distanceToRegions([.4,.2,.3,.1],[1])<1e-7);
// A 50% floor on party 1 requires 30 points transferred to it.
fullRegions = [{w:1,faces:clip(tetra,[-.5,.5,-.5,-.5])}];
assert.ok(Math.abs(distanceToRegions([.4,.2,.2,.2],[1])-.3)<1e-7);
assert.equal(distanceToRegions([.4,.2,.2,.2],[0]), Infinity);
`;
vm.runInNewContext(geometry + distance + test, {assert});
console.log('4PP point distance checks passed.');
const datasets = {};
vm.runInNewContext(fs.readFileSync('fourparty-victoria-2026.js', 'utf8'), datasets);
assert.equal(datasets.fourpartyVictoria2026.length, 88);
const dandenong = datasets.fourpartyVictoria2026.find(point => point.name === 'Dandenong');
assert.deepEqual(Array.from(dandenong.values), [15440, 7673, 11595, 7895]);
assert.equal(dandenong.actual, 'ALP');
assert.ok(datasets.fourpartyVictoria2026.every(point => point.values.every(value => value >= 0) && point.values.reduce((a, b) => a + b, 0) > 0));
console.log('4PP district data checks passed.');

// Exercise the actual preference model and the closest outcome-changing contest.
const prefix = source.slice(source.indexOf('  const parties ='), source.indexOf('  const canvas='))
  .replace("document.querySelector('#error')", '{}')
  .replace("document.querySelector('#preference-mode').value==='normalise'", 'true')
  .replace("document.querySelector('#preference-source').value", "'senate'");
const regions = source.slice(source.indexOf('  const epsilon ='), source.indexOf('  const enabled='));
const prospects = source.slice(source.indexOf('  function nearestRegion('), source.indexOf('  function formatDistance('));
const context = {assert};
vm.runInNewContext(fs.readFileSync('district_prefs_national_2025.js', 'utf8'), context);
vm.runInNewContext(`(function(){${prefix}${regions}let poiDistances=new Map();${prospects}
  const votes=[10343,8086,13620,15466], total=votes.reduce((a,b)=>a+b,0);
  const melton={shares:votes.map(v=>v/total)};
  assert.equal(distances(melton).winner,3);
  const on=criticalContest(melton,3);
  assert.equal(on.contest,'Liberal National / One Nation (third)');
  assert.equal(on.senateFallback,false);
  assert.ok(Math.abs(on.margin-0.035683487)<1e-7);
  assert.ok(Math.abs(toParty(melton,3)-0.0178417435)<1e-7);
  const lnp=criticalContest(melton,2);
  assert.ok(lnp && lnp.margin<0);
})()`, context);
console.log('4PP critical contest checks passed.');

vm.runInNewContext(fs.readFileSync('fourparty-victoria-transfers.js', 'utf8'), context);
vm.runInNewContext(`(function(){${prefix}${regions}let poiDistances=new Map();${prospects}
  preferenceSource='victoria'; rebuildRegions();
  const green=transferRates(1,[0,1,2,3]);
  assert.ok(Math.abs(green[0]-171806/238570)<1e-12);
  assert.ok(Math.abs(green[2]-46027/238570)<1e-12);
  assert.ok(Math.abs(green[3]-20727/238570)<1e-12);
  // LNP has no observed fourth-place exclusion; use Senate ballots.
  const fallback=transferRates(2,[0,1,2,3]);
  assert.ok(fallback[0]>0 && fallback[1]>0 && fallback[3]>0);
  assert.ok(Math.abs(fallback.reduce((a,b)=>a+b,0)-1)<1e-12);
  normaliseExhaustion=false;
  assert.ok(transferRates(2,[0,1,2,3]).reduce((a,b)=>a+b,0)<1);
  normaliseExhaustion=true;
  const values=[10343,8086,13620,15466], total=values.reduce((a,b)=>a+b,0);
  const melton={shares:values.map(v=>v/total)};
  assert.equal(winner(melton.shares),3);
  assert.deepEqual(Array.from(exclusionOrder(melton.shares)),[1,2]);
  const critical=criticalContest(melton,3);
  assert.ok(critical && critical.margin>0);
  assert.ok(critical.contest.includes('(third)'));
  // Every modelled point belongs to a matching region, including cases
  // with different first exclusions leading to the same final pair.
  for(let a=1;a<9;a++)for(let b=1;b<9-a;b++)for(let c=1;c<9-a-b;c++) {
    const shares=[a/10,b/10,c/10,(10-a-b-c)/10], w=winner(shares);
    if(w>=0) assert.ok(distanceToRegions(shares,[w])<1e-7);
  }
  function exclusionOrder(shares){let active=[0,1,2,3],order=[];for(let i=0;i<2;i++){const loser=active.map(p=>[p,dotTally(tally(p,active,order),shares)]).sort((a,b)=>a[1]-b[1])[0][0];order.push(loser);active=active.filter(p=>p!==loser);}return order;}
})()`, context);
console.log('Victorian transfer and Senate fallback checks passed.');

// Lara's closest Labor win switches the first exclusion from Greens to LNP.
vm.runInNewContext(fs.readFileSync('fourparty-victoria-2026.js', 'utf8'), context);
vm.runInNewContext(`(function(){${prefix}${regions}let poiDistances=new Map();${prospects}
  preferenceSource='victoria'; rebuildRegions();
  const raw=fourpartyVictoria2026.find(p=>p.name==='Lara');
  const total=raw.values.reduce((a,b)=>a+b,0), lara={shares:raw.values.map(x=>x/total)};
  assert.equal(winner(lara.shares),3);
  const contest=criticalContest(lara,0);
  assert.equal(contest.contest,'Greens / Liberal National (fourth)');
  assert.equal(contest.senateFallback,true);
  assert.equal(startingCountUsesSenateFallback(lara.shares),false);
  assert.equal(pathUsesSenateFallback([1,2,0,3]),false);
  assert.equal(pathUsesSenateFallback([2,1,3,0]),true);
  assert.ok(Math.abs(contest.margin+0.0343462247)<1e-8);
  const boundary=nearestRegion(lara.shares,[0]);
  assert.ok(Math.abs(boundary.distance-0.0171731123)<1e-8);
  const laborSide=interpolate(boundary.point,centre(boundary.region.faces.flat()),0.0001);
  const originalSide=interpolate(boundary.point,lara.shares,0.0001);
  assert.equal(winner(laborSide),0);
  assert.equal(winner(originalSide),3);
  assert.equal(fourpartyVictoriaTransfers['2:0123'],undefined);
  assert.equal(fourpartyVictoriaTransfers['1:013'],undefined);
  preferenceSource='senate';
  assert.equal(pathUsesSenateFallback([2,1,3,0]),false);
  assert.equal(startingCountUsesSenateFallback(lara.shares),false);
})()`,context);
console.log('Lara critical exclusion checks passed.');

// Switching datasets also switches the model, invalidates cached regions and
// restores the preference previously selected for Victorian districts.
const sync = source.slice(source.indexOf('  let victorianPreferenceSource='), source.indexOf("  poiMode.addEventListener('change'"));
vm.runInNewContext(`(function(){
  let preferenceSource='victoria', rebuilds=0, clears=0;
  const poiSource={value:'victoria'}, option={disabled:false};
  const selector={value:'victoria',querySelector:()=>option};
  const document={querySelector:()=>selector}, poiDistances={clear:()=>clears++};
  const rebuildRegions=()=>rebuilds++, fourpartyVictoriaTransfers={};
  ${sync}
  poiSource.value='senate'; syncPreferenceSource();
  assert.equal(preferenceSource,'senate'); assert.equal(selector.value,'senate');
  assert.equal(option.disabled,true); assert.equal(rebuilds,1); assert.equal(clears,1);
  poiSource.value='victoria'; syncPreferenceSource();
  assert.equal(preferenceSource,'victoria'); assert.equal(selector.value,'victoria');
  assert.equal(option.disabled,false); assert.equal(rebuilds,2); assert.equal(clears,2);
  preferenceSource='senate'; poiSource.value='senate'; syncPreferenceSource();
  poiSource.value='victoria'; syncPreferenceSource();
  assert.equal(preferenceSource,'senate'); assert.equal(rebuilds,2);
})()`, {assert});
console.log('Preference source switching checks passed.');
