import xarray as xr, numpy as np, pandas as pd, time, json
base="https://data.source.coop/uos-shiver"
for sheet in ['antarctica','greenland']:
    url=f"{base}/{sheet}/{sheet}_multisource_velocity_timeseries.zarr"
    t=time.time(); ds=xr.open_zarr(url,consolidated=True); print(sheet,'open',round(time.time()-t,1),'s')
    print(ds); print({k:v for k,v in ds.attrs.items() if len(str(v))<300})
    for v in ['speed','vx']:
        print(v,ds[v].encoding.get('chunks'),ds[v].encoding.get('compressors'),ds[v].dtype)
    src=ds['data_source'].compute().values
    src=np.array([s.decode() if isinstance(s,bytes) else str(s) for s in src])
    tb=ds['time_bnds'].compute().values if 'time_bnds' in ds else None
    df=pd.DataFrame({'time':ds.time.values,'src':src})
    if tb is not None:
        df['start']=tb[:,0]; df['end']=tb[:,1]
    g=df.groupby('src').agg(n=('time','size'),first=('start','min'),last=('end','max'))
    g['median_days']=df.assign(d=(df.end-df.start).dt.total_seconds()/86400).groupby('src').d.median()
    print(g.sort_values('first').to_string()); print(len(g),'sources',len(df),'epochs',df.start.min(),df.end.max())
    df.to_parquet(f'{sheet}_epochs.parquet') if False else df.to_csv(f'{sheet}_epochs.csv',index=False)
