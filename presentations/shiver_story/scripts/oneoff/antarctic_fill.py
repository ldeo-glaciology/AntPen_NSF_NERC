import xarray as xr, numpy as np, pandas as pd
ds=xr.open_zarr("https://data.source.coop/uos-shiver/antarctica/antarctica_multisource_velocity_spatial.zarr",group="3",consolidated=True)
s=np.array([x.decode() if isinstance(x,bytes) else str(x) for x in ds.data_source.compute().values])
b=pd.DataFrame(ds.time_bnds.compute().values,columns=['a','e'])
out={}
for y in [2014,2007]:
    i=int(np.where((s=='MEaSUREs_multiyear')&(b.a.dt.year==y))[0][0])
    out[f's{y}']=ds.speed.isel(time=i).compute().values.astype('f4'); out[f'x{y}']=ds.vx.isel(time=i).compute().values.astype('f4'); out[f'y{y}']=ds.vy.isel(time=i).compute().values.astype('f4')
    print(y,np.isfinite(out[f's{y}']).mean())
np.savez_compressed('../cache/ant_fill.npz',**out)
