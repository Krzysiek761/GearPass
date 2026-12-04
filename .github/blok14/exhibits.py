from pathlib import Path
import base64, hashlib, io, json, os, re, subprocess, sys, time, urllib.request
from urllib.parse import urlparse
from PIL import Image, ImageGrab, ImageChops
from playwright.sync_api import sync_playwright

base='https://github.com/Krzysiek761/GearPass'; repo="Krzysiek761/GearPass"
vm='https://gearpass-projekt-sc.swedencentral.cloudapp.azure.com'
f1='https://gearpass-blok08-bcetfjepebbef8hq.swedencentral-01.azurewebsites.net'
old='f03991d061e6683d93c923f0268c98c94bb8239d'
label='Wersja demonstracyjna v1.0.0-LIVE-DEMO'
role=sys.argv[1]
def http(url):
    request=urllib.request.Request(url,headers={'Accept':'application/json','User-Agent':'GearPass-public-readiness-check'})
    with urllib.request.urlopen(request,timeout=12) as result:
        if result.status!=200: raise ValueError(f'{url} HTTP {result.status}')
        return json.load(result)
def github(path):
    return json.loads(subprocess.check_output(['gh','api','repos/'+repo+'/'+path]))
def proof(name,im,source):
    out=io.BytesIO(); im.convert('RGB').save(out,format='PNG',optimize=True); raw=out.getvalue()
    folder=Path("proof");folder.mkdir(exist_ok=True)
    (folder/(name+'.png')).write_bytes(raw)
    (folder/(name+'.url')).write_text(source)
    print("SAVED",name,len(raw),source,flush=True)
def codeview(p,sha,needle,name):
    src='https://raw.githubusercontent.com/'+repo+'/'+sha+'/frontend/src/App.tsx'
    data=urllib.request.urlopen(src,timeout=15).read().decode().splitlines()
    num=next(i for i,s in enumerate(data,1) if needle in s)
    address=base+'/blob/'+sha+'/frontend/src/App.tsx#L'+str(num)
    p.goto(address,wait_until='domcontentloaded',timeout=65000)
    p.wait_for_timeout(1750)
    cells=p.locator('[data-line-number="'+str(num)+'"],[id="L'+str(num)+'"],[id="LC'+str(num)+'"]')
    if cells.count() and cells.first.is_visible():
        n=cells.first;n.evaluate('e=>e.scrollIntoView({block:"center"})');p.wait_for_timeout(650)
        ys=n.bounding_box()
        pic=Image.open(io.BytesIO(p.screenshot(animations="disabled")))
        if ys:
            y=ys['y']; pic=pic.crop((max(0,int(ys['x']-115)),max(0,int(y-100)),pic.width,min(pic.height,int(y+135))))
        proof(name,pic,address)
    else:
        p.goto(src,wait_until='domcontentloaded')
        pre=p.locator('pre').first
        rect=pre.evaluate("""(e,n)=>{let text=e.firstChild;let ln=text.textContent.split('\\n');let lo=Math.max(0,n-5),hi=Math.min(ln.length,n+4);let off=ln.slice(0,lo).join('\\n').length+(lo>0?1:0);let r=document.createRange();r.setStart(text,off);r.setEnd(text,ln.slice(0,hi).join('\\n').length);let q=r.getBoundingClientRect();window.scrollBy(0,q.top-180);q=r.getBoundingClientRect();return [q.top,q.bottom];}""",num)
        p.wait_for_timeout(300)
        pic=Image.open(io.BytesIO(p.screenshot(animations="disabled")))
        proof(name,pic.crop((0,max(0,int(rect[0])-5),min(1060,pic.width),min(pic.height,int(rect[1])+7))),src+'#L'+str(num))
def screen(p,name,url):
    p.bring_to_front();p.wait_for_timeout(350)
    subprocess.run(['xdotool','key','ctrl+l'],check=True);p.wait_for_timeout(200)
    pic=ImageGrab.grab()
    # The focused Chromium address bar displays the complete verified HTTPS URL.
    proof(name,pic.crop((0,0,min(1280,pic.width),min(790,pic.height))),url)
    subprocess.run(['xdotool','key','Escape'],check=True)
def publicpage(p,url):
    r=p.goto(url,wait_until='domcontentloaded',timeout=65000);assert r.status==200
    assert urlparse(p.url).scheme=='https' and urlparse(p.url).netloc==urlparse(url).netloc
    p.locator('body').wait_for();p.wait_for_timeout(400)
def wait_for_deployment():
    end=time.time()+1380
    while time.time()<end:
        try:
            candidate=http(f1+'/api/health').get('commit','')
            if candidate!=old and re.fullmatch('[0-9a-f]{40}',candidate):
                runs=github('actions/workflows/ci.yml/runs?head_sha='+candidate+'&event=push&per_page=6')['workflow_runs']
                for run in runs:
                    if run['head_branch']!='main':continue
                    if run['conclusion']=='failure':raise RuntimeError('Main CI failure '+run['html_url'])
                    if run['conclusion']=='success':
                        j=github('actions/runs/'+str(run['id'])+'/jobs?per_page=100')['jobs']
                        deployed=next(x for x in j if x['conclusion']=='success' and 'Deploy web and API to Azure App Service' in x['name'])
                        return candidate,run,deployed
        except RuntimeError:raise
        except Exception as e: print('Waiting for main deployment:',str(e)[:200],flush=True)
        time.sleep(10)
    raise RuntimeError('Timed out waiting for a verified new main deployment')
with sync_playwright() as pw:
    if role=='current': sha,run,job=wait_for_deployment()
    browser=pw.chromium.launch(headless=False,args=['--window-size=1280,790','--window-position=0,0','--no-default-browser-check'],ignore_default_args=['--enable-automation'])
    ctx=browser.new_context(no_viewport=True,color_scheme='light')
    p=ctx.new_page()
    if role=='before':
        base_health=http(f1+'/api/health'); assert base_health['commit']==old,base_health
        publicpage(p,f1+'/');p.get_by_role('heading',name='Katalog Sprzętu - GearPass').wait_for();assert not p.get_by_text(label,exact=True).count()
        screen(p,'E2-przed-wdrozeniem',f1+'/')
        codeview(p,old,'<h1>','E2-kod-przed')
        publicpage(p,vm+'/');p.get_by_role('heading',name='Katalog Sprzętu - GearPass').wait_for()
        p.get_by_role('table').wait_for();screen(p,'E1-katalog-produkcja',vm+'/')
        health=http(vm+'/health');detail=http(vm+'/api/health');catalog=http(vm+'/api/equipment')
        assert health.get('database')=='UP' and detail.get('storage')=='postgresql' and isinstance(catalog,list)
        publicpage(p,vm+'/health');screen(p,'E1-health-produkcja',vm+'/health')
        print('PRODUCTION_HTTP',json.dumps({'health':health,'api_health':detail,'catalog_count':len(catalog),'code':200}),'BEFORE_SHA',old,flush=True)
    else:
        publicpage(p,vm+'/');p.get_by_role('heading',name='Katalog Sprzętu - GearPass').wait_for()
        p.get_by_role('table').wait_for();p.get_by_role('button',name='Dodaj sprzęt').wait_for()
        screen(p,'E1-katalog-pelny',vm+'/')
        check=http(vm+'/health');assert check['database']=='UP'
        publicpage(p,vm+'/health');screen(p,'E1-health-produkcja',vm+'/health')
        publicpage(p,f1+'/');p.get_by_text(label,exact=True).wait_for(timeout=20000);screen(p,'E2-po-wdrozeniu',f1+'/')
        codeview(p,sha,label,'E2-kod-po')
        publicpage(p,run['html_url']);p.wait_for_timeout(1000)
        screen(p,'E2-github-actions',run['html_url'])
        publicpage(p,job['html_url'])
        step=p.get_by_text('Verify the public HTTPS URL and deployed revision',exact=False).last
        step.wait_for(timeout=20000);step.scroll_into_view_if_needed();p.wait_for_timeout(350)
        b=step.bounding_box()
        pg=Image.open(io.BytesIO(p.screenshot(animations="disabled")))
        if b:
            x=max(0,int(b['x']-100));y=max(0,int(b['y']-240))
            pg=pg.crop((x,y,min(pg.width,x+980),min(pg.height,int(b['y']+95))))
        proof('E2-potwierdzenie-deploy',pg,job['html_url'])
        print('AFTER_SHA',sha,'RUN',run['html_url'],'JOB',job['html_url'],'LABEL',label,flush=True)
    browser.close()
