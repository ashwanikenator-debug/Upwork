import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import test from 'node:test'
import ts from 'typescript'
import { NextRequest, NextResponse } from 'next/server.js'

function compile(file: string) {
  return ts.transpileModule(readFileSync(new URL(file, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
}
const proxyCode = compile('../proxy.ts')
const authCode = compile('./auth.ts')

async function runProxy(path: string, signedIn: boolean, refreshed = false) {
  const exports: { proxy?: (request: NextRequest) => Promise<NextResponse> } = {}
  const request = new NextRequest(`https://portal.example${path}`)
  const mocks: Record<string, unknown> = {
    'next/server': { NextResponse },
    '@/lib/supabase/request': { dataServiceFetch: () => fetch },
    '@supabase/ssr': { createServerClient: (_url: string, _key: string, options: {
      cookies: { setAll: (cookies: { name: string; value: string; options: Record<string, unknown> }[]) => void }
    }) => ({ auth: { getUser: async () => {
      if (refreshed) {
        options.cookies.setAll([{ name: 'test-session.0', value: signedIn ? 'renewed' : '', options: { path: '/', httpOnly: true, secure: true, sameSite: 'lax', maxAge: signedIn ? 3600 : 0 } }])
        options.cookies.setAll([{ name: 'test-session.1', value: '', options: { path: '/', maxAge: 0 } }])
      }
      return { data: { user: signedIn ? { id: 'employee' } : null } }
    } } }) },
  }
  runInNewContext(proxyCode, { exports, require: (id: string) => mocks[id], process: { env: {} } })
  return { response: await exports.proxy!(request), request }
}

function authHarness(account: { id: string; is_active: boolean; role?:string } | null, options: { signedIn?: boolean; dbError?: boolean; throws?: boolean; permitted?: boolean; chatAccess?:boolean; chatError?:boolean } = {}) {
  const exports: { requireInboxUser?:()=>Promise<unknown>; requireUser?: () => Promise<unknown>; getCurrentUser?: () => Promise<unknown>; requireCapability?: (capability: string) => Promise<unknown> } = {}
  const mocks: Record<string, unknown> = {
    'server-only': {},
    'next/navigation': { redirect: (path: string) => { throw new Error(`redirect:${path}`) } },
    '@/lib/permissions': { can: () => options.permitted !== false },
    '@/lib/supabase/server': { createClient: async () => {
      if (options.throws) throw new Error('private provider detail')
      return {
        rpc:async()=>({data:options.chatAccess,error:options.chatError?{}:null}),
        auth: { getUser: async () => ({ data: { user: options.signedIn === false ? null : { id: 'employee' } } }) },
        from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: account, error: options.dbError ? { message: 'private query detail' } : null }) }) }) }),
      }
    } },
  }
  runInNewContext(authCode, { exports, require: (id: string) => mocks[id] })
  return exports
}

test('login remains reachable for valid Auth sessions, including error and next URLs', async () => {
  for (const path of ['/login', '/login?error=deactivated', '/login?error=account_missing', '/login?error=account_unavailable', '/login?next=%2Finbox']) {
    const { response } = await runProxy(path, true)
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('location'), null)
    assert.equal(response.headers.get('cache-control'), 'private, no-store')
  }
})

test('anonymous protected requests redirect once while login and public paths remain usable', async () => {
  const { response } = await runProxy('/inbox', false)
  assert.equal(response.status, 307)
  assert.equal(response.headers.get('location'), 'https://portal.example/login?next=%2Finbox')
  for (const path of ['/login', '/auth/signout', '/auth/callback', '/api/sync', '/robots.txt']) {
    assert.equal((await runProxy(path, false)).response.status, 200)
  }
  assert.equal((await runProxy('/inbox', true)).response.status, 200)
})

test('session refresh and expired chunk cookies survive redirects and normal responses', async () => {
  for (const signedIn of [false, true]) {
    const { response, request } = await runProxy('/inbox', signedIn, true)
    const cookie = response.cookies.get('test-session.0')!
    assert.equal(cookie.value, signedIn ? 'renewed' : '')
    assert.equal(cookie.httpOnly, true)
    assert.equal(cookie.secure, true)
    assert.equal(cookie.sameSite, 'lax')
    assert.equal(cookie.path, '/')
    assert.equal(cookie.maxAge, signedIn ? 3600 : 0)
    assert.equal(response.cookies.get('test-session.1')?.maxAge, 0)
    assert.equal(request.cookies.get('test-session.0')?.value, signedIn ? 'renewed' : '')
  }
})

test('inactive, missing and unreadable portal accounts terminate at login without granting access', async () => {
  const cases = [
    { account: { id: 'employee', is_active: false }, options: {}, error: 'deactivated' },
    { account: null, options: {}, error: 'account_missing' },
    { account: null, options: { dbError: true }, error: 'account_unavailable' },
    { account: null, options: { throws: true }, error: 'account_unavailable' },
  ]
  for (const c of cases) {
    const h = authHarness(c.account, c.options)
    await assert.rejects(h.requireUser!(), { message: `redirect:/login?error=${c.error}` })
    assert.equal((await runProxy(`/login?error=${c.error}`, true)).response.status, 200)
  }
})

test('active users retain access; signed-out users and forbidden capabilities remain blocked', async () => {
  const account = { id: 'employee', is_active: true }
  assert.equal(await authHarness(account).requireUser!(), account)
  await assert.rejects(authHarness(null, { signedIn: false }).requireUser!(), { message: 'redirect:/login' })
  await assert.rejects(authHarness(account, { permitted: false }).requireCapability!('team:manage'), { message: 'redirect:/?error=forbidden' })
  assert.equal(await authHarness(null, { throws: true }).getCurrentUser!(), null)
})


test('bidding inbox exception is server verified and never opens other routes',async()=>{
 const account={id:'manager',is_active:true,role:'bidding_only'}
 const allowed=authHarness(account,{chatAccess:true})
 assert.equal((await allowed.requireInboxUser!() as {biddingChatAccess:boolean}).biddingChatAccess,true)
 await assert.rejects(allowed.requireUser!(),{message:'redirect:/bidding'})
 for(const options of [{chatAccess:false},{chatAccess:true,chatError:true}]) {
   await assert.rejects(authHarness(account,options).requireInboxUser!(),{message:'redirect:/bidding'})
 }
})
