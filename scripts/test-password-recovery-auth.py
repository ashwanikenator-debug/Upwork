"""Isolated GoTrue recovery test. Never uses production users, SMTP or secrets."""
import base64, hashlib, hmac, json, secrets, subprocess, time, urllib.request, urllib.error

prefix='codex-recovery-test-'+secrets.token_hex(4)
network=prefix+'-net';db=prefix+'-db';auth=prefix+'-auth'
password=secrets.token_hex(24);jwt_secret=secrets.token_hex(32)
def run(*args,input=None):
    return subprocess.check_output(args,input=input,stderr=subprocess.DEVNULL).decode().strip()
def b64(value):return base64.urlsafe_b64encode(value).decode().rstrip('=')
head=b64(json.dumps({'alg':'HS256','typ':'JWT'}).encode())
body=b64(json.dumps({'role':'service_role','aud':'authenticated','exp':int(time.time())+3600}).encode())
admin=head+'.'+body+'.'+b64(hmac.new(jwt_secret.encode(),(head+'.'+body).encode(),hashlib.sha256).digest())
def call(path,data=None,token=admin,method='POST'):
    req=urllib.request.Request(base+path,data=json.dumps(data).encode() if data is not None else None,
        headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'},method=method)
    try:
        with urllib.request.urlopen(req,timeout=10) as response:return response.status,json.load(response) if response.status!=204 else {}
    except urllib.error.HTTPError as error:return error.code,{}
try:
    run('docker','network','create',network)
    run('docker','run','-d','--name',db,'--network',network,'-e','POSTGRES_PASSWORD='+password,'postgres:16-alpine')
    for _ in range(30):
        try:run('docker','exec',db,'pg_isready','-U','postgres');break
        except subprocess.CalledProcessError:time.sleep(1)
    run('docker','exec','-i',db,'psql','-U','postgres','-v','ON_ERROR_STOP=1',input=b'create schema auth;')
    env={'GOTRUE_API_HOST':'0.0.0.0','PORT':'9999','API_EXTERNAL_URL':'http://localhost','GOTRUE_SITE_URL':'http://localhost',
        'GOTRUE_DB_DRIVER':'postgres','GOTRUE_DB_DATABASE_URL':f'postgres://postgres:{password}@{db}:5432/postgres?search_path=auth&sslmode=disable',
        'GOTRUE_JWT_SECRET':jwt_secret,'GOTRUE_JWT_AUD':'authenticated','GOTRUE_JWT_DEFAULT_GROUP_NAME':'authenticated','GOTRUE_JWT_ADMIN_ROLES':'service_role',
        'GOTRUE_DISABLE_SIGNUP':'true','GOTRUE_MAILER_AUTOCONFIRM':'true','GOTRUE_EXTERNAL_EMAIL_ENABLED':'true','GOTRUE_LOG_LEVEL':'error'}
    args=['docker','run','-d','--name',auth,'--network',network,'-p','127.0.0.1::9999']
    for key,value in env.items():args+=['-e',key+'='+value]
    run(*args,'supabase/gotrue:v2.158.1')
    port=run('docker','port',auth,'9999/tcp').split(':')[-1];base='http://127.0.0.1:'+port
    for _ in range(30):
        try:
            with urllib.request.urlopen(base+'/health',timeout=2) as response:
                if response.status==200:break
        except Exception:time.sleep(1)
    address='recovery-test@example.com';old='Old-test-password-123';new='New-test-password-456'
    assert call('/admin/users',{'email':address,'password':old,'email_confirm':True})[0]==200,'create fixture'
    status,link=call('/admin/generate_link',{'type':'recovery','email':address});assert status==200,'generate link'
    status,session=call('/verify',{'type':'recovery','token_hash':link['hashed_token']});assert status==200,'verify recovery token'
    assert call('/user',{'password':new},session['access_token'],'PUT')[0]==200,'change password'
    assert call('/logout?scope=global',None,session['access_token'])[0] in (200,204),'revoke recovery session'
    assert call('/verify',{'type':'recovery','token_hash':link['hashed_token']})[0]>=400,'one-time token reuse rejected'
    assert call('/token?grant_type=password',{'email':address,'password':old})[0]>=400,'old password rejected'
    assert call('/token?grant_type=password',{'email':address,'password':new})[0]==200,'new password works'
    print('PASS real GoTrue: recovery token verified, password changed, token reuse rejected, old password rejected, new password accepted')
finally:
    for name in [auth,db]:
        subprocess.run(['docker','rm','-f',name],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    subprocess.run(['docker','network','rm',network],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
