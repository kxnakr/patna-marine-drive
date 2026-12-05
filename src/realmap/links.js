// The same mapped link graph supplies the mesh, height queries and junction boundaries.
import * as THREE from 'three';
import { roadFrame, STREET_WIDTHS } from './network.js';

const blend=(a,b,t)=>a+(b-a)*t;
const pair=flat=>Array.from({length:flat.length/2},(_,i)=>[flat[i*2],flat[i*2+1]]);

export function decodeLinks(records, terrainAt, bridgeHeight, mainHeight) {
  const points=new Map();
  const get=(id,p)=> {
    if(!points.has(id)) points.set(id,{p,edges:[],fixed:null,rank:0});
    return points.get(id);
  };
  const links=records.map(r=>{
    const p=pair(r.p), s=[0];
    const nodes=p.map((point,i)=>get(r.nodes?.[i]??point.join(','),point));
    for(let i=1;i<p.length;i++){
      const d=Math.hypot(p[i][0]-p[i-1][0],p[i][1]-p[i-1][1]);
      s.push(s[i-1]+d);
      nodes[i-1].edges.push([nodes[i],d]); nodes[i].edges.push([nodes[i-1],d]);
    }
    const joins=r.joins||[];
    for(const [i,type] of joins){
      const n=nodes[i], [x,z]=p[i], rank=type==='main'?3:type==='bridge'?2:1;
      const y=type==='main'?mainHeight(x,z):type==='bridge'?bridgeHeight(x,z,r.nodes[i]):terrainAt(x,z);
      if(Number.isFinite(y)&&rank>n.rank) { n.fixed=y;n.rank=rank; }
    }
    const laneWidth = Math.max(1, r.lanes) * 1.75 + 0.75;
    const surfaceWidth = r.embankment ? 0 : (STREET_WIDTHS[r.streetClass] || 0) / 2;
    const hw = Math.max(laneWidth, surfaceWidth);
    return {...r,p,s,hw,nodes,nodeIds:r.nodes||[],junctionNodes:new Set(r.nodes),joins,mainConnection:joins.some(([,type])=>type==='main')};
  });

  // Fit heights across the whole connected network. A split in the OSM way never makes a
  // second ramp profile. Ground and bridge junctions only participate when the node is shared.
  for(const n of points.values()) if(n.fixed===null&&n.edges.length===1){
    const l=links.find(l=>l.nodes[0]===n||l.nodes.at(-1)===n);
    if(l) n.fixed=terrainAt(...n.p)+(l.br?Math.max(1,l.layer)*5:0);
  }
  const profile=new Map();
  for(const anchor of points.values()) if(anchor.fixed!==null){
    const seen=new Map([[anchor,0]]), queue=[anchor];
    while(queue.length){
      const q=queue.shift(), d=seen.get(q);
      if(q!==anchor&&q.fixed!==null) continue;
      for(const [n,step] of q.edges) if(d+step<(seen.get(n)??Infinity)){
        seen.set(n,d+step);queue.push(n);
      }
    }
    for(const [n,d] of seen) if(n.fixed===null){
      const w=1/Math.max(d,.1), acc=profile.get(n)||[0,0];
      acc[0]+=anchor.fixed*w;acc[1]+=w;profile.set(n,acc);
    }
  }
  for(const l of links){
    l.y=Float64Array.from(l.nodes,n=>n.fixed??(profile.has(n)?profile.get(n)[0]/profile.get(n)[1]:terrainAt(...n.p)));
    l.endConnected=[l.nodes[0],l.nodes.at(-1)].map((n,i)=>n.edges.length>1||l.joins.some(([j])=>j===(i?l.p.length-1:0)));
    delete l.nodes;
  }
  return links;
}

export class LinkIndex {
  constructor(links,cell=25) {
    this.cell=cell; this.map=new Map(); this.links=links;
    for(const l of links) for(let i=0;i+1<l.p.length;i++){
      const [ax,az]=l.p[i],[bx,bz]=l.p[i+1],pad=l.hw+16;
      const dx=bx-ax,dz=bz-az,L=Math.hypot(dx,dz);
      if(L<.05)continue;
      const seg={l,i,ax,az,dx,dz,L,inv:1/(L*L)};
      for(let gx=Math.floor((Math.min(ax,bx)-pad)/cell);gx<=Math.floor((Math.max(ax,bx)+pad)/cell);gx++)
        for(let gz=Math.floor((Math.min(az,bz)-pad)/cell);gz<=Math.floor((Math.max(az,bz)+pad)/cell);gz++){
          const key=gx*100003+gz;
          let list=this.map.get(key);
          if(!list)this.map.set(key,list=[]);
          list.push(seg);
        }
    }
  }
  candidates(x,z){return this.map.get(Math.floor(x/this.cell)*100003+Math.floor(z/this.cell));}
  sample(seg,x,z,out){
    const {l,i,ax,az,dx,dz,inv,L}=seg;
    const u=((x-ax)*dx+(z-az)*dz)*inv,t=Math.max(0,Math.min(1,u));
    const excess=(u-t)*L;
    if((i===0&&excess<-(l.endConnected?.[0]?1.6:.45))||
       (i===l.p.length-2&&excess>(l.endConnected?.[1]?1.6:.45)))return false;
    const px=ax+dx*t,pz=az+dz*t;
    out.l=l;out.i=i;out.t=t;out.px=px;out.pz=pz;out.d=Math.hypot(x-px,z-pz);
    out.y=blend(l.y[i],l.y[i+1],t);out.hw=l.hw;
    return true;
  }
  query(x,z,y,out={}) {
    const segs=this.candidates(x,z); if(!segs)return null;
    const t=this.temp||={};
    let best=Infinity;
    for(const seg of segs){
      if(!this.sample(seg,x,z,t)||t.d>t.hw+3)continue;
      const dy=y===undefined?0:Math.abs(t.y-y);
      if(dy>2.5)continue;
      // An overlapping ribbon on another level cannot win merely by being wider.
      const score=Math.max(0,t.d-t.hw)*5+dy*1.4+t.d/(t.hw||1)*.8;
      if(score<best){best=score;Object.assign(out,t);}
    }
    return best===Infinity?null:out;
  }
  levelAt(x,z,y,margin,skip,tolerance=.7,allow=()=>true){
    const segs=this.candidates(x,z); if(!segs)return false;
    const t=this.clearanceTemp||={};
    return segs.some(s=>s.l!==skip&&this.sample(s,x,z,t)&&t.d<t.hw+margin&&Math.abs(t.y-y)<tolerance&&allow(s.l));
  }
  intersects(x,z,r,bottom,top,skip){
    const segs=this.candidates(x,z); if(!segs)return false;
    const t=this.clearanceTemp||={};
    return segs.some(s=>s.l!==skip&&this.sample(s,x,z,t)&&t.d<t.hw+r&&bottom<t.y+4.6&&top>t.y-.28);
  }
}

// Sweep a ring's island from the mapped inner kerb. The terrain grid is lower
// here, so leaving the centre open exposes the embankment as a crater.
export function roundaboutIslands(links) {
  const islands = [];
  for (const link of links) {
    if (link.br || link.p.length < 6 || link.nodeIds[0] !== link.nodeIds.at(-1)) continue;
    const ring = link.p.slice(0, -1);
    const x = ring.reduce((sum, p) => sum + p[0], 0) / ring.length;
    const z = ring.reduce((sum, p) => sum + p[1], 0) / ring.length;
    const y = link.y.reduce((sum, h) => sum + h, 0) / link.y.length;
    if (link.y.some(h => Math.abs(y - h) > 0.45)) continue;
    const frames = roadFrame(link.p);
    const edge = ring.map(([px, pz], i) => {
      const [nx, nz] = frames[i];
      const side = Math.sign((x - px) * nx + (z - pz) * nz);
      return [px + nx * side * (link.hw - 0.18), pz + nz * side * (link.hw - 0.18)];
    });
    const radius = Math.min(...edge.map(([px, pz]) => Math.hypot(x - px, z - pz)));
    if (radius > 4) islands.push({ link, x, z, y, edge, radius });
  }
  return islands;
}

function buildIsland(island, tiles, groundAt) {
  const { x, z, edge, y } = island;
  const grass = new THREE.Color(0x8d915c), concrete = new THREE.Color(0xaba79b);
  const top = [x, y + 0.2, z];
  for (let i = 0; i < edge.length; i++) {
    const [ax, az] = edge[i], [bx, bz] = edge[(i + 1) % edge.length];
    const a = [ax, top[1], az], b = [bx, top[1], bz];
    tiles.get(x, z, 'median').quad(top, a, b, b, [0, 1, 0], null, grass);
    tiles.get(x, z, 'conc').quad(a, b, [bx, Math.min(y, groundAt(bx, bz)), bz],
      [ax, Math.min(y, groundAt(ax, az)), az], [ax + bx - 2 * x, 0, az + bz - 2 * z], null, concrete);
  }
}

function hull(points) {
  const turn = (a, b, c) => (b[0] - a[0]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[0] - a[0]);
  points.sort((a, b) => a[0] - b[0] || a[2] - b[2]);
  const half = (input) => {
    const result = [];
    for (const p of input) {
      while (result.length > 1 && turn(result.at(-2), result.at(-1), p) <= 0) result.pop();
      result.push(p);
    }
    result.pop();
    return result;
  };
  return half(points).concat(half(points.slice().reverse()));
}

export function buildLinks(links, tiles, terrainAt, network, islands) {
  const asphalt = new THREE.Color(0x5d5e61), wall = new THREE.Color(0xa9a59c), dark = new THREE.Color(0x85827c);
  const joins = new Map(), islandLinks = new Set(islands.map(island => island.link));
  for (const island of islands) buildIsland(island, tiles, terrainAt);
  for (const l of links) {
    const frames = roadFrame(l.p), hw = l.hw, last = l.p.length - 1;
    const p = (i, u, y) => [l.p[i][0] + frames[i][0] * u, y, l.p[i][1] + frames[i][1] * u];
    const asphaltHeight = 0.008 + (l.id % 139) * 0.00005;
    const marked = l.embankment || l.marked;
    const laneData = marked ? new THREE.Color(hw / 16, l.ow ? 0 : 1, l.lanes / 8) : asphalt;
    for (const i of [0, last]) {
      const id = l.nodeIds[i];
      if (id == null || !l.endConnected[Number(i === last)]) continue;
      if (!joins.has(id)) joins.set(id, []);
      const y = l.y[i] + 0.006;
      joins.get(id).push([p(i, -hw, y), p(i, hw, y)]);
    }
    const island = islandLinks.has(l) ? islands.find(candidate => candidate.link === l) : null;
    for (let i = 0; i < last; i++) {
      const j = i + 1, length = l.s[j] - l.s[i];
      if (length < 0.08) continue;
      const y0 = l.y[i] + asphaltHeight, y1 = l.y[j] + asphaltHeight;
      const [ax, az] = l.p[i], [bx, bz] = l.p[j], mx = (ax + bx) * 0.5, mz = (az + bz) * 0.5;
      const uv = marked ? [[-hw, l.s[i]], [hw, l.s[i]], [hw, l.s[j]], [-hw, l.s[j]]] : null;
      tiles.get(mx, mz, marked ? 'marked' : 'link').quad(p(i, -hw, y0), p(i, hw, y0), p(j, hw, y1), p(j, -hw, y1),
        [0, 1, 0], uv, laneData);
      const steps = Math.ceil(length / 4);
      for (let k = 0; k < steps; k++) {
        const f0 = k / steps, f1 = (k + 1) / steps, mid = (f0 + f1) * 0.5;
        const x = blend(ax, bx, mid), z = blend(az, bz, mid), y = blend(y0, y1, mid);
        const ga = terrainAt(blend(ax, bx, f0), blend(az, bz, f0));
        const gb = terrainAt(blend(ax, bx, f1), blend(az, bz, f1));
        if (Math.max(blend(y0, y1, f0) - ga, blend(y0, y1, f1) - gb) < 1) continue;
        const concrete = tiles.get(x, z, 'conc');
        const crossing = !network.check(x, z, hw, (ga + gb) * 0.5 + 0.1, y - 0.3, l);
        const deck = l.br || crossing;
        const at = (u, f, height) => [blend(ax + frames[i][0] * u, bx + frames[j][0] * u, f),
          height, blend(az + frames[i][1] * u, bz + frames[j][1] * u, f)];
        const h0 = blend(y0, y1, f0), h1 = blend(y0, y1, f1), s = l.s[i] + mid * length;
        const mouth = !l.embankment && ((l.endConnected[0] && s < 5) || (l.endConnected[1] && l.s[last] - s < 5));
        for (const side of [-1, 1]) {
          const edge = hw * side;
          const ex = blend(frames[i][0], frames[j][0], mid) * side;
          const ez = blend(frames[i][1], frames[j][1], mid) * side;
          if (island && (island.x - x) * ex + (island.z - z) * ez > 0) continue;
          const open = mouth || network.surfaceAt(x + ex * hw, z + ez * hw, y, l, 0.65);
          const top = open ? 0 : 0.86;
          if (!open) {
            concrete.quad(at(edge, f0, h0), at(edge, f1, h1), at(edge, f1, h1 + top),
              at(edge, f0, h0 + top), [-ex, 0, -ez], null, wall);
            concrete.quad(at(edge * 1.06, f0, h0 + top), at(edge * 1.06, f1, h1 + top),
              at(edge, f1, h1 + top), at(edge, f0, h0 + top), [0, 1, 0], null, wall);
          }
          concrete.quad(at(edge * 1.06, f0, h0 + top), at(edge * 1.06, f1, h1 + top),
            at(edge * 1.06, f1, deck ? h1 - 1.4 : gb - 0.3),
            at(edge * 1.06, f0, deck ? h0 - 1.4 : ga - 0.3), [ex, 0, ez], null, dark);
        }
        if (deck) concrete.quad(at(-hw * 1.06, f0, h0 - 1.4), at(hw * 1.06, f0, h0 - 1.4),
          at(hw * 1.06, f1, h1 - 1.4), at(-hw * 1.06, f1, h1 - 1.4), [0, -1, 0], null, dark);
      }
    }
    // Sample by distance, so spacing does not depend on how many nodes OSM has.
    if (l.br) for (let s = 14, k = 0; s < l.s[last] - 5; s += 24) {
      while (l.s[k + 1] < s) k++;
      const u = (s - l.s[k]) / (l.s[k + 1] - l.s[k]);
      const x = blend(l.p[k][0], l.p[k + 1][0], u), z = blend(l.p[k][1], l.p[k + 1][1], u);
      const base = terrainAt(x, z) - 0.35, top = blend(l.y[k], l.y[k + 1], u) - 1.4;
      if (top - base < 2 || !network.support(x, z, 0.99, base, top, l)) continue;
      const concrete = tiles.get(x, z, 'conc'), r = 0.67;
      for (const side of [-1, 1]) {
        concrete.quad([x + r * side, base, z - r], [x + r * side, base, z + r],
          [x + r * side, top, z + r], [x + r * side, top, z - r], [side, 0, 0], null, dark);
        concrete.quad([x - r, base, z + r * side], [x + r, base, z + r * side],
          [x + r, top, z + r * side], [x - r, top, z + r * side], [0, 0, side], null, dark);
      }
    }
  }
  // Fill the wedges between the cross-sections of ways ending on one OSM node.
  for (const sections of joins.values()) {
    if (sections.length < 2) continue;
    const ring = hull(sections.flat());
    if (ring.length < 3) continue;
    const [x, , z] = ring[0], road = tiles.get(x, z, 'link');
    for (let i = 1; i < ring.length - 1; i++) {
      road.quad(ring[0], ring[i], ring[i + 1], ring[i + 1], [0, 1, 0], null, asphalt);
    }
  }
}
