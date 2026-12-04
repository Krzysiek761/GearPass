from pathlib import Path
import pypdfium2 as pdfium
from PIL import Image, ImageStat

pdf=pdfium.PdfDocument(next(Path('artifacts').glob('*.pdf')))
for idx,pg in enumerate(pdf):
    img=pg.render(scale=1.5).to_pil().convert('RGB')
    width,height=img.size
    assert min(width,height)>800, img.size
    # Inspect rendered content area, excluding header and footer, for empty images.
    core=img.crop((int(width*.07),int(height*.2),int(width*.93),int(height*.79)))
    gray=core.convert('L')
    assert ImageStat.Stat(gray).stddev[0]>7, 'blank exhibit on page '+str(idx+1)
    print(f'Page {idx+1}, raster {width} x {height}; image contrast {ImageStat.Stat(gray).stddev[0]:.1f}')

# A small contact sheet allows visual QA without adding files to the deliverable.
from PIL import ImageOps,ImageDraw
import base64,io
tiles=[]
for pg in pdf:
    img=pg.render(scale=1.2).to_pil().convert('RGB')
    img.thumbnail((540,410))
    card=Image.new('RGB',(552,422),'#dddddd')
    card.paste(img,((552-img.width)//2,(422-img.height)//2))
    tiles.append(card)
sheet=Image.new('RGB',(1104,422*((len(tiles)+1)//2)), 'white')
for n,im in enumerate(tiles):sheet.paste(im,((n%2)*552,(n//2)*422))
bio=io.BytesIO(); sheet.save(bio,format='JPEG',quality=72,optimize=True)
raw=base64.b64encode(bio.getvalue()).decode()
for i in range(0,len(raw),8000): print('PREVIEW|'+raw[i:i+8000])
