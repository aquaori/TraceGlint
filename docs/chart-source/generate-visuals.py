#!/usr/bin/env python3
"""Reproduce the presentation visuals from the sanitized, receipt-derived data.
No browser capture, raw trace, private paths, or external calls are used."""
import json, hashlib, html, statistics
from pathlib import Path
P=Path(__file__).resolve().parent
A=P.parent/"assets"
data=json.loads((P.parent/"chart-data.json").read_text(encoding="utf8"))
src=json.loads((P/"visual-source-data.json").read_text(encoding="utf8"))
assert src["nativeSHA"]==data["nativeSHA"]
groups={g["family"]:g for g in data["groups"]}
B="#fffaf2"; PPL="#6337b8"; PPL2="#9271d6"; SOFT="#e9dffb"; O="#bf642a"; OS="#f2d3b9"
F="#292037"; MUT="#665c70"; LINE="#e8deca"; WHITE="#ffffff"; DARK="#392356"; G="#317552"
def txt(x,y,s,size=20,fill=F,weight=500,anchor="start",family="Segoe UI,Arial,sans-serif"):
 return f'<text x="{x}" y="{y}" font-family="{family}" font-size="{size}" fill="{fill}" font-weight="{weight}" text-anchor="{anchor}">{html.escape(str(s))}</text>'
def rect(x,y,w,h,fill,rx=8,stroke=None):
 return f'<rect x="{x}" y="{y}" width="{max(0,w):.3f}" height="{h}" rx="{rx}" fill="{fill}"'+(f' stroke="{stroke}"' if stroke else '')+'/>'
def line(x1,y1,x2,y2,fill=LINE,sw=1):
 return f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{fill}" stroke-width="{sw}"/>'
def circle(x,y,r,fill):
 return f'<circle cx="{x}" cy="{y}" r="{r}" fill="{fill}"/>'
def legend(y,other="Chrome DevTools MCP 1.17.0",x=580):
 return circle(x,y-5,6,PPL)+txt(x+13,y,"TraceGlint",15,MUT,600)+circle(x+120,y-5,6,O)+txt(x+133,y,other,15,MUT,600)
def base(h, title, desc):
 return [f'<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="{h}" viewBox="0 0 1000 {h}" role="img" aria-labelledby="title desc"><title id="title">{html.escape(title)}</title><desc id="desc">{html.escape(desc)}</desc>',rect(1,1,998,h-2,B,16,LINE)]
def header(s,mark,title,subtitle):
 s += [rect(35,28,5,44,PPL,2),txt(49,63,title,30,F,650),txt(49,101,subtitle,17,MUT,400)]
def write(s,name):
 s += ['</svg>']; (A/name).write_text(''.join(s)+'\n',encoding='utf8')
def delta(a,b): return 100*(1-a/b)
def pct(a,b): return f"{delta(a,b):.1f}% less"
def bars(s,y,label,a,b,fmt, reduction=None,maxv=None):
 maxv=maxv or max(a,b)
 s.extend([txt(48,y+4,label,19,F,650),rect(245,y-11,570,17,"#f2ebdf",8),rect(245,y-11,570*a/maxv,17,PPL,8),rect(245,y+15,570,17,"#f2ebdf",8),rect(245,y+15,570*b/maxv,17,O,8),txt(825,y+2,fmt(a),17,PPL,700),txt(825,y+28,fmt(b),17,O,650)])
 if reduction: s.append(txt(48,y+34,reduction,17,PPL,650))
def badge(label,value,filename):
 # Compact local static badges; parent anchors are actual release/license/source URLs.
 lw=max(44,8*len(label)+16); rw=max(39,8*len(value)+17); w=lw+rw
 s=[f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="26" viewBox="0 0 {w} 26"><title>{html.escape(label+" "+value)}</title><clipPath id="r"><rect width="{w}" height="26" rx="5"/></clipPath><g clip-path="url(#r)">',rect(0,0,lw,26,DARK,0),rect(lw,0,rw,26,PPL,0),'</g>',txt(lw/2,18,label,12,WHITE,650,"middle"),txt(lw+rw/2,18,value,12,WHITE,650,"middle"),'</svg>']
 (A/filename).write_text(''.join(s)+'\n',encoding='utf8')
for a,b,n in [("release","beta-1","badge-release.svg"),("license","MIT","badge-license.svg"),("built with","Rust","badge-rust.svg"),("portable","Windows x64","badge-platform.svg")]: badge(a,b,n)

# Actual save-to-reload demonstration, independently verified through the npm shim.
d=src["demo"]; f=d["freshNpmVerification"]; bef=f["beforeObserved"]; aft=f["afterObserved"]; reload=f["independentReload"]
s=base(370,"Capture, query and verify","Two actual controlled local save captures; HTTP 409 with one warning and zero stored records, then HTTP 204 with zero warnings and one stored record; independent reload confirms Saved.")
header(s,"","Capture → Query → Verify","Built-in local save demo • actual network, console and application state")
s += [rect(48,135,280,197,WHITE,13,LINE),rect(360,135,280,197,WHITE,13,LINE),rect(672,135,280,197,WHITE,13,LINE)]
for x,n,label,color in [(64,"01","Capture",PPL),(376,"02","Query",PPL),(688,"03","Verify",G)]:
 s += [txt(x,162,n,14,color,700),txt(x+33,162,label,16,MUT,650)]
s += [txt(64,212,f["method"]+" "+f["path"],28,F,650,family="Consolas,Segoe UI,Arial,sans-serif"),
      txt(64,250,"Run A: server rejects",16,O,650),txt(64,282,"Run B: server accepts",16,PPL,650),
      txt(376,207,bef["httpStatus"],34,O,750),txt(454,201,f'{bef["warnings"]} warning',16,O,650),txt(376,229,"First capture",14,MUT),
      line(376,242,624,242),txt(376,279,aft["httpStatus"],34,PPL,750),txt(454,273,f'{aft["warnings"]} warnings',16,PPL,650),txt(376,301,"Controlled retest",14,MUT),
      txt(688,219,f'{f["beforeStoredRecords"]} → {f["afterStoredRecords"]}',40,G,750),txt(688,247,"Stored records",18,F,600),line(688,258,936,258),txt(688,290,"Reload: "+reload["visibleState"],18,G,650)]
for x in (338,650):
 s += [line(x,234,x+12,234,PPL2,2),f'<path d="M{x+8} 229 L{x+13} 234 L{x+8} 239" stroke="{PPL2}" stroke-width="2" fill="none"/>']
s += [txt(48,353,"Same save action",14,MUT),txt(500,353,"Observed HTTP and warnings",14,MUT,500,"middle"),txt(952,353,"Independent state + reload",14,MUT,500,"end")]
write(s,"showcase-demo.svg")

# Performance: real independent read-only agent diagnostic pairs.
g=groups["Performance"]; a=g["nativeTotalTokens"]; b=g["officialTotalTokens"]
s=base(412,"TodoMVC performance investigation","Two matched pairs of read-only diagnostics, 32 of 32 checks passed per arm, totals.")
header(s,"01 / PERFORMANCE","Performance analysis","Real TodoMVC • 640 items, toggle + clear • 2 matched pairs")
s += [legend(139,x=560)]
bars(s,177,"Model tokens",a,b,lambda x:f"{x:,}",pct(a,b))
s += [line(48,226,952,226)]
bars(s,253,"Diagnostic time",g["nativeElapsedMs"]/1000,g["officialElapsedMs"]/1000,lambda x:f"{x:.1f} s",pct(g["nativeElapsedMs"],g["officialElapsedMs"]))
s += [line(48,302,952,302)]
bars(s,329,"Observation calls",g["nativeCalls"],g["officialCalls"],lambda x:f"{x:,}",pct(g["nativeCalls"],g["officialCalls"]))
s += [txt(48,390,"Paired totals · 32/32 exact checks per arm · gpt-5.6-luna / low",14,MUT,500)]
write(s,"benchmark-performance-light.svg")

# Median of two retained-resource samples (means coincide with two samples).
s=base(339,"Small runtime footprint","Two samples per arm, retained observer working set and private memory after 20 requests and 240 warnings. Browser and client excluded.")
header(s,"02 / RUNTIME","Runtime footprint","Native MCP + daemon vs Chrome DevTools MCP • retained after workload")
s += [legend(139,x=560)]
r=src["resources"]["samples"]
def mem(arm,k): return statistics.mean(v[k]/1e6 for v in r if v["arm"]==arm)
a,b=mem("native","privateBytes"),mem("official","privateBytes")
bars(s,177,"Private memory",a,b,lambda x:f"{x:.1f} MB",pct(a,b),maxv=150)
s += [line(48,226,952,226)]
a,b=mem("native","workingSetBytes"),mem("official","workingSetBytes")
bars(s,253,"Working set",a,b,lambda x:f"{x:.1f} MB",pct(a,b),maxv=150)
s += [txt(48,316,"Mean of 2 samples per arm · 20 requests / 240 warnings · observer processes only",14,MUT)]
write(s,"benchmark-runtime-light.svg")

# Network: each tier is a distinct normalization denominator; mark 24 as 1 strict pair.
s=base(458,"Network diagnosis at four request volumes","Average tokens and diagnostic time per strictly matched pair. 3, 24, 96, 384 requests; respectively 2, 1, 2, 2 eligible pairs.")
header(s,"03 / NETWORK","Network diagnostics","Local test dashboard · mean per strict matched pair (7 pairs)")
s += [legend(139,x=560),txt(180,180,"Total model tokens",19,F,700),txt(584,180,"Diagnostic time (s)",19,F,700)]
for i,vol in enumerate((3,24,96,384)):
 g=groups[f"Network {vol}"]; n=g["eligiblePairs"]; y=213+i*56
 s += [txt(49,y,str(vol)+" requests",19,F,700),txt(49,y+19,f"{n} matched pair"+("s" if n!=1 else ""),13,MUT)]
 for x,ka,kb,div,maxv,fmt in [
  (180,"nativeTotalTokens","officialTotalTokens",1,120000,lambda v:f"{v/1000:.1f}k"),
  (584,"nativeElapsedMs","officialElapsedMs",1000,65,lambda v:f"{v:.1f}")]:
  a=g[ka]/n/div; b=g[kb]/n/div
  s += [rect(x,y-13,245,13,"#f2ebdf",6),rect(x,y-13,245*a/maxv,13,PPL,6),rect(x,y+5,245,13,"#f2ebdf",6),rect(x,y+5,245*b/maxv,13,O,6),txt(x+255,y-2,fmt(a),15,PPL,700),txt(x+255,y+17,fmt(b),15,O,650)]
 if i<3: s+=[line(48,y+36,952,y+36)]
s += [txt(48,436,"Identical task per pair · 24-request repeat with unequal score is in the complete report",14,MUT)]
write(s,"benchmark-network-light.svg")

# Heap: strict paired primary result, separate supplemental trial in report.
g=groups["Heap"]
s=base(339,"Heap growth investigation","One strictly matched pair, 13/13 exact checks per arm; same three captured V8 snapshots.")
header(s,"04 / MEMORY","Heap analysis","Real TodoMVC lifecycle investigation • same 3 captured V8 snapshots")
s += [legend(139,x=560)]
a,b=g["nativeTotalTokens"],g["officialTotalTokens"]
bars(s,177,"Model tokens",a,b,lambda x:f"{x:,}",pct(a,b))
s += [line(48,226,952,226)]
a,b=g["nativeElapsedMs"]/1000,g["officialElapsedMs"]/1000
bars(s,253,"Diagnostic time",a,b,lambda x:f"{x:.1f} s",pct(a,b))
s += [txt(48,316,"1 strict matched pair · 13/13 checks per arm · second trial in the report",14,MUT)]
write(s,"benchmark-heap-light.svg")

# Tool-only large trace: different comparator, no token claims.
trials=src["trace"]["trials"]
def tool(arm,key,div=1): return statistics.mean(m[key]/div for t in trials for m in t["measurements"] if m["arm"]==arm)
s=base(339,"Six-window local trace analysis","Two separate real Chrome traces about 22 MB; warm-cache tool time and peak working set, one index per file for both implementations.")
header(s,"05 / LOCAL ANALYSIS","Trace queries","Two genuine ~22 MB Chrome recordings • 6 windows each • tool-only")
s += [legend(139,"Python stdlib script",x=635)]
a,b=tool("native","milliseconds"),tool("python","milliseconds")
bars(s,177,"Analysis time",a,b,lambda x:f"{x:.1f} ms",pct(a,b))
s += [line(48,226,952,226)]
a,b=tool("native","peakWorkingSetBytes",1e6),tool("python","peakWorkingSetBytes",1e6)
bars(s,253,"Peak working set",a,b,lambda x:f"{x:.1f} MB",pct(a,b))
s += [txt(48,316,"Mean of 2 matched recordings · open + query + close · warm cache · no model time",14,MUT)]
write(s,"benchmark-trace-light.svg")
