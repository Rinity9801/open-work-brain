# Local decode and coarse duplicate check. No image files or GPS logs.
import io,json,sys
from PIL import Image,ImageStat
Image.MAX_IMAGE_PIXELS=3_000_000
try:
    im=Image.open(io.BytesIO(sys.stdin.buffer.read(320000)))
    if im.format!='JPEG' or min(im.size)<160 or im.width*im.height>3_000_000: raise ValueError()
    gray=im.convert('L')
    if ImageStat.Stat(gray.resize((64,64))).stddev[0]<10: raise ValueError()
    v=list(gray.resize((9,8)).getdata()); bits=''.join('1' if v[y*9+x]>v[y*9+x+1] else '0' for y in range(8) for x in range(8))
    print(json.dumps({'usable':True,'fingerprint':format(int(bits,2),'016x')}))
except Exception:
    print('{"usable":false}')
