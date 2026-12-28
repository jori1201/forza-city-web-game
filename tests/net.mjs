import { buildNetwork } from '../src/world/layout.js';
console.time('net'); const n = buildNetwork(); console.timeEnd('net');
const k = {}; n.nodes.forEach((x) => (k[x.kind] = (k[x.kind] || 0) + 1));
console.log(k, 'edges', n.edges.length, 'lanes', n.lanes.length, 'conns', n.nodes.reduce((a, b) => a + b.conns.length, 0), 'dead', n.lanes.filter((l) => l.dead).length, 'km', (n.edges.reduce((a, e) => a + e.s1 - e.s0, 0) / 1000).toFixed(1), 'minlen', Math.min(...n.lanes.map((l) => l.path.len)));
const noin = n.lanes.filter((l) => !n.nodes.some((x) => x.conns.some((c) => c.to === l))); console.log('unreachable', noin.length, noin.map((l) => [l.from.i, l.from.j, l.to.i, l.to.j, l.k].join()).join(' | '));
