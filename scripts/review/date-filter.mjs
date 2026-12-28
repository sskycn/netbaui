// Run with node --expose-gc. Use the same harness for each checkout.
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = resolve(process.argv[2] || '.');
const load = file => import(pathToFileURL(resolve(root,'src/data',file)));
const { localProcessor } = await load('local.js');
const { columnsFor, filterValue } = await load('query.js');
const filter = { type:'date' };
const run = localProcessor(columnsFor([{field:'day',filter}]));
const day = filterValue(filter,{min:'2024-03-01',max:'2024-08-31'});
const query = {filters:{day}};
const days = Array.from({length:336}, (_,i) =>
  '2024-'+String(1+Math.floor(i/28)).padStart(2,'0')+'-'+String(1+i%28).padStart(2,'0'));
const median = values => values.sort((a,b)=>a-b)[Math.floor(values.length/2)];
const results = [];
for (const size of [1000,10000,100000]) {
  const rows = Array.from({length:size},(_,i)=>({day:days[i%days.length]}));
  const matches = rows.filter(r=>r.day >= day.min && r.day <= day.max).length;
  const repeat = 200000/size;
  function batch() {
    for (let i=0;i<repeat;i++) if (run(rows,query).length !== matches) throw Error('Invalid date result');
  }
  for (let i=0;i<5;i++) batch();
  const ms = [], heap = [], retained = [];
  for (let i=0;i<21;i++) {
    const start = performance.now();
    batch();
    ms.push((performance.now()-start)/repeat);
  }
  // Heap deltas are samples, not exact allocation counts.
  for (let i=0;i<7;i++) {
    global.gc();
    const before = process.memoryUsage().heapUsed;
    run(rows,query);
    heap.push(process.memoryUsage().heapUsed-before);
    batch();
    global.gc();
    retained.push(process.memoryUsage().heapUsed-before);
  }
  results.push({size,matches,repeat,medianMs:median(ms),p95Ms:ms[19],heapBytes:median(heap),retainedBytes:median(retained)});
}
console.log(JSON.stringify(results,null,2));
