"""Wisconsin woodland mask tiles from ESA WorldCover 10 m 2021 v200 (class 10, tree cover).
PNG tiles in one PMTiles file, in terrarium elevation encoding so MapLibre can color them by style:
0 = no data, 40 = open, 255 = wooded, values between = part wooded. Run it in a folder with the WorldCover tiles
N42W087, N42W090, N42W093, N45W087, N45W090, and N45W093."""
import glob, io, math, sys
import numpy as np, rasterio
from rasterio.windows import from_bounds
from PIL import Image
from pmtiles.tile import zxy_to_tileid, TileType, Compression
from pmtiles.writer import Writer
W,S,E,N = -93.0, 42.3, -86.7, 47.2; Z=12; ZMIN=6; T=256
H=math.pi*6378137; n=2**Z
tx=lambda lon,n:(lon+180)/360*n
ty=lambda lat,n:(1-math.asinh(math.tan(math.radians(lat)))/math.pi)/2*n
x0,x1=math.floor(tx(W,n)),math.ceil(tx(E,n)); y0,y1=math.floor(ty(N,n)),math.ceil(ty(S,n))
x0-=x0%4; y0-=y0%4; x1+=-x1%4; y1+=-y1%4
print('tiles',x1-x0,y1-y0)
src=[rasterio.open(f) for f in sorted(glob.glob('*.tif'))]
full=np.zeros(((y1-y0)*T,(x1-x0)*T),np.uint8)
lon=lambda px:(px/T)/n*360-180
lat=lambda py:np.degrees(np.arctan(np.sinh(np.pi*(1-2*(py/T)/n))))
SS=3  # sub-samples per output pixel side, about the 10 m source
cols=np.arange(x0*T*SS,x1*T*SS)+.5; lons=lon(cols/SS)
for by in range(y0,y1):
    rows=np.arange(by*T*SS,(by+1)*T*SS)+.5; lats=lat(rows/SS)
    acc=np.zeros((T*SS,len(lons)),np.uint8)  # 0 nodata, 1 open, 2 wood
    for d in src:
        b=d.bounds
        ri=np.where((lats<b.top)&(lats>=b.bottom))[0]; ci=np.where((lons>=b.left)&(lons<b.right))[0]
        if not len(ri) or not len(ci): continue
        r=np.clip(((b.top-lats[ri])/d.res[1]).astype(int),0,d.height-1); c=np.clip(((lons[ci]-b.left)/d.res[0]).astype(int),0,d.width-1)
        a=d.read(1,window=((r[0],r[-1]+1),(c[0],c[-1]+1)))[np.ix_(r-r[0],c-c[0])]
        acc[np.ix_(ri,ci)]=np.where(a==0,0,np.where(a==10,2,1))
    q=acc.reshape(T,SS,-1,SS)
    has=(q>0).sum((1,3)); wood=(q==2).sum((1,3))
    out=np.where(has>0,40+215*wood/np.maximum(has,1),0)
    full[(by-y0)*T:(by-y0+1)*T]=out.astype(np.uint8)
from scipy.ndimage import gaussian_filter
P=4; res=np.zeros_like(full)
for k in range(0,full.shape[0],T*4):   # light smoothing, in overlapping strips
    lo=max(0,k-P); st=full[lo:k+T*4+P]; h=st>0
    sm=gaussian_filter(st.astype(np.float32),.9,truncate=2.5); wt=gaussian_filter(h.astype(np.float32),.9,truncate=2.5)
    v=np.where(h,np.clip(sm/np.maximum(wt,1e-3),40,255),0).astype(np.uint8)
    res[k:k+T*4]=v[k-lo:k-lo+T*4]
full=res; del res
print('wood share',(full>147).sum()/(full>0).sum())
def png(a):
    LV=4
    lv=np.where(a==0,0,1+np.round((a.astype(float)-40)/215*LV)).astype(np.uint8)   # 5 levels
    im=Image.fromarray(lv,'P'); pal=[128,0,0]
    for i in range(LV+1): pal+=[128,round(40+215*i/LV),0]
    im.putpalette(pal); f=io.BytesIO(); im.save(f,'PNG',bits=4,compress_level=9); return f.getvalue()
tiles={}; a=full; X,Y=x0,y0
for z in range(Z,ZMIN-1,-1):
    for j in range(a.shape[0]//T):
        for i in range(a.shape[1]//T):
            t=a[j*T:(j+1)*T,i*T:(i+1)*T]
            tiles[zxy_to_tileid(z,X+i,Y+j)]=png(t)
    if z==ZMIN: break
    # halve, padding so parents align
    l,u=X%2,Y%2; r=(a.shape[1]//T+l)%2; dn=(a.shape[0]//T+u)%2
    a=np.pad(a,((u*T,dn*T),(l*T,r*T))); X=(X-l)//2; Y=(Y-u)//2
    o=[]
    for k in range(0,a.shape[0],T*8):
        s_=a[k:k+T*8]; q=s_.reshape(s_.shape[0]//2,2,s_.shape[1]//2,2); cnt=(q>0).sum((1,3))
        o.append(np.where(cnt>0,q.sum((1,3),dtype=np.uint16)/np.maximum(cnt,1),0).astype(np.uint8))
    a=np.vstack(o)
B=(x0/n*360-180, float(lat(y1*T)), x1/n*360-180, float(lat(y0*T)))
with open('wisconsin-woods.pmtiles','wb') as f:
    w=Writer(f)
    for k in sorted(tiles): w.write_tile(k,tiles[k])
    w.finalize(dict(tile_type=TileType.PNG,tile_compression=Compression.NONE,min_zoom=ZMIN,max_zoom=Z,min_lon_e7=int(max(B[0],-93)*1e7),min_lat_e7=int(max(B[1],42)*1e7),max_lon_e7=int(B[2]*1e7),max_lat_e7=int(B[3]*1e7),center_zoom=8,center_lon_e7=int(-89.7*1e7),center_lat_e7=int(44.6*1e7)),dict(attribution='ESA WorldCover 2021'))
print(len(tiles),B)
