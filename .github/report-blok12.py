import base64
import hashlib
import io
from pathlib import Path
from PIL import Image
from playwright.sync_api import sync_playwright

def emit(name, img):
    if isinstance(img, bytes):
        img = Image.open(io.BytesIO(img))
    buf=io.BytesIO()
    img.convert("RGB").save(buf,format="WEBP",quality=88,method=4)
    data=buf.getvalue()
    print("FILE",name,len(data),hashlib.sha256(data).hexdigest())
    enc=base64.b64encode(data).decode()
    for start in range(0,len(enc),800):
        print(name+"|"+enc[start:start+800])

for path in sorted(Path("evidence/edge-cases").glob("*.png")):
    img=Image.open(path)
    # Trim only blank margins around the actual application.
    from PIL import ImageChops
    rgb=img.convert("RGB")
    delta=ImageChops.difference(rgb,Image.new("RGB",rgb.size,rgb.getpixel((0,0)))).convert("L")
    # The page border extends vertically. Use a center band to find the content.
    band=delta.crop((100,0,rgb.width-100,rgb.height))
    box=band.point(lambda c: 255 if c>35 else 0).getbbox()
    if box: rgb=rgb.crop((50,max(0,box[1]-20),rgb.width-50,min(rgb.height,box[3]+24)))
    emit(path.stem,rgb)

repo="https://github.com/Krzysiek761/GearPass"
targets=[
    ("freeze",repo+"/blob/release/v1.0.0/docs/release-1.0.0.md","GearPass 1.0.0 – zamrożenie kodu"),
    ("issues",repo+"/issues?q=is%3Aissue%20is%3Aclosed%20label%3Abug","Formularz i API przyjmują"),
    ("projects",repo+"/projects","No projects found"),
    ("release",repo+"/releases/tag/v1.0.0-rc1","Znane ograniczenia"),
]
with sync_playwright() as p:
    browser=p.chromium.launch()
    page=browser.new_page(viewport={"width":1200,"height":860},device_scale_factor=1)
    for name,url,needle in targets:
        page.goto(url,wait_until="domcontentloaded")
        target=page.get_by_text(needle,exact=False).last
        try:
            target.wait_for(timeout=12000)
            target.scroll_into_view_if_needed()
            page.wait_for_timeout(250)
            if name=="freeze":
                emit(name,page.locator("article.markdown-body").last.screenshot(timeout=5000))
            elif name=="release":
                box=page.locator(".markdown-body").filter(has_text="Znane ograniczenia").last
                emit(name,box.locator("xpath=..").screenshot(timeout=5000))
            else:
                t=target.bounding_box()
                img=Image.open(io.BytesIO(page.screenshot()))
                left=max(0,int(t["x"])-95); top=max(0,int(t["y"])-155)
                emit(name,img.crop((left,top,min(img.width,left+1050),min(img.height,int(t["y"])+190))))
        except Exception as err:
            print("SCREEN",name,str(err)[:300])
            emit(name,page.screenshot())
    browser.close()
