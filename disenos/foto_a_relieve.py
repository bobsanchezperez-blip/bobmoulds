import numpy as np, cv2
from PIL import Image
P = np.asarray(Image.open('panel.png').convert('RGB')).astype(np.float32)/255
L = cv2.cvtColor(P, cv2.COLOR_RGB2LAB)[:,:,0]/100.0
H, W = L.shape
g = lambda a, s: cv2.GaussianBlur(a, (0,0), s)
# 1) sombreado -> pendientes (luz de arriba a la izquierda) -> integración Frankot-Chellappa
I = L - g(L, 30)
lx, ly = -0.35, -1.0; n = np.hypot(lx, ly); lx, ly = lx/n, ly/n
p = -I*lx; q = -I*ly
fy = np.fft.fftfreq(H)[:,None]*2*np.pi; fx = np.fft.fftfreq(W)[None,:]*2*np.pi
den = fx**2 + fy**2; den[0,0] = 1
Z = (-1j*fx*np.fft.fft2(p) - 1j*fy*np.fft.fft2(q))/den; Z[0,0] = 0
sfs = np.real(np.fft.ifft2(Z)); sfs = sfs - g(sfs, 40)
# 2) masa de los objetos: donde hay detalle (piedras, molinos, sal) frente al fondo liso
gx = cv2.Sobel(L, cv2.CV_32F, 1, 0, ksize=3); gy = cv2.Sobel(L, cv2.CV_32F, 0, 1, ksize=3)
E = g(np.hypot(gx, gy), 6)
e0, e1 = np.percentile(E, 35), np.percentile(E, 90)
M = np.clip((E - e0)/(e1 - e0), 0, 1); M = g(M, 3)
# 3) detalle fino
det = L - g(L, 4)
def nz(a): lo, hi = np.percentile(a, 1), np.percentile(a, 99.5); return np.clip((a-lo)/(hi-lo), 0, 1)
Mn = nz(M)
h = 0.40*Mn + nz(sfs)*(0.25+0.15*Mn) + nz(det)*(0.06+0.14*Mn)
h = nz(g(h, 0.8))
np.save('h.npy', h)
Image.fromarray((h*255).astype(np.uint8)).save('alturas_v3.png')
# render sombreado para comparar
def render(h, scale=25):
    gy, gx = np.gradient(h*scale)
    nrm = np.dstack([-gx, -gy, np.ones_like(h)]); nrm /= np.linalg.norm(nrm, axis=2, keepdims=True)
    l = np.array([-0.35, -1.0, 1.2]); l /= np.linalg.norm(l)
    s = np.clip((nrm*l).sum(2), 0, 1)
    col = np.array([0.45, 0.22, 0.15])
    return (np.clip(col*(0.25+0.95*s)[:,:,None]*1.4, 0, 1)*255).astype(np.uint8)
Image.fromarray(render(h)).save('render_v3.png')
