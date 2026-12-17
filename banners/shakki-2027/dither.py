import os
import numpy as np
from PIL import Image
here = os.path.dirname(os.path.abspath(__file__))
for f in ['shakki-takakansi-2027.png','shakki-takakansi-2027-esikatselu.png']:
    f = os.path.join(here, f)
    im=Image.open(f).convert('RGB'); a=np.asarray(im).astype(np.float32)
    h=int(4.5/25.5*a.shape[0]); rng=np.random.default_rng(1)
    n=rng.uniform(-1,1,(h,a.shape[1],1))+rng.uniform(-1,1,(h,a.shape[1],1))  # triangular noise, +-2 levels, same on R,G,B
    a[:h]=np.clip(a[:h]+n*0.9,0,255)
    Image.fromarray(a.round().astype(np.uint8)).save(f,dpi=(300,300))
