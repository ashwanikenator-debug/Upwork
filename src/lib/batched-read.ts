/** Bounded parallel reads; a failed batch never masquerades as a complete report. */
export async function readIdBatches<T>(ids:string[],read:(ids:string[])=>PromiseLike<{data:T[]|null;error:unknown}>){
 const unique=[...new Set(ids)],batches:string[][]=[]
 for(let i=0;i<unique.length;i+=40)batches.push(unique.slice(i,i+40))
 const results:{data:T[]|null;error:unknown}[]=[]
 let next=0
 await Promise.all(Array.from({length:Math.min(3,batches.length)},async()=>{
  while(next<batches.length){const index=next++;try{results[index]=await read(batches[index])}catch(error){results[index]={data:null,error}}}
 }))
 const failed=results.find(r=>r.error)
 return failed?{data:null,error:failed.error}:{data:results.flatMap(r=>r.data??[]),error:null}
}
