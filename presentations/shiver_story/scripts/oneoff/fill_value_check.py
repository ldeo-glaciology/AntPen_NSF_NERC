import xarray as xr, numpy as np, pandas as pd
B="https://data.source.coop/uos-shiver"
for sheet,g,srcs in [('greenland','4',None),('antarctica','5',None)]:
    ds=xr.open_zarr(f"{B}/{sheet}/{sheet}_multisource_velocity_spatial.zarr",group=g,consolidated=True)
    s=ds.data_source.compute().values; s=np.array([x.decode() if isinstance(x,bytes) else str(x) for x in s])
    print(sheet,'vx attrs',{k:v for k,v in ds.vx.attrs.items() if 'fill' in k.lower() or 'miss' in k.lower()},ds.vx.encoding.get('_FillValue'),ds.vx.encoding.get('fill_value'))
    for u in sorted(set(s)):
        idx=np.where(s==u)[0]
        hits=[]
        for i in idx[np.linspace(0,len(idx)-1,min(3,len(idx))).astype(int)]:
            a=ds.vx.isel(time=int(i)).compute().values; b=ds.vy.isel(time=int(i)).compute().values; sp=ds.speed.isel(time=int(i)).compute().values
            n=int((np.abs(a)>1e5).sum()+(np.abs(b)>1e5).sum()); hits.append((n,int(np.isfinite(sp).sum()),int(np.isfinite(a).sum())))
        print(f'  {u:26s} huge|vx|+|vy|, finite speed, finite vx:',hits)
# full-res and time-series store, same place
ds=xr.open_zarr(f"{B}/greenland/greenland_multisource_velocity_timeseries.zarr",consolidated=True)
sub=ds.isel(x=3000,y=8000)
s=sub.data_source.compute().values; s=np.array([x.decode() if isinstance(x,bytes) else str(x) for x in s])
vx=sub.vx.compute().values; sp=sub.speed.compute().values
print('timeseries store point: huge vx by source', pd.Series(s[np.abs(vx)>1e5]).value_counts().to_dict(), 'of', len(vx))
