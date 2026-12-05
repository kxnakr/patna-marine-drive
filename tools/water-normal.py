# Tileable wind-ripple normal map from a directional (Phillips-like) wave spectrum, via inverse FFT.
import numpy as np, sys
from PIL import Image
N=512; rng=np.random.default_rng(7)
k=np.fft.fftfreq(N)*N  # integer wave numbers -> periodic
kx,ky=np.meshgrid(k,k)
kk=np.hypot(kx,ky); kk[0,0]=1
w=np.array([0.94,0.34]); w/=np.linalg.norm(w)
cos=(kx*w[0]+ky*w[1])/kk
L=14.0
P=np.exp(-(L/kk)**2)/kk**4*(np.abs(cos)**6*0.9+0.1)*np.exp(-(kk/64)**2)
P[0,0]=0
amp=np.sqrt(P)*(rng.normal(size=(N,N))+1j*rng.normal(size=(N,N)))
h=np.real(np.fft.ifft2(amp)); h/=h.std()
# slopes in spectral domain (exact, periodic)
H=np.fft.fft2(h)
dx=np.real(np.fft.ifft2(H*1j*kx*2*np.pi/N)); dy=np.real(np.fft.ifft2(H*1j*ky*2*np.pi/N))
s=float(sys.argv[2]) if len(sys.argv)>2 else 3.0
dx*=s/np.abs(dx).std()/10; dy*=s/np.abs(dy).std()/10
n=np.stack([-dx,-dy,np.ones_like(dx)],-1); n/=np.linalg.norm(n,axis=-1,keepdims=True)
img=((n*0.5+0.5)*255+0.5).clip(0,255).astype(np.uint8)
# alpha: height (for foam / crest breakup)
a=((h-h.min())/(h.max()-h.min())*255).astype(np.uint8)
Image.fromarray(np.dstack([img,a]),'RGBA').convert("RGB").save(sys.argv[1], quality=94)
print('std slope',np.abs(dx).std())
