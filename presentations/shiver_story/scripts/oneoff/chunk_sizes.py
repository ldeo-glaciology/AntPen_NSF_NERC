import numpy as np, pandas as pd, requests
from pyproj import Transformer
from concurrent.futures import ThreadPoolExecutor as TP
d=np.load('../cache/ant_map.npz')
x,y,sp,old=d['x'],d['y'],d['speed'],d['old']
tr=Transformer.from_crs(4326,3031,always_xy=True); inv=Transformer.from_crs(3031,4326,always_xy=True)
# Fastest pixels on Peninsula east coast ~ Crane
xx,yy=tr.transform(*np.array([[-62.9,-65.6],[-62.9,-65.0],[-61.9,-65.6],[-61.9,-65.0]]).T)
k=(x>=min(xx))&(x<=max(xx)); j=(y>=min(yy))&(y<=max(yy))
s=sp[np.ix_(j,k)]; o=old[np.ix_(j,k)]
print('box',s.shape,np.nanmax(s))
for a,b in [np.unravel_index(i,s.shape) for i in np.argsort(np.nan_to_num(s).ravel())[-5:]]:
    X,Y=x[k][b],y[j][a]; lon,lat=inv.transform(X,Y); print(round(lon,3),round(lat,3),s[a,b],o[a,b])
# overall change stats
ok=np.isfinite(sp)&np.isfinite(old)
print('both',ok.mean(),np.nanpercentile((sp-old)[ok],[1,50,99]))
# exact chunk counts for PIG tower vs spatial
ts=np.load('../cache/ts_pig.npz'); x0,y0,buf=float(ts['x']),float(ts['y']),float(ts['buf'])
import xarray as xr
BASE="https://data.source.coop/uos-shiver/antarctica/antarctica_multisource_velocity_"
res={}
for kind,kw in [('timeseries',{}),('spatial',{'group':'0'}),('cubed',{})]:
    ds=xr.open_zarr(BASE+kind+'.zarr',consolidated=True,**kw)
    ch=ds.speed.encoding['chunks']; X=ds.x.values; Y=ds.y.values
    ix=np.where(np.abs(X-x0)<=buf)[0]; iy=np.where(np.abs(Y-y0)<=buf)[0]
    cxs=sorted(set(ix//ch[2])); cys=sorted(set(iy//ch[1])); T=ds.sizes['time']; cts=list(range(0,(T-1)//ch[0]+1))
    pre=BASE+kind+'.zarr'+('/0' if kind=='spatial' else '')
    urls=[f'{pre}/speed/c/{ct}/{cy}/{cx}' for ct in cts for cy in cys for cx in cxs]
    def head(u):
        for _ in range(3):
            try:
                r=requests.head(u,timeout=30); return int(r.headers.get('content-length',0)) if r.ok else 0
            except Exception: pass
        return -1
    with TP(24) as p: sz=list(p.map(head,urls))
    sz=np.array(sz)
    print(kind,'chunk',ch,'requests',len(urls),'exist',(sz>0).sum(),'failed',(sz<0).sum(),'MB',sz[sz>0].sum()/1e6, 'cx',cxs,'cy',cys)
    res[kind]=dict(chunk=list(ch),requests=len(urls),exist=int((sz>0).sum()),bytes=int(sz[sz>0].sum()))
import json; json.dump(res,open('../cache/chunk_exact.json','w'),indent=1)
