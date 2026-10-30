import {test} from 'node:test'
import assert from 'node:assert/strict'
import {dataServiceFetch} from './request.ts'

test('private service routing preserves authorization, query and external URLs', async()=>{
  const previous={...process.env}
  process.env.NEXT_PUBLIC_SUPABASE_URL='https://crm.example'
  process.env.SUPABASE_INTERNAL_REST_URL='http://rest:3000'
  process.env.SUPABASE_INTERNAL_AUTH_URL='http://auth:9999'
  const seen:{url:string;init?:RequestInit}[]=[]
  const client=dataServiceFetch(async(input,init)=>{seen.push({url:String(input),init});return new Response('{}')})
  try {
    await client('https://crm.example/rest/v1/v_room_wait?room_id=eq.test',{headers:{Authorization:'Bearer test'}})
    await client('https://crm.example/auth/v1/user')
    await client('https://other.example/rest/v1/test')
    assert.equal(seen[0].url,'http://rest:3000/v_room_wait?room_id=eq.test')
    assert.equal(new Headers(seen[0].init?.headers).get('Authorization'),'Bearer test')
    assert.equal(seen[1].url,'http://auth:9999/user')
    assert.equal(seen[2].url,'https://other.example/rest/v1/test')
    assert.ok(seen.every(r=>r.init?.signal))
  } finally {
    for(const key of ['NEXT_PUBLIC_SUPABASE_URL','SUPABASE_INTERNAL_REST_URL','SUPABASE_INTERNAL_AUTH_URL']) {
      if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key]
    }
  }
})

test('caller cancellation propagates; no automatic retry of failed requests',async()=>{
  let calls=0
  const controller=new AbortController();controller.abort()
  const client=dataServiceFetch(async(_input,init)=>{calls++; assert.equal(init?.signal?.aborted,true); throw new Error('unavailable')})
  await assert.rejects(client('https://crm.example/rest/v1/test',{signal:controller.signal}))
  assert.equal(calls,1)
})

test('a stalled read is aborted at its deadline instead of leaving loading indefinitely',async()=>{
  let calls=0
  const client=dataServiceFetch(async(_input,init)=>{
    calls++
    return await new Promise<Response>((_resolve,reject)=>{
      const hold=setTimeout(()=>reject(new Error('deadline missing')),10000)
      init!.signal!.addEventListener('abort',()=>{
        clearTimeout(hold)
        reject(init!.signal!.reason)
      },{once:true})
    })
  })
  await assert.rejects(client('https://crm.example/rest/v1/up_rooms'),{name:'TimeoutError'})
  assert.equal(calls,1)
})
