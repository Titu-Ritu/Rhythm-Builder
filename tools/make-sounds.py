"""Synthesizes the 25 sounds of SoundService.RhythmWorkSounds as WAV files in public/sounds/.

The Roblox originals are uploaded audio assets that can't be downloaded without a Roblox login,
so these are stand-ins built the same way as the song renders, at the SAME base pitches the game
script expects (it re-pitches them with PlaybackSpeed):
  Piano = C6, Keys = accordion F4, Bass = synth A4 (played lower for the bassline).
Usage: python3 tools/make-sounds.py
"""
import os, wave
import numpy as np

SR = 44100
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'sounds')
rng = np.random.default_rng(11)

def tv(d): return np.arange(int(d * SR)) / SR
def freq(n): return 440.0 * 2 ** (n / 12)
def env(t, a=0.004, k=6.0): return np.minimum(1, t / a) * np.exp(-k * t)
def noise(N): return rng.uniform(-1, 1, N)
def hp(x): return np.diff(x, prepend=0)
def lp(x, a=0.15):
    y = np.zeros_like(x); acc = 0.0
    for i, v in enumerate(x): acc += a * (v - acc); y[i] = acc
    return y
def phase(f): return 2 * np.pi * np.cumsum(f) / SR

def write(name, x, peak=0.9):
    x = np.asarray(x, dtype=float)
    fade = min(len(x), int(0.01 * SR)); x[-fade:] *= np.linspace(1, 0, fade)
    m = np.max(np.abs(x)) or 1
    x = x / m * peak
    with wave.open(os.path.join(OUT, name + '.wav'), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((x * 32767).astype('<i2').tobytes())

S = {}
t = tv(2.5); f = freq(15)  # Piano, C6
S['Piano'] = (np.sin(2*np.pi*f*t) + 0.45*np.sin(4*np.pi*f*t) + 0.18*np.sin(6*np.pi*f*t)) * env(t, 0.003, 2.2)
t = tv(1.2); f = freq(-4) * (1 + 0.004*np.sin(2*np.pi*5.5*t))  # Keys, accordion F4
ph = phase(f)
S['Keys'] = np.tanh(sum(np.sin(ph*k)/k for k in range(1, 8)) + 0.3*np.sin(ph*1.004)) * np.minimum(1, t/0.01) * np.exp(-1.2*t)
t = tv(2.5); f = freq(0); ph = phase(np.full(len(t), f))  # Bass, synth A4
saw = sum(np.sin(ph*k)/k for k in range(1, 10))
S['Bass'] = np.tanh(1.6*(0.7*saw + 0.6*np.sin(ph))) * env(t, 0.005, 1.6)
t = tv(0.4); S['Kick'] = np.sin(phase(45 + 120*np.exp(-t*32))) * np.exp(-t*9) + 0.15*hp(noise(len(t)))*np.exp(-t*200)
t = tv(0.25); S['Snare'] = hp(noise(len(t)))*0.3*np.exp(-t*20) + 0.6*lp(noise(len(t)), 0.4)*np.exp(-t*18) + np.sin(2*np.pi*190*t)*np.exp(-t*30)*0.5
t = tv(0.22); e = sum(np.where(t >= d, np.exp(-(t-d)*60), 0) for d in (0, 0.011, 0.022)) + np.exp(-t*16)*0.5
S['Clap'] = lp(hp(noise(len(t))), 0.5) * e
t = tv(0.08); S['HatC'] = hp(hp(noise(len(t)))) * np.exp(-t*60)
t = tv(0.45); S['HatO'] = hp(hp(noise(len(t)))) * np.exp(-t*8)
t = tv(2.0); S['Crash'] = (hp(hp(noise(len(t)))) + 0.3*hp(noise(len(t)))) * np.exp(-t*2.0)
t = tv(0.3); S['Cowbell'] = hp(np.sign(np.sin(2*np.pi*587*t)) + np.sign(np.sin(2*np.pi*845*t))) * 0.6 * env(t, 0.001, 12)
def conga(f0, d, k):
    t = tv(d); s = np.sin(phase(f0*(1 + 0.15*np.exp(-t*40)))) * np.exp(-t*k)
    return s + hp(noise(len(t)))*np.exp(-t*120)*0.25
S['CongaMute'] = conga(360, 0.12, 38)
S['CongaOpen'] = conga(265, 0.45, 10)
S['CongaLow'] = conga(185, 0.5, 9)
t = tv(0.4); S['Guiro'] = hp(hp(noise(len(t)))) * (0.5 + 0.5*np.sign(np.sin(2*np.pi*70*t))) * env(t, 0.002, 4)
t = tv(0.4); clicks = np.zeros(len(t))
for k in range(int(0.4*38)):
    i = int(k/38*SR); n = min(220, len(t)-i)
    if n > 0: clicks[i:i+n] += hp(noise(n)) * np.exp(-np.arange(n)/SR*900)
S['Ratchet'] = clicks * np.exp(-t*2) + 0.3*np.sin(2*np.pi*2400*t)*(clicks != 0)
t = tv(1.2)  # Clang: hammer on steel, inharmonic partials
S['Clang'] = sum(a*np.sin(2*np.pi*f*t)*np.exp(-t*k) for f, a, k in [(520, 1, 5), (1311, 0.7, 7), (2210, 0.5, 9), (3175, 0.35, 12), (4630, 0.2, 16)]) + hp(noise(len(t)))*np.exp(-t*90)*0.6
t = tv(1.4)  # Ding: bright bell
S['Ding'] = sum(a*np.sin(2*np.pi*f*t)*np.exp(-t*k) for f, a, k in [(1318.5, 1, 3), (2637, 0.35, 5), (3955, 0.2, 7), (3290, 0.12, 6)]) * np.minimum(1, t/0.002)
t = tv(0.5); S['Beep'] = np.sign(np.sin(2*np.pi*880*t))*0.3 * (t < 0.18) * np.minimum(1, t/0.003)
t = tv(0.55)  # Boing: a sprung "doinng"
S['Boing'] = np.sin(phase(330*(1 + 0.6*np.exp(-t*9)) * (1 + 0.06*np.sin(2*np.pi*14*t)))) * env(t, 0.004, 5)
t = tv(0.6)  # Whoosh: band of noise sweeping up then down
sweep = np.sin(np.pi * t / 0.6)
n = noise(len(t)); lo = lp(n, 0.05); mid = lp(n, 0.25)
S['Whoosh'] = (mid - lo) * sweep**2 + 0.3*lo*sweep
t = tv(0.5); S['Spray'] = hp(noise(len(t))) * np.minimum(1, t/0.02) * np.exp(-t*5) * (1 + 0.3*np.sin(2*np.pi*31*t))
t = tv(0.35); S['Thud'] = np.sin(phase(70 + 80*np.exp(-t*25))) * np.exp(-t*12) + lp(noise(len(t)), 0.1)*np.exp(-t*30)*0.8
t = tv(0.5); S['BrickSet'] = np.sin(phase(150 + 60*np.exp(-t*40)))*np.exp(-t*14) + lp(hp(noise(len(t))), 0.35)*np.exp(-t*10)*0.7
t = tv(0.6); ph = phase(np.full(len(t), 130.0))
buzz = np.sign(np.sin(ph)) * 0.5 + ((ph/(2*np.pi)) % 1 - 0.5)
S['SawBuzz'] = np.tanh(2*(buzz + 0.4*hp(noise(len(t))))) * (1 + 0.5*np.sin(2*np.pi*48*t)) * np.minimum(1, t/0.01) * np.exp(-t*2)
t = tv(1.6); fan = np.zeros(len(t))  # TaDa: brassy fanfare, two quick notes then a held chord
def brass(n, start, dur, amp=1.0):
    i0 = int(start*SR); tt = tv(dur); ph = phase(np.full(len(tt), freq(n)))
    s = np.tanh(2.2*sum(np.sin(ph*k)/k**0.8 for k in range(1, 9))) * np.minimum(1, tt/0.02) * np.exp(-tt*1.4)
    fan[i0:i0+len(s)] += amp * s[:len(fan)-i0]
brass(3, 0.0, 0.18); brass(3, 0.14, 0.3)
for n in (3, 7, 10, 15): brass(n, 0.32, 1.25, 0.6)
S['TaDa'] = fan

for k, v in S.items(): write(k, v)
print('wrote', len(S), 'sounds to', os.path.abspath(OUT))
