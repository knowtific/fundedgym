import time, numpy as np, pandas as pd
N, BPD = 3_600_000, 1380
rng = np.random.default_rng(42)
c = 15000 + np.cumsum((rng.random(N) - 0.5) * 10); o = np.r_[15000, c[:-1]]
h = np.maximum(o, c) + rng.random(N) * 3; l = np.minimum(o, c) - rng.random(N) * 3; v = 100 + rng.random(N) * 1000
df = pd.DataFrame(dict(o=o, h=h, l=l, c=c, v=v)); df["day"] = np.arange(N) // BPD
def t(name, f):
    f(); s = time.perf_counter(); f(); print(f"{name:28s} {(time.perf_counter()-s)*1000:.1f} ms")
print(f"pandas {pd.__version__}, {N:,} bars")
t("EMA(20)", lambda: df.c.ewm(span=20, adjust=False).mean())
def atr():
    pc = df.c.shift(); tr = pd.concat([df.h-df.l, (df.h-pc).abs(), (df.l-pc).abs()], axis=1).max(axis=1)
    return tr.ewm(alpha=1/14, adjust=False).mean()
t("ATR(14)", atr)
def rsi():
    d = df.c.diff(); g = d.clip(lower=0).ewm(alpha=1/14, adjust=False).mean(); ls = (-d.clip(upper=0)).ewm(alpha=1/14, adjust=False).mean()
    return 100 - 100/(1+g/ls)
t("RSI(14)", rsi)
def vwap():
    tp = (df.h+df.l+df.c)/3; return (tp*df.v).groupby(df.day).cumsum() / df.v.groupby(df.day).cumsum()
t("session VWAP", vwap)
g = np.arange(N)//5
t("1m -> 5m aggregation", lambda: df.groupby(g).agg(o=("o","first"), h=("h","max"), l=("l","min"), c=("c","last")))
