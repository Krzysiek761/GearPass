from pathlib import Path
import re, json, os, sys, shutil, threading, functools, time, urllib.error, urllib.request, subprocess, io
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
from PIL import Image, ImageChops

out=Path('proof'); out.mkdir(exist_ok=True)
def progress(label): print(label,flush=True)
repo='Krzysiek761/GearPass'; sha=os.environ['DOCS_SHA']
if not re.fullmatch(r'[0-9a-f]{40}',sha): raise ValueError('full SHA required')
url='https://github.com/'+repo
base=url+'/tree/'+sha
pdfname='Blok13_Krzysztof_Wojtkowiak_94750.pdf'
metadata={'sha':sha,'sources':{},'captions':{},'checks':{}}
def register(im,key,cap,source):
    im.convert('RGB').save(out/(key+'.png'),optimize=True)
    metadata['captions'][key]=cap
    metadata['sources'][key]=source
def getres(link):
    try:
        req=urllib.request.Request(link,headers={'User-Agent':'GearPass-block-13-verification','Accept':'application/json,text/html'})
        with urllib.request.urlopen(req,timeout=15) as f:
            data=f.read(30000)
            ret={'http':f.status,'url':f.geturl(),'type':f.headers.get('Content-Type','')}
            if 'json' in ret['type']:
                ret['body']=json.loads(data)
            else:
                ret['gearpass']=bool(re.search(rb'gearpass',data,re.I))
            return ret
    except Exception as e:
        return {'error':str(e)}
def bounds(node):
    return node.evaluate('e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width,h:r.height}}')
def title(page,pat):
    return page.locator('article').get_by_role('heading',name=re.compile(pat,re.I)).first
def crop(page,node,key,caption,source,mode='section',height=490):
    node.wait_for(state='visible',timeout=20000)
    node.evaluate('e=>window.scrollBy(0,e.getBoundingClientRect().top-135)')
    page.wait_for_timeout(650)
    b=bounds(node)
    img=Image.open(io.BytesIO(page.screenshot(animations="disabled")))
    sx=img.width/1440; sy=img.height/1500
    article=page.locator('article:visible').first
    ar=bounds(article) if article.count() else b
    left=max(0,(ar['x'] if mode=='section' else b['x'])-4)
    right=min(1440,(ar['x']+ar['w'] if mode=='section' else b['x']+b['w'])+4)
    top=max(0,b['y']-7)
    bottom=min(1500,top+(height if mode=='section' else b['h']+14))
    if right-left<80 or bottom-top<45: raise ValueError(f'empty evidence: {key}: {b}')
    cropim=img.crop(tuple(round(a*z) for a,z in [(left,sx),(top,sy),(right,sx),(bottom,sy)]))
    if ImageChops.difference(cropim.convert('RGB'),Image.new('RGB',cropim.size,'white')).getbbox() is None: raise ValueError('white crop')
    register(cropim,key,caption,source)
def relsource(key,src):
    return url+'/blob/'+sha+'/'+src
with sync_playwright() as w:
    browser=w.chromium.launch()
    ctx=browser.new_context(viewport={'width':1440,'height':1500},device_scale_factor=1.5,color_scheme='light',locale='pl-PL')
    page=ctx.new_page()
    progress('Opening GitHub at '+sha)
    res=None
    for attempt in range(3):
        try:
            res=page.goto(base,wait_until='domcontentloaded',timeout=60000)
            if res and res.status<400: break
        except Exception as ex: progress(str(ex).splitlines()[0])
        page.wait_for_timeout(2000*(attempt+1))
    if not res or not 200<=res.status<400: raise ValueError('GitHub main HTTP '+str(res.status if res else 'none'))
    page.locator('article h1').first.wait_for(timeout=45000)
    h1=page.locator('article h1').first
    team_start=title(page,'zesp[oó]ł|autorzy|role')
    intro_height=round(bounds(team_start)['y']-bounds(h1)['y']-5)
    crop(page,h1,'intro','README na stronie repozytorium',base,'section',intro_height)
    team=title(page,'zesp[oó]ł|autorzy|role')
    if team.count():
        teamtable=team.locator('xpath=following::table[1]')
        if teamtable.count():
            end_team=title(page,'architektur')
            h=round(bounds(end_team)['y']-bounds(team)['y']-5)
            crop(page,team,'team','Role i stos technologiczny w README',base,'section',h)
        else: crop(page,team,'team','Role w projekcie',base,'section',260)
    else:
        t=page.locator('article table').filter(has_text='Wojtkowiak').first
        crop(page,t,'team','Tabela ról w projekcie',base,'element')
    progress('Captured E1')
    head=title(page,'architektur')
    head.scroll_into_view_if_needed()
    frames=page.locator('article iframe'); rendered=False
    for i in range(frames.count()):
        el=frames.nth(i); src=el.get_attribute('src') or ''; ttl=el.get_attribute('title') or ''
        if not re.search(r'mermaid|view.*screen|render\.githubusercontent',src+' '+ttl,re.I): continue
        try:
            el.scroll_into_view_if_needed(); frame=el.element_handle().content_frame()
            if frame:
                frame.locator('svg').first.wait_for(state='visible',timeout=18000)
                stext=frame.locator('body').inner_text(timeout=5000)
                if re.search('syntax error|parse error',stext,re.I): continue
                box=bounds(el)
                if box['h']>110 and box['h']<1250:
                    crop(page,el,'diagram','Diagram Mermaid wyświetlony w README na GitHubie',base,'element')
                    rendered=True; break
        except Exception: continue
    if not rendered:
        src=Path('revision/README.md').read_text()
        m=re.search(r'^\x60{3}mermaid[ \t]*\r?\n(.*?)^\x60{3}',src,re.M|re.S)
        if not m: raise ValueError('Mermaid source absent')
        work=Path.cwd()
        handler=functools.partial(SimpleHTTPRequestHandler,directory=str(work))
        http=ThreadingHTTPServer(('127.0.0.1',0),handler)
        threading.Thread(target=http.serve_forever,daemon=True).start()
        p=ctx.new_page(); p.goto('http://127.0.0.1:'+str(http.server_port))
        p.evaluate("""async src=>{document.body.innerHTML='<main style="width: 860px; padding: 18px; background:white"></main>';const {default:m}=await import('/node_modules/mermaid/dist/mermaid.esm.min.mjs');m.initialize({startOnLoad:false,theme:'default',securityLevel:'strict'});const {svg}=await m.render('architecture',src);document.querySelector('main').innerHTML=svg;}""",m.group(1))
        el=p.locator('main svg'); el.wait_for(state='visible')
        register(Image.open(io.BytesIO(el.screenshot())),'diagram','Diagram wyrenderowany z bloku Mermaid w README dla wskazanego commitu',relsource('diagram','README.md'))
        http.shutdown(); p.close()
    progress('Captured E2: '+metadata['captions']['diagram'])
    apitable=page.locator('article table').filter(has_text='/api/equipment').first
    crop(page,apitable,'apitable','Tabela metod, parametrów i odpowiedzi API',base,'element')
    quick=title(page,'quick.start|szybki start|uruchomienie lokalne|start lokalny')
    end_quick=title(page,'konfiguracja zapisu')
    h=round(bounds(end_quick)['y']-bounds(quick)['y']-7)
    crop(page,quick,'quick','Polecenia startu i publiczne adresy w README',base,'section',h)
    progress('Captured E3 / E4')
    envfile='.env.example' if Path('revision/.env.example').exists() else 'backend/.env.example'
    if envfile.startswith('backend/'): page.goto(base+'/backend',wait_until='domcontentloaded')
    else: page.goto(base,wait_until='domcontentloaded')
    # Limit the lookup to the real code-directory table; README can contain a
    # second same-name link. Element capture preserves all rows at their real positions.
    actual=page.locator('table').filter(has=page.locator('tr a[href$="/.env.example"]')).filter(has_text='README.md')
    table=None
    for i in range(actual.count()):
        t=actual.nth(i); txt=t.inner_text(timeout=12000)
        if '.env.example' in txt and '.gitignore' in txt and 'README.md' in txt and 'Krzysztof Wojtkowiak (94750)' not in txt and t.is_visible():
            table=t; break
    if table is None:
        candidates=page.locator('tr').filter(has=page.locator('a[href$="/.env.example"]'))
        row=next((x for x in candidates.all() if x.is_visible() and '.env.example' in x.inner_text()),None)
        if row is None:
            raise RuntimeError('No verified directory row. Link diagnostics: '+str(page.locator('a[href$="/.env.example"]').evaluate_all("aa=>aa.map(a=>[a.outerHTML.slice(0,200),a.parentElement.parentElement.outerHTML.slice(0,280)])")))
        table=row.locator('xpath=..')
    names=table.inner_text()
    assert '.env.example' in names and '.gitignore' in names and 'README.md' in names
    progress('Directory table verified: '+str(names.splitlines()[:35]))
    img=Image.open(io.BytesIO(table.screenshot(animations="disabled")))
    register(img,'tree','Struktura plików z wersjonowanym szablonem .env.example',base if '/' not in envfile else base+'/backend')
    fileurl=relsource('env',envfile); page.goto(fileurl,wait_until='domcontentloaded')
    code=page.locator('[data-testid="read-only-cursor-text-area"],[data-testid="code-cell"],.react-code-lines,textarea').first
    if code.count() and code.is_visible() and 45<bounds(code)['h']<1250:
        crop(page,code,'env','Zawartość szablonu konfiguracji',fileurl,'element')
    else:
        raw='https://raw.githubusercontent.com/'+repo+'/'+sha+'/'+envfile
        page.goto(raw,wait_until='domcontentloaded')
        crop(page,page.locator('pre').first,'env','Wersjonowany plik .env.example w widoku źródłowym GitHuba',raw,'element')
    progress('Captured E5, checking both Azure hosts')
    primary='https://gearpass-projekt-sc.swedencentral.cloudapp.azure.com'
    demo='https://gearpass-blok08-bcetfjepebbef8hq.swedencentral-01.azurewebsites.net'
    for name,host in [('vm',primary),('f1',demo)]:
        for path in ['/','/api/health','/health']:
            metadata['checks'][name+path]=getres(host+path)
            summary=metadata['checks'][name+path]; progress(name+' '+path+' '+json.dumps({k:v for k,v in summary.items() if k in ['url','http','error','gearpass','body']},ensure_ascii=False)[:700])
        if 'live' in metadata['captions'] or metadata['checks'][name+'/'].get('http')!=200:continue
        try:
            page.goto(host,wait_until='domcontentloaded',timeout=40000)
            page.wait_for_timeout(900)
            if not re.search('gearpass|katalog|sprzęt|wypożycz',page.locator('body').inner_text(timeout=5000),re.I):continue
            metadata['checks'][name+'/']['gearpass']=True
            screenshot=Image.open(io.BytesIO(page.screenshot()))
            register(screenshot.crop((0,0,screenshot.width,round(680*screenshot.width/1440))),'live',('Publiczna aplikacja na maszynach Azure' if name=='vm' else 'Publiczna demonstracja App Service F1'),host+'/')
        except Exception: pass
    browser.close()

# Preserve unmodified image regions from the GitHub README in a single exhibit.
parts=[Image.open(out/(k+'.png')).convert('RGB') for k in ['intro','team']]
canvas=Image.new('RGB',(max(i.width for i in parts),sum(i.height for i in parts)+18),'white')
y=0
for im in parts:
    canvas.paste(im,(0,y)); y+=im.height+18
canvas.save(out/'E1.png',optimize=True)
for src,dest in {'diagram':'E2','apitable':'E3','quick':'E4','live':'E4b','tree':'E5','env':'E5b'}.items():
    if (out/(src+'.png')).exists(): shutil.copyfile(out/(src+'.png'),out/(dest+'.png'))
(out/'metadata.json').write_text(json.dumps(metadata,ensure_ascii=False,indent=2))
