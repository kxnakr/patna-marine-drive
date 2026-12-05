// Attach OSM node connectivity and layer tags to the baked real-world corridor.
// Usage: node tools/osm/topology.mjs tools/osm/cache
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const assets = fileURLToPath(new URL('../../assets/osm/', import.meta.url));
const cache = resolve(process.argv[2] || process.env.PATNA_OSM_CACHE || fileURLToPath(new URL('./cache/', import.meta.url)));
const raw = name => JSON.parse(readFileSync(resolve(cache,name+'.json'),'utf8')).elements;
const read = name => JSON.parse(readFileSync(resolve(assets,name+'.json'),'utf8'));
const write = (name,doc) => writeFileSync(resolve(assets,name+'.json'),JSON.stringify(doc)+'\n');
const road=read('road'), bridgeDoc=read('bridges');
const roads=raw('roads'), bridges=raw('bridges'), streets=raw('streets');
const ways=new Map([...streets,...bridges,...roads].filter(w=>w.type==='way'&&w.nodes?.length>1&&w.geometry?.length===w.nodes.length).map(w=>[w.id,w]));
const rad=Math.PI/180, projection=6371008.8*rad, lonScale=projection*Math.cos(road.meta.lat0*rad);
const round=v=>Math.round(v*10)/10;
const project=p=>[round((p.lat-road.meta.lat0)*projection),round((p.lon-road.meta.lon0)*lonScale)];
const points=w=>w.geometry.map(project);
const neighbors=new Map();
for(const w of ways.values()) for(const node of new Set(w.nodes)) {
  let list=neighbors.get(node);
  if(!list) neighbors.set(node,list=[]);
  list.push(w);
}
function dist(p,a,b) {
  const dx=b[0]-a[0], dz=b[1]-a[1], sq=dx*dx+dz*dz||1;
  const u=Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dz)/sq));
  return Math.hypot(p[0]-a[0]-u*dx,p[1]-a[1]-u*dz);
}
const cell=64,key=(x,z)=>Math.floor(x/cell)*100003+Math.floor(z/cell);
const mainGrid=new Map();
for(const c of [road.eb,road.wb]) for(let i=0;i+1<c.x.length;i++) {
  const k=key(c.x[i],c.z[i]);
  let list=mainGrid.get(k);
  if(!list) mainGrid.set(k,list=[]);
  list.push([[c.x[i],c.z[i]],[c.x[i+1],c.z[i+1]]]);
}
function fromMain(p,max=70){
  let closest=Infinity;
  const cells=Math.ceil(max/cell)+1, k=key(...p);
  for(let i=-cells;i<=cells;i++) for(let j=-cells;j<=cells;j++)
    for(const [a,b] of mainGrid.get(k+i*100003+j)||[]) closest=Math.min(closest,dist(p,a,b));
  return closest;
}
const main=new Set(), routeEdge=new Set(), length=p=>p.slice(1).reduce((n,q,i)=>n+Math.hypot(q[0]-p[i][0],q[1]-p[i][1]),0);
for(const w of roads) {
  if(!ways.has(w.id)||!['motorway','tertiary'].includes(w.tags.highway)||/AIIMS|Kacchi|Bidupur/i.test(w.tags.name||'')) continue;
  const p=points(w), d=p.map(q=>fromMain(q,8));
  let on=0;
  for(let i=0;i+1<p.length;i++){
    const a=p[i],b=p[i+1];
    if(d[i]<2.1&&d[i+1]<2.1&&fromMain([(a[0]+b[0])*.5,(a[1]+b[1])*.5],8)<2.1){
      main.add(w.nodes[i]);main.add(w.nodes[i+1]);on+=Math.hypot(b[0]-a[0],b[1]-a[1]);
    }
  }
  if(on>length(p)*.86) routeEdge.add(w.id);
}
const isBridge = w => w.tags.bridge && w.tags.bridge !== 'no';
const bridgeWays=new Map();
for(const rec of bridgeDoc.bridges.filter(d=>!d.added)){
  const a=rec.p.slice(0,2),b=rec.p.slice(-2);
  const source=ways.get(rec.id)||[...bridges,...roads].find(w=>{
    if(!ways.has(w.id))return false;
    const pa=project(w.geometry[0]),pb=project(w.geometry.at(-1));
    return Math.hypot(pa[0]-a[0],pa[1]-a[1])<1&&Math.hypot(pb[0]-b[0],pb[1]-b[1])<1;
  });
  if (source && isBridge(source)) bridgeWays.set(source.id,{...rec,id:source.id});
}

// Digha–Sonpur's two rails run over separate approach ways before reaching
// the long crossing. Keep the through alignment even where OSM has no bridge tag.
const jpRailWays = [
  [1459741921, 395991040, 395991042, 97952992, 966783397],
  [97953620, 1272616217, 1272616216, 1272616214, 1272616215],
];
const jpRail = jpRailWays.map(ids => ids.map((id, index) => {
  const way = ways.get(id);
  if (!way) return null;
  return { id, kind: index === 3 ? 'truss' : isBridge(way) ? 'viaduct' : 'ground',
    nodes: way.nodes, p: points(way).flat() };
})).filter(track => track.every(Boolean));

const linkIds=new Set([...road.links.map(l=>l.id),
  // Missing links between shared OSM nodes at JP Setu, Patli Path and Didarganj.
  1541265343,1222478356,1013473994,1290835644,1289812386,1298969092,
  863270511,863270512,863270513,1013473990,1013473993,1352814710,1537945137]);
for (const w of ways.values()) {
  if (w.tags.embankment === 'yes' && /Atal Path Flyover/i.test(w.tags.name || '') && !isBridge(w)) linkIds.add(w.id);
}
const linkCandidates=[...linkIds].map(id=>ways.get(id)).filter(Boolean);
const duplicates=new Map();
// The approaches also map individual lanes between the same pair of merge nodes.
const parallelCopies = new Set([1206596748, 1206596749, 1206596750, 1206596751]);
const links=[];
const sameGeometry=(a,b)=>a.every(p=>Math.min(...b.slice(1).map((v,i)=>dist(p,b[i],v)))<5);
for(const w of linkCandidates.sort((a,b)=>a.id-b.id)){
  if(bridgeWays.has(w.id)||parallelCopies.has(w.id))continue;
  const p=points(w);
  const group=[w.nodes[0],w.nodes.at(-1)].sort((a,b)=>a-b).join('/');
  const other=duplicates.get(group);
  if(other&&sameGeometry(p,other)&&sameGeometry(other,p))continue;
  duplicates.set(group,p);
  if(routeEdge.has(w.id)&&p.every(q=>fromMain(q,8)<2.1))continue;
  links.push(w);
}
const linkSet=new Set(links.map(w=>w.id));
const isStreet=w=>/^(trunk|primary|secondary|tertiary|unclassified|residential|service|living_street|pedestrian)(_link)?$/.test(w.tags.highway||'');
const endpointKey = (a, b) => [a.join(','), b.join(',')].sort().join('/');
const streetSources = new Map(), renderedBridges = new Set();
for (const [cls, bridge, flat] of read('streets').s) {
  let x = 0, z = 0;
  for (let i = 0; i < flat.length; i += 2) { x += flat[i]; z += flat[i + 1]; }
  const key = endpointKey(flat.slice(0, 2), [x, z]);
  if (bridge) renderedBridges.add(key);
  else streetSources.set(key, cls);
}
for(const w of streets) {
  if(!ways.has(w.id)||bridgeWays.has(w.id)||linkSet.has(w.id)||!isBridge(w)||!isStreet(w))continue;
  const p=points(w);
  const key = endpointKey(p[0].map(v => Math.round(v * 10)), p.at(-1).map(v => Math.round(v * 10)));
  if(!renderedBridges.has(key)&&!p.some(q=>fromMain(q,180)<180))continue;
  const lanes=+(w.tags.lanes||(/^(residential|service|unclassified)/.test(w.tags.highway)?1:2));
  bridgeWays.set(w.id,{id:w.id,n:w.tags.name||'',k:'road',lanes,oneway:+(w.tags.oneway==='yes'),p:p.flat(),added:true});
}
// The bridge query does not include the named Kacchi Dargah carriageways. Their ways
// and ramp junction nodes are in the motorway export.
for (const w of roads) {
  if (!ways.has(w.id) || bridgeWays.has(w.id) || !isBridge(w) || !/Kacchi Dargah/i.test(w.tags.name || '')) continue;
  bridgeWays.set(w.id, { id: w.id, n: w.tags.name, k: 'road', lanes: +(w.tags.lanes || 2),
    oneway: +(w.tags.oneway === 'yes'), p: points(w).flat(), added: true });
}
const ground=n=>(neighbors.get(n)||[]).some(w=>isStreet(w)&&!isBridge(w)&&!w.tags.tunnel&&!linkSet.has(w.id));
const bridgeNodes=new Set();
for(const [id,rec] of bridgeWays){
  const w=ways.get(id);
  if(/AIIMS/i.test(w.tags.name||''))rec.n='AIIMS–Digha Elevated Road';
  rec.layer=+(w.tags.layer||rec.layer||1);
  rec.ends=[w.nodes[0],w.nodes.at(-1)];
  rec.nodes=w.nodes;
  rec.atGrade=rec.ends.map(n=>main.has(n)?'main':ground(n)?'ground':null);
  if(rec.k==='road') for(const n of w.nodes) bridgeNodes.add(n);
}
road.links=links.map(w=>{
  const t=w.tags, p=points(w);
  const joins=w.nodes.flatMap((n,i)=>{
    const level=main.has(n)?'main':bridgeNodes.has(n)?'bridge':ground(n)?'ground':null;
    return level?[[i,level]]:[];
  });
  // Carry the mainline lane count through its short, untagged Didarganj approaches.
  const mainApproach = w.id === 1393755917 || w.id === 1393755918;
  const lanes = +(t.lanes || (mainApproach || t.oneway !== 'yes' ? 2 : 1));
  const embankment = t.embankment === 'yes';
  const key = endpointKey(p[0].map(v => Math.round(v * 10)), p.at(-1).map(v => Math.round(v * 10)));
  const streetClass = streetSources.get(key);
  return {id:w.id,n:t.name||'',br:+Boolean(isBridge(w)),layer:+(t.layer||0),ow:+(t.oneway==='yes'),lanes,
    p:p.flat(),nodes:w.nodes,joins,...(embankment ? { embankment } : {}),
    ...(mainApproach ? { marked: true } : {}), ...(streetClass === undefined ? {} : { streetKey: key, streetClass })};
});
// Reconnect the last resampled points to their exact mapped junctions, recovering
// the final fraction of the 4 m sampling interval.
for (const [c, end, node] of [[road.eb, 0, 9350332013], [road.eb, -1, 11817377894],
  [road.wb, 0, 11817371899], [road.wb, -1, 7003100644]]) {
  const way = neighbors.get(node)?.[0];
  if (!way) continue;
  const [x, z] = project(way.geometry[way.nodes.indexOf(node)]);
  const i = end === 0 ? 0 : c.x.length - 1;
  if (Math.hypot(c.x[i] - x, c.z[i] - z) > 4.1) continue;
  c.x[i] = x; c.z[i] = z;
}
road.topology=1;
bridgeDoc.bridges=[...bridgeWays.values()];
bridgeDoc.topology=1;
if (jpRail.length === jpRailWays.length) bridgeDoc.jpRail = jpRail;
write('road',road);
write('bridges',bridgeDoc);
console.log(road.links.length,'junction ways;',bridgeDoc.bridges.length,'bridge ways;',main.size,'mainline OSM nodes');
