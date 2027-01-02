#!/usr/bin/env python3
"""Localize the exact static English presentation SVGs without changing geometry or numeric observations."""
from pathlib import Path
import re, xml.etree.ElementTree as E
A=Path(__file__).resolve().parent.parent/"assets"
E.register_namespace("","http://www.w3.org/2000/svg")
D={
"Capture, query and verify":"捕获、查询、验证",
"Two actual controlled local save captures; HTTP 409 with one warning and zero stored records, then HTTP 204 with zero warnings and one stored record; independent reload confirms Saved.":"两次真实受控保存采集：HTTP 409、1 条警告、0 条记录；重试 HTTP 204、0 条警告、1 条记录；独立重新加载确认已保存。",
"Capture → Query → Verify":"捕获 → 查询 → 验证",
"Built-in local save demo • actual network, console and application state":"内置本地保存演示 · 真实网络请求、控制台和应用状态",
"Capture":"捕获","Query":"查询","POST /save":"POST /save","Run A: server rejects":"首次：服务端拒绝","Run B: server accepts":"重试：服务端接受","1 warning":"1 条警告","0 warnings":"0 条警告","First capture":"首次采集","Controlled retest":"受控重试","0 → 1":"0 → 1",
"Stored records":"已存记录","Same save action":"同一保存操作","Observed HTTP and warnings":"实测 HTTP 状态与警告","Independent state + reload":"独立应用状态与重载",

"Save verification":"保存验证",
"Performance analysis":"性能分析",
"Runtime footprint":"运行时内存",
"Network diagnostics":"网络诊断",
"Heap analysis":"堆内存分析",
"Trace queries":"Trace 查询",
"A save, diagnosed and verified":"一次保存，定位到验证",
"Actual local built-in demo observations: HTTP 409 and one warning before, HTTP 204 and zero warnings after retry, independent reload finds one stored record and Saved.":"内置真实本地演示：首次 HTTP 409、1 条警告；重试 HTTP 204、0 条警告；独立重新加载确认 1 条持久化记录，显示已保存。",
"THE DEBUGGING LOOP":"调试闭环",
"Actual built-in demo • network, console and independent application evidence":"真实内置演示 · 网络请求、控制台和独立应用证据",
"Observe":"观察","Retry":"重试","Verify":"验证",
"HTTP Conflict":"HTTP 请求冲突","HTTP No Content":"HTTP 无内容",
"1 console warning":"1 条控制台警告","0 console warnings":"0 条控制台警告",
"Stored record":"条已存记录","Reload: Saved":"重新加载：已保存",
"Real HTTP responses":"真实 HTTP 响应","Same demo workflow":"同一演示流程","Independent reload":"独立加载验证",
"TodoMVC performance investigation":"TodoMVC 性能调查",
"Two matched pairs of read-only diagnostics, 32 of 32 checks passed per arm, totals.":"两对匹配的只读诊断实验，每组 32/32 项检查通过，图示为合计值。",
"01 / PERFORMANCE":"01 / 性能分析",
"Find the expensive work. Spend less context.":"定位性能瓶颈，减少上下文开销",
"Real TodoMVC • 640 items, toggle + clear • 2 matched pairs":"真实 TodoMVC · 640 条待办，批量切换 + 清除 · 2 对匹配实验",
"Model tokens":"总 Token","Diagnostic time":"诊断耗时","Observation calls":"观测调用次数",
"Paired totals · 32/32 exact checks per arm · gpt-5.6-luna / low":"两对实验合计 · 每组通过 32/32 项检查 · gpt-5.6-luna / low",
"Small runtime footprint":"轻量运行时",
"Two samples per arm, retained observer working set and private memory after 20 requests and 240 warnings. Browser and client excluded.":"每组两个样本，20 次请求和 240 条警告后的观测进程私有内存与工作集，不含浏览器和客户端。",
"02 / RUNTIME":"02 / 运行资源",
"Stay lightweight while you inspect.":"轻量运行，高效观测",
"Native MCP + daemon vs Chrome DevTools MCP • retained after workload":"原生 MCP + 守护进程 对比 Chrome DevTools MCP · 工作负载完成后",
"Private memory":"私有内存","Working set":"工作集",
"Mean of 2 samples per arm · 20 requests / 240 warnings · observer processes only":"每组 2 个样本均值 · 20 次请求 / 240 条警告 · 仅观测进程",
"Network diagnosis at four request volumes":"四种请求规模下的网络诊断",
"Average tokens and diagnostic time per strictly matched pair. 3, 24, 96, 384 requests; respectively 2, 1, 2, 2 eligible pairs.":"严格匹配实验的平均总 Token 与诊断耗时。3、24、96、384 次请求分别有 2、1、2、2 对通过资格的实验。",
"03 / NETWORK":"03 / 网络诊断",
"Four workloads, one focused investigation.":"四种请求规模，同样聚焦于证据",
"Local test dashboard · mean per strict matched pair (7 pairs)":"本地测试面板 · 每对严格匹配实验均值（共 7 对）",
"Total model tokens":"总 Token","Diagnostic time (s)":"诊断耗时（s）",
"3 requests":"3 次请求","24 requests":"24 次请求","96 requests":"96 次请求","384 requests":"384 次请求",
"2 matched pairs":"2 对匹配实验","1 matched pair":"1 对匹配实验",
"Identical task per pair · 24-request repeat with unequal score is in the complete report":"每对任务相同 · 24 次请求的另一次评分不等实验见完整报告",
"Heap growth investigation":"堆内存增长调查",
"One strictly matched pair, 13/13 exact checks per arm; same three captured V8 snapshots.":"一对严格匹配实验，每组 13/13 项检查通过，使用相同的三份 V8 堆快照。",
"04 / MEMORY":"04 / 内存调查",
"Follow the objects that stay alive.":"追踪一直被保留的对象",
"Real TodoMVC lifecycle investigation • same 3 captured V8 snapshots":"真实 TodoMVC 生命周期调查 · 相同的 3 份 V8 堆快照",
"1 strict matched pair · 13/13 checks per arm · second trial in the report":"1 对严格匹配实验 · 每组 13/13 项检查 · 第二次实验见报告",
"Six-window local trace analysis":"本地 Trace 多窗口分析",
"Two separate real Chrome traces about 22 MB; warm-cache tool time and peak working set, one index per file for both implementations.":"两份约 22 MB 的真实 Chrome Trace，文件系统暖缓存；对比工具耗时与峰值工作集，双方每份文件均只建一次索引。",
"05 / LOCAL ANALYSIS":"05 / 本地分析",
"Read once. Ask more questions.":"一次读取，反复查询",
"Two genuine ~22 MB Chrome recordings • 6 windows each • tool-only":"两份真实 Chrome Trace（约 22 MB）· 各查 6 个窗口 · 仅工具层",
"Python stdlib script":"Python 标准库脚本","Analysis time":"分析耗时","Peak working set":"峰值工作集",
"Mean of 2 matched recordings · open + query + close · warm cache · no model time":"2 对匹配录制的均值 · 打开 + 查询 + 关闭 · 暖缓存 · 不含模型时间",
"release beta-1":"版本 beta-1","release":"版本","license MIT":"许可 MIT","license":"许可",
"built with Rust":"开发语言 Rust","built with":"语言","portable Windows x64":"便携版 Windows x64","portable":"平台"
}
KEEP={"TraceGlint","Chrome DevTools MCP 1.17.0","beta-1","MIT","Rust","Windows x64"}
names=["showcase-demo.svg","benchmark-performance-light.svg","benchmark-runtime-light.svg","benchmark-network-light.svg","benchmark-heap-light.svg","benchmark-trace-light.svg"]
for n in names:
 root=E.parse(A/n).getroot()
 for elem in root.iter():
  if elem.tag.endswith(("text","title","desc")) and elem.text:
   t=elem.text
   if t in D: elem.text=D[t]
   elif re.fullmatch(r"[\d.]+% less",t): elem.text="减少 "+t.split()[0]
   elif t in KEEP or re.fullmatch(r"[\d,.]+(?:k| (?:s|ms|MB))?",t): pass
   else: raise AssertionError((n,t))
   if elem.tag.endswith("text"):
    elem.set("font-family","Microsoft YaHei, Noto Sans CJK SC, Segoe UI, Arial, sans-serif")
    if elem.get("x")=="49" and elem.get("y")=="63":
     # Use the normal CJK face, rather than an artificially heavy headline.
     elem.set("font-weight","400")
     elem.set("font-size","32")
 E.ElementTree(root).write(A/(Path(n).stem+"-zh-CN.svg"),encoding="utf-8",xml_declaration=True)
print(f"{len(names)} localized SVGs")
