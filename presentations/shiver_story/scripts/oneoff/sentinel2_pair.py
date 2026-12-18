import rasterio, numpy as np, json, xarray as xr, pandas as pd
from rasterio.windows import Window
from pyproj import Transformer
from skimage.registration import phase_cross_correlation
from PIL import Image
import matplotlib; matplotlib.use('Agg'); import matplotlib.pyplot as plt
A='https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/14/C/MB/2024/12/S2B_14CMB_20241215_0_L2A/B04.tif'
B='https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/14/C/MB/2025/1/S2B_14CMB_20250108_0_L2A/B04.tif'
cx,cy=452000,1662000; half=6000
col=int((cx-half-399960)/10); row=int((1700020-(cy+half))/10); n=int(2*half/10)
ims=[]
for u in (A,B):
    with rasterio.open(u) as ds: ims.append(ds.read(1,window=Window(col,row,n,n)).astype('f4'))
a,b=ims; print(a.shape,(a==0).mean(),(b==0).mean())
np.savez_compressed('../cache/s2_pair.npz',a=a,b=b,x0=399960+col*10,y0=1700020-row*10)
# patch tracking on a grid
dt=24.0  # 15 Dec 07:28 to 8 Jan 07:08
W=128
rows=[]
tr=Transformer.from_crs(32714,3031,always_xy=True)
for j in range(100,n-100,64):
  for i in range(100,n-100,64):
    pa=a[j:j+W,i:i+W]
    # search with a coarse prior so the shift is unambiguous: use a large window
    L=384
    jj,ii=max(0,j-L//2+W//2),max(0,i-L//2+W//2)
    aa=a[jj:jj+L,ii:ii+L]; bb=b[jj:jj+L,ii:ii+L]
    if aa.shape!=(L,L) or bb.shape!=(L,L) or (aa==0).any() or (bb==0).any(): continue
    s,e,_=phase_cross_correlation(aa-aa.mean(),bb-bb.mean(),upsample_factor=10,normalization=None)
    rows.append((i+W/2,j+W/2,s[1],s[0],e))
df=pd.DataFrame(rows,columns='i j dx dy err'.split())
df['mag_m']=np.hypot(df.dx,df.dy)*10; df['ms']=df.mag_m/dt*365.25
print(df.describe().to_string())
med=df[df.err<df.err.quantile(.7)]
print('good med m',med.mag_m.median(),'m/yr',med.ms.median(),'dir',med.dx.median(),med.dy.median())
df.to_csv('s2_track.csv',index=False)
# SHIVER value over the same box, epochs that overlap Dec 2024-Jan 2025
ds=xr.open_zarr('https://data.source.coop/uos-shiver/antarctica/antarctica_multisource_velocity_spatial.zarr',group='0',consolidated=True)
X,Y=tr.transform(cx,cy); print('3031',X,Y)
src=ds.data_source.compute().values; src=np.array([s.decode() if isinstance(s,bytes) else str(s) for s in src])
tb=pd.DataFrame(ds.time_bnds.compute().values,columns=['s','e'])
k=np.where((tb.s<='2025-01-08')&(tb.e>='2024-12-15'))[0]
print(tb.iloc[k].assign(src=src[k]).to_string())
sub=ds.sel(x=slice(X-half,X+half),y=slice(Y+half,Y-half))
out={}
for i in k:
    v=sub.speed.isel(time=int(i)).compute().values
    print(src[i],str(tb.s[i])[:10],str(tb.e[i])[:10],'cov',round(float(np.isfinite(v).mean()),2),'median',np.nanmedian(v) if np.isfinite(v).any() else None)
    out[src[i]+str(tb.s[i])[:10]]=float(np.nanmedian(v)) if np.isfinite(v).any() else None
json.dump(dict(shiver=out,track=dict(m=float(med.mag_m.median()),ms=float(med.ms.median()),dx=float(med.dx.median()),dy=float(med.dy.median()))),open('../cache/s2_summary.json','w'),indent=1)
fig,ax=plt.subplots(1,2,figsize=(14,7))
for x,o in zip(ax,(a,b)):
    x.imshow(o,cmap='gray',vmin=np.percentile(o,1),vmax=np.percentile(o,99))
ax[0].quiver(df.i,df.j,df.dx,-df.dy,color='r',angles='xy',scale_units='xy',scale=1)
plt.tight_layout(); plt.savefig('s2_pair.png',dpi=65)
