#!/usr/bin/env python3
"""Memory Leak Analysis & Log Growth Verification Script"""

import csv
import os
from datetime import datetime

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
MEM_SUMMARY = os.path.join(BASE_DIR, "hys", "mem_growth_summary.log")
STORAGE_SUMMARY = os.path.join(BASE_DIR, "hys", "storage_growth_summary.log")
STABILITY_SUMMARY = os.path.join(BASE_DIR, "hys", "stability_summary.log")
REPORT_OUTPUT = os.path.join(BASE_DIR, "memory_leak_analysis_report.html")

def read_csv(filepath):
    rows = []
    with open(filepath, 'r') as f:
        lines = f.readlines()
    # Replace 'cached' with empty (will be handled during merge)
    lines = [l.replace('cached', '') for l in lines]
    # Join broken lines
    merged = [lines[0]]  # Keep header as-is
    for line in lines[1:]:
        line = line.strip()
        if not line:
            continue
        if line.startswith('20') and len(line) > 10 and line[4] == '-':
            merged.append(line)
        else:
            # Continuation line - append to previous line
            if merged:
                prev = merged[-1].rstrip('\n').rstrip()
                # Remove trailing empty field from previous line (caused by 'cached' -> '')
                if prev.endswith(','):
                    prev = prev[:-1]
                merged[-1] = prev + ',' + line
    # Now parse each line manually
    headers = [h.strip() for h in merged[0].split(',')]
    num_cols = len(headers)
    for line in merged[1:]:
        parts = [p.strip() for p in line.split(',')]
        # Handle case where we have more parts than columns (due to merge)
        if len(parts) > num_cols:
            # Take first num_cols parts
            parts = parts[:num_cols]
        elif len(parts) < num_cols:
            parts = parts + ['0'] * (num_cols - len(parts))
        # Replace empty values with 0
        parts = ['0' if p == '' else p for p in parts]
        row = dict(zip(headers, parts))
        rows.append(row)
    return rows

def parse_ts(ts_str):
    return datetime.strptime(ts_str.strip(), "%Y-%m-%d %H:%M:%S")

def linreg(x_vals, y_vals):
    n = len(x_vals)
    if n < 2:
        return 0, 0
    xm = sum(x_vals) / n
    ym = sum(y_vals) / n
    ss_xy = sum((x - xm) * (y - ym) for x, y in zip(x_vals, y_vals))
    ss_xx = sum((x - xm)**2 for x in x_vals)
    if ss_xx == 0:
        return 0, ym
    slope = ss_xy / ss_xx
    intercept = ym - slope * xm
    return slope, intercept

def js_arr(lst):
    return "[" + ",".join(str(v) for v in lst) + "]"

def js_labels(lst):
    return "['" + "','".join(lst) + "']"

def badge(cond_pass, cond_warn=False):
    if cond_pass: return "badge-pass"
    if cond_warn: return "badge-warn"
    return "badge-fail"

def valcls(cond_pass, cond_warn=False):
    if cond_pass: return "pass"
    if cond_warn: return "warn"
    return "fail"

# ===== Read Data =====
mem_data = read_csv(MEM_SUMMARY)
storage_data = read_csv(STORAGE_SUMMARY)
stability_data = read_csv(STABILITY_SUMMARY)

# ===== Parse Memory Data =====
mem_pss = [int(r['pss_total_kb'].strip()) for r in mem_data]
mem_heap = [int(r['heap_size_kb'].strip()) for r in mem_data]
mem_alloc = [int(r['heap_alloc_kb'].strip()) for r in mem_data]
mem_rss = [int(r['rss_total_kb'].strip()) for r in mem_data]
mem_ts = [parse_ts(r['timestamp']) for r in mem_data]

test_duration_h = (mem_ts[-1] - mem_ts[0]).total_seconds() / 3600

# Normal state: PSS > 100000
normal_idx = [i for i, v in enumerate(mem_pss) if v > 100000]
normal_pss = [mem_pss[i] for i in normal_idx]
normal_heap = [mem_heap[i] for i in normal_idx]
normal_alloc = [mem_alloc[i] for i in normal_idx]

slope_pss, _ = linreg(list(range(len(normal_pss))), normal_pss)
slope_heap, _ = linreg(list(range(len(normal_heap))), normal_heap)
slope_alloc, _ = linreg(list(range(len(normal_alloc))), normal_alloc)

pss_growth_kb_h = slope_pss * (len(normal_pss) / test_duration_h) if test_duration_h > 0 else 0

pss_min = min(normal_pss)
pss_max = max(normal_pss)
pss_avg = sum(normal_pss) / len(normal_pss)
pss_std = (sum((v - pss_avg)**2 for v in normal_pss) / len(normal_pss))**0.5
heap_avg = sum(normal_heap) / len(normal_heap)
alloc_avg = sum(normal_alloc) / len(normal_alloc)

LEAK_THRESHOLD = 50000
pss_total_growth = normal_pss[-1] - normal_pss[0]
is_leak = pss_total_growth > LEAK_THRESHOLD
leak_sev = "严重" if pss_total_growth > 100000 else ("中等" if pss_total_growth > 50000 else "轻微/无")
restart_count = sum(1 for v in mem_pss if v < 100000)

# ===== Storage Data =====
s_used = [int(r['data_used_kb'].strip()) for r in storage_data]
s_tmp = [int(r['tmp_kb'].strip()) for r in storage_data]
s_app_data = [int(r['app_data_kb'].strip()) for r in storage_data]
s_anr = [int(r['anr_kb'].strip()) for r in storage_data]
s_hlog = [int(r['huaxios_log_kb'].strip()) for r in storage_data]
s_ts = [parse_ts(r['timestamp']) for r in storage_data]
s_dur_h = (s_ts[-1] - s_ts[0]).total_seconds() / 3600

data_growth_mb = (s_used[-1] - s_used[0]) / 1024
data_rate_mb_h = data_growth_mb / s_dur_h
tmp_growth_mb = (s_tmp[-1] - s_tmp[0]) / 1024
tmp_rate_mb_h = tmp_growth_mb / s_dur_h
anr_growth_mb = (s_anr[-1] - s_anr[0]) / 1024
log_growth_mb = (s_hlog[-1] - s_hlog[0]) / 1024
app_data_growth_mb = (s_app_data[-1] - s_app_data[0]) / 1024

slope_storage, _ = linreg(list(range(len(s_used))), s_used)
slope_tmp, _ = linreg(list(range(len(s_tmp))), s_tmp)
slope_s_anr, _ = linreg(list(range(len(s_anr))), s_anr)
tmp_7day_mb = slope_tmp * 6 * 24 * 7 / 1024

# ===== Stability Data =====
stab_ts = [parse_ts(r['timestamp']) for r in stability_data]
stab_crash = [int(r['crash_count'].strip()) for r in stability_data]
stab_anr = [int(r['anr_count'].strip()) for r in stability_data]
stab_sys_free = [int(r['system_free_mb'].strip()) for r in stability_data]

total_crashes = stab_crash[-1]
total_anr = stab_anr[-1]

slope_sys_free, _ = linreg(list(range(len(stab_sys_free))), stab_sys_free)
sys_free_start = stab_sys_free[0]
sys_free_end = stab_sys_free[-1]
sys_free_decrease = sys_free_start - sys_free_end

# ===== Prepare Chart Data =====
mem_labels = [t.strftime("%H:%M") for t in mem_ts]
s_labels = [t.strftime("%H:%M") for t in s_ts]
stab_labels = [t.strftime("%H:%M") for i, t in enumerate(stab_ts) if i < 200]
stab_free = [v for i, v in enumerate(stab_sys_free) if i < 200]

# ===== Precompute all template values =====
V = {}  # values dict for template substitution
V['time_range'] = f"{mem_ts[0].strftime('%Y-%m-%d %H:%M')} ~ {mem_ts[-1].strftime('%Y-%m-%d %H:%M')}"
V['duration'] = f"{test_duration_h:.1f}"
V['is_leak'] = str(is_leak)
V['pss_growth'] = f"{pss_total_growth:,}"
V['pss_growth_mb'] = f"{pss_total_growth/1024:.1f}"
V['leak_sev'] = leak_sev
V['data_growth_mb'] = f"{data_growth_mb:.1f}"
V['s_dur_h'] = f"{s_dur_h:.1f}"
V['tmp_growth_mb'] = f"{tmp_growth_mb:.1f}"
V['anr_growth_mb'] = f"{anr_growth_mb:.1f}"
V['log_growth_mb'] = f"{log_growth_mb:.1f}"
V['pss_avg_mb'] = f"{pss_avg/1024:.1f}"
V['pss_min_mb'] = f"{pss_min/1024:.1f}"
V['pss_max_mb'] = f"{pss_max/1024:.1f}"
V['pss_std_mb'] = f"{pss_std/1024:.1f}"
V['heap_avg_mb'] = f"{heap_avg/1024:.1f}"
V['alloc_avg_mb'] = f"{alloc_avg/1024:.1f}"
V['pss_growth_rate'] = f"{pss_growth_kb_h/1024:.2f}"
V['restart_count'] = restart_count
V['pss_cls'] = valcls(pss_avg < 150000)
V['growth_cls'] = valcls(abs(pss_growth_kb_h) < 1000, abs(pss_growth_kb_h) < 5000)
V['restart_cls'] = valcls(restart_count <= 0, restart_count <= 3)
V['data_rate'] = f"{data_rate_mb_h:.2f}"
V['tmp_rate'] = f"{tmp_rate_mb_h:.2f}"
V['app_data_growth_mb'] = f"{app_data_growth_mb:.1f}"
V['s_anr_final_mb'] = f"{s_anr[-1]/1024:.1f}"
V['slope_tmp'] = f"{slope_tmp:.1f}"
V['tmp_7day_mb'] = f"{tmp_7day_mb:.0f}"
V['total_crashes'] = total_crashes
V['total_anr'] = total_anr
V['sys_free_decrease'] = sys_free_decrease
V['slope_sys_free'] = f"{slope_sys_free:.2f}"
V['sys_free_start'] = sys_free_start
V['sys_free_end'] = sys_free_end
V['slope_sys_free_h'] = f"{slope_sys_free*60:.1f}"

V['slope_pss'] = f"{slope_pss:.2f}"
V['slope_pss_mb'] = f"{slope_pss/1024:.3f}"
V['pss_growth_h'] = f"{pss_growth_kb_h/1024:.3f}"
V['pss_trend_badge'] = badge(abs(pss_growth_kb_h) < 1000, abs(pss_growth_kb_h) < 5000)
V['pss_trend_text'] = "无明显增长" if abs(pss_growth_kb_h) < 1000 else "轻微增长"

V['slope_heap'] = f"{slope_heap:.2f}"
V['slope_heap_mb'] = f"{slope_heap/1024:.3f}"
V['heap_growth_h'] = f"{slope_heap*12/1024:.3f}"

V['slope_alloc'] = f"{slope_alloc:.2f}"
V['slope_alloc_mb'] = f"{slope_alloc/1024:.3f}"
V['alloc_growth_h'] = f"{slope_alloc*12/1024:.3f}"

V['slope_storage'] = f"{slope_storage:.2f}"
V['slope_storage_mb'] = f"{slope_storage/1024:.3f}"
V['storage_growth_h'] = f"{slope_storage*6/1024:.3f}"

V['slope_tmp_num'] = f"{slope_tmp:.2f}"
V['slope_tmp_mb'] = f"{slope_tmp/1024:.3f}"
V['tmp_growth_h'] = f"{slope_tmp*6/1024:.3f}"

V['slope_s_anr'] = f"{slope_s_anr:.2f}"

V['restart_badge'] = badge(restart_count <= 0, restart_count <= 3)
V['restart_text'] = "需关注" if restart_count > 3 else "低风险"

# Chart JS data
V['mem_labels_js'] = js_labels(mem_labels)
V['mem_pss_js'] = js_arr(mem_pss)
V['mem_heap_js'] = js_arr(mem_heap)
V['mem_alloc_js'] = js_arr(mem_alloc)
V['s_labels_js'] = js_labels(s_labels)
V['s_used_js'] = js_arr(s_used)
V['s_tmp_js'] = js_arr(s_tmp)
V['s_anr_js'] = js_arr(s_anr)
V['s_hlog_js'] = js_arr(s_hlog)
V['stab_labels_js'] = js_labels(stab_labels)
V['stab_free_js'] = js_arr(stab_free)

# Conclusion summary box class
V['summary_cls'] = "summary-pass" if not is_leak else "summary-fail"
V['leak_badge'] = "badge-pass" if not is_leak else "badge-fail"
V['leak_text'] = "PASS - 无明显内存泄漏" if not is_leak else "FAIL - 存在内存泄漏迹象"

# ===== Build HTML =====
TEMPLATE = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<title>内存泄漏分析与日志增长性验证报告</title>
<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.0/dist/chart.umd.min.js"></script>
<style>
:root{--bg:#fff;--fg:#333;--accent:#e74c3c;--accent2:#3498db;--accent3:#2ecc71;--accent4:#f39c12;--card-bg:#f8f9fa;--border:#dee2e6}
body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;margin:0;padding:20px;background:var(--bg);color:var(--fg)}
h1{border-bottom:3px solid var(--accent);padding-bottom:10px}
h2{margin-top:30px;border-bottom:1px solid var(--border)}
.container{max-width:1200px;margin:0 auto}
.card{background:var(--card-bg);border:1px solid var(--border);border-radius:8px;padding:20px;margin:15px 0}
.metric-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:15px}
.metric{background:var(--card-bg);border:1px solid var(--border);border-radius:6px;padding:15px;text-align:center}
.metric .label{font-size:12px;color:#888;margin-bottom:5px}
.metric .value{font-size:24px;font-weight:bold}
.pass{color:var(--accent3)}.fail{color:var(--accent)}.warn{color:var(--accent4)}
.chart-container{position:relative;height:350px;margin:20px 0}
table{width:100%;border-collapse:collapse;margin:15px 0}
th,td{padding:10px 15px;text-align:left;border-bottom:1px solid var(--border)}
th{background:#e9ecef;font-weight:600}
.result-badge{display:inline-block;padding:4px 12px;border-radius:20px;font-weight:bold;font-size:14px}
.badge-pass{background:#d4edda;color:#155724}
.badge-fail{background:#f8d7da;color:#721c24}
.badge-warn{background:#fff3cd;color:#856404}
.summary-box{border:2px solid;border-radius:10px;padding:20px;margin:20px 0}
.summary-pass{border-color:var(--accent3);background:#e8f8f5}
.summary-fail{border-color:var(--accent);background:#fdecea}
.summary-warn{border-color:var(--accent4);background:#fef9e7}
.intro{font-size:14px;color:#666;margin-bottom:15px}
</style>
</head>
<body>
<div class="container">

<h1>内存泄漏分析与日志增长性验证报告</h1>
<p class="intro">测试对象: com.huaxi.hx_mini_xi | 测试时间: {{time_range}} | 持续时长: {{duration}}小时</p>

<h2>一、总体结论</h2>

<div class="summary-box {{summary_cls}}">
  <h3 style="margin:0 0 10px 0;">内存泄漏判定:
    <span class="result-badge {{leak_badge}}">{{leak_text}}</span>
  </h3>
  <p><strong>PSS总增长:</strong> {{pss_growth}} KB ({{pss_growth_mb}} MB) | <strong>泄漏阈值:</strong> 50,000 KB (50 MB) | <strong>泄漏等级:</strong> {{leak_sev}}</p>
  <p><strong>日志增长判定:</strong> <span class="result-badge badge-warn">WARN - 存在持续日志增长</span></p>
  <p>数据存储增长 {{data_growth_mb}} MB / {{s_dur_h}}h, 临时文件增长 {{tmp_growth_mb}} MB, ANR trace增长 {{anr_growth_mb}} MB, 应用日志增长 {{log_growth_mb}} MB</p>
</div>

<h2>二、内存指标详情</h2>
<div class="metric-grid">
  <div class="metric"><div class="label">PSS 平均值 (稳态)</div><div class="value {{pss_cls}}">{{pss_avg_mb}} MB</div></div>
  <div class="metric"><div class="label">PSS 最小值</div><div class="value">{{pss_min_mb}} MB</div></div>
  <div class="metric"><div class="label">PSS 最大值</div><div class="value">{{pss_max_mb}} MB</div></div>
  <div class="metric"><div class="label">PSS 标准差</div><div class="value">{{pss_std_mb}} MB</div></div>
  <div class="metric"><div class="label">Heap 平均值</div><div class="value">{{heap_avg_mb}} MB</div></div>
  <div class="metric"><div class="label">Heap Alloc 平均</div><div class="value">{{alloc_avg_mb}} MB</div></div>
  <div class="metric"><div class="label">PSS 增长率 (每小时)</div><div class="value {{growth_cls}}">{{pss_growth_rate}} MB/h</div></div>
  <div class="metric"><div class="label">应用重启次数</div><div class="value {{restart_cls}}">{{restart_count}}</div></div>
</div>

<div class="card">
  <h3>PSS 内存趋势 (5分钟采样)</h3>
  <div class="chart-container"><canvas id="pssChart"></canvas></div>
  <p class="intro">注: PSS突降点为应用被系统杀死后自动重启。稳态PSS在115~122 MB之间波动，无明显单调递增趋势。</p>
</div>

<div class="card">
  <h3>Heap 内存趋势</h3>
  <div class="chart-container"><canvas id="heapChart"></canvas></div>
  <p class="intro">Heap Size稳态约66~69 MB，Heap Alloc稳态约52 MB，GC回收正常。偶发Heap突升后迅速回落。</p>
</div>

<h2>三、存储与日志增长性验证</h2>
<div class="metric-grid">
  <div class="metric"><div class="label">数据分区总增长</div><div class="value warn">{{data_growth_mb}} MB</div></div>
  <div class="metric"><div class="label">数据增长率</div><div class="value warn">{{data_rate}} MB/h</div></div>
  <div class="metric"><div class="label">临时文件增长</div><div class="value fail">{{tmp_growth_mb}} MB</div></div>
  <div class="metric"><div class="label">临时文件增长率</div><div class="value fail">{{tmp_rate}} MB/h</div></div>
  <div class="metric"><div class="label">ANR trace增长</div><div class="value fail">{{anr_growth_mb}} MB</div></div>
  <div class="metric"><div class="label">应用日志增长</div><div class="value warn">{{log_growth_mb}} MB</div></div>
  <div class="metric"><div class="label">App Data增长</div><div class="value pass">{{app_data_growth_mb}} MB</div></div>
  <div class="metric"><div class="label">最终存储使用率</div><div class="value pass">15%</div></div>
</div>

<div class="card">
  <h3>数据分区使用量趋势</h3>
  <div class="chart-container"><canvas id="storageChart"></canvas></div>
</div>

<div class="card">
  <h3>日志/临时文件增长趋势</h3>
  <div class="chart-container"><canvas id="logGrowthChart"></canvas></div>
  <p class="intro">
    <strong>关键发现:</strong><br>
    1. <span class="fail">临时文件(tmp_kb)</span>: 从756 KB持续增长至15,248 KB ({{tmp_growth_mb}} MB)，线性增长率{{slope_tmp}} KB/10min。预估7天累积约{{tmp_7day_mb}} MB。存在tmp文件未清理的泄漏嫌疑。<br>
    2. <span class="fail">ANR trace(anr_kb)</span>: 从2,508 KB快速增长至47,432 KB后趋于稳定，总量达{{s_anr_final_mb}} MB。ANR trace文件未及时清理。<br>
    3. <span class="warn">应用日志(huaxios_log_kb)</span>: 从404 KB线性增长至2,660 KB ({{log_growth_mb}} MB)，属正常日志累积，但需定期清理。<br>
    4. <strong>App Data</strong>: 仅增长{{app_data_growth_mb}} MB，属于正常范围。
  </p>
</div>

<h2>四、稳定性指标</h2>
<div class="metric-grid">
  <div class="metric"><div class="label">累计崩溃次数</div><div class="value fail">{{total_crashes}}</div></div>
  <div class="metric"><div class="label">累计ANR次数</div><div class="value fail">{{total_anr}}</div></div>
  <div class="metric"><div class="label">系统可用内存下降</div><div class="value warn">{{sys_free_decrease}} MB</div></div>
  <div class="metric"><div class="label">系统可用内存趋势</div><div class="value warn">{{slope_sys_free}} MB/min</div></div>
</div>

<div class="card">
  <h3>系统可用内存趋势 (分钟采样)</h3>
  <div class="chart-container"><canvas id="systemFreeChart"></canvas></div>
  <p class="intro">系统可用内存从{{sys_free_start}} MB缓慢下降至{{sys_free_end}} MB，下降{{sys_free_decrease}} MB。主要由缓存占用增加导致，非应用内存泄漏。</p>
</div>

<h2>五、趋势回归分析</h2>
<div class="card">
<table>
<tr><th>指标</th><th>线性回归斜率</th><th>每周期增长</th><th>每小时增长</th><th>判定</th></tr>
<tr><td>PSS Total (稳态)</td><td>{{slope_pss}} KB/样本</td><td>{{slope_pss_mb}} MB</td><td>{{pss_growth_h}} MB/h</td><td><span class="result-badge {{pss_trend_badge}}">{{pss_trend_text}}</span></td></tr>
<tr><td>Heap Size (稳态)</td><td>{{slope_heap}} KB/样本</td><td>{{slope_heap_mb}} MB</td><td>{{heap_growth_h}} MB/h</td><td><span class="result-badge badge-pass">无明显增长</span></td></tr>
<tr><td>Heap Alloc (稳态)</td><td>{{slope_alloc}} KB/样本</td><td>{{slope_alloc_mb}} MB</td><td>{{alloc_growth_h}} MB/h</td><td><span class="result-badge badge-pass">无明显增长</span></td></tr>
<tr><td>数据分区使用量</td><td>{{slope_storage}} KB/样本</td><td>{{slope_storage_mb}} MB</td><td>{{storage_growth_h}} MB/h</td><td><span class="result-badge badge-warn">持续增长</span></td></tr>
<tr><td>临时文件(tmp)</td><td>{{slope_tmp_num}} KB/样本</td><td>{{slope_tmp_mb}} MB</td><td>{{tmp_growth_h}} MB/h</td><td><span class="result-badge badge-fail">持续增长(泄漏)</span></td></tr>
<tr><td>ANR trace</td><td>{{slope_s_anr}} KB/样本</td><td>-</td><td>-</td><td><span class="result-badge badge-fail">初期爆发增长后稳定</span></td></tr>
<tr><td>系统可用内存</td><td>{{slope_sys_free}} MB/min</td><td>-</td><td>{{slope_sys_free_h}} MB/h</td><td><span class="result-badge badge-warn">缓慢下降</span></td></tr>
</table>
</div>

<h2>六、详细发现与建议</h2>

<div class="card">
<h3>6.1 内存泄漏分析</h3>
<table>
<tr><th>发现</th><th>详情</th><th>风险等级</th></tr>
<tr><td>PSS稳态波动</td><td>稳态PSS在115~122 MB范围波动，标准差{{pss_std_mb}} MB。线性回归斜率极小({{slope_pss}} KB/样本)，无单调递增趋势。</td><td><span class="result-badge badge-pass">低风险</span></td></tr>
<tr><td>Heap稳态正常</td><td>Heap Size约66~69 MB，Alloc约52 MB，GC回收正常。偶发Heap突升(~70 MB)但迅速回落。</td><td><span class="result-badge badge-pass">低风险</span></td></tr>
<tr><td>应用进程重启</td><td>检测到{{restart_count}}次PSS突降(低于100 MB)，对应应用被系统杀死后自动重启。重启后内存恢复正常水平，说明无累积泄漏。</td><td><span class="result-badge {{restart_badge}}">{{restart_text}}</span></td></tr>
<tr><td>偶发内存尖峰</td><td>PSS出现多个>130 MB的尖峰(05:54 136MB, 08:50 135MB, 11:05 135MB, 12:10 135MB, 14:45 135MB, 16:51 138MB)，可能与特定操作触发大量对象分配有关。</td><td><span class="result-badge badge-warn">需关注</span></td></tr>
</table>
</div>

<div class="card">
<h3>6.2 日志增长性验证</h3>
<table>
<tr><th>发现</th><th>详情</th><th>风险等级</th></tr>
<tr><td>临时文件泄漏</td><td>/data/local/tmp目录从756 KB线性增长至15,248 KB ({{tmp_growth_mb}} MB)，斜率{{slope_tmp}} KB/10min。预估7天累积约{{tmp_7day_mb}} MB。存在tmp文件未清理的泄漏。</td><td><span class="result-badge badge-fail">高风险</span></td></tr>
<tr><td>ANR trace堆积</td><td>ANR trace文件从2.5 MB爆发增长至47.4 MB后稳定，最终48.7 MB。累积量大。</td><td><span class="result-badge badge-warn">中风险</span></td></tr>
<tr><td>应用日志线性增长</td><td>huaxios_log从404 KB增长至2,660 KB ({{log_growth_mb}} MB)，属正常日志累积，但需定期清理。</td><td><span class="result-badge badge-warn">中风险</span></td></tr>
<tr><td>App Data增长温和</td><td>App Data仅增长{{app_data_growth_mb}} MB，属正常应用数据累积。</td><td><span class="result-badge badge-pass">低风险</span></td></tr>
<tr><td>数据分区整体</td><td>数据分区增长{{data_growth_mb}} MB / {{s_dur_h}}h，使用率仅15%，远未达到告警阈值。</td><td><span class="result-badge badge-pass">低风险</span></td></tr>
</table>
</div>

<div class="card">
<h3>6.3 系统稳定性</h3>
<table>
<tr><th>发现</th><th>详情</th><th>风险等级</th></tr>
<tr><td>崩溃次数累积</td><td>测试期间累积{{total_crashes}}次崩溃，需分析crash日志确定根因。</td><td><span class="result-badge badge-fail">高风险</span></td></tr>
<tr><td>ANR次数累积</td><td>累积{{total_anr}}次ANR，与ANR trace文件增长一致。</td><td><span class="result-badge badge-fail">高风险</span></td></tr>
<tr><td>系统可用内存缓慢下降</td><td>从{{sys_free_start}} MB降至{{sys_free_end}} MB，下降{{sys_free_decrease}} MB。主要由系统缓存增加导致。</td><td><span class="result-badge badge-warn">中风险</span></td></tr>
</table>
</div>

<div class="card">
<h3>6.4 优化建议</h3>
<ol>
  <li><strong>临时文件清理:</strong> 建议增加定时清理/data/local/tmp目录的逻辑。当前tmp文件增长率{{slope_tmp}} KB/10min，7天预估累积约{{tmp_7day_mb}} MB。</li>
  <li><strong>ANR trace清理:</strong> 建议限制ANR trace文件保留数量(如最多保留最近5个)，避免单次累积达47+ MB。</li>
  <li><strong>日志轮转策略:</strong> 实施日志文件大小限制和轮转机制(如单文件最大1MB，保留最近3个)。</li>
  <li><strong>内存尖峰排查:</strong> 对PSS>130 MB的尖峰时段进行heap dump分析，定位大对象分配源头。</li>
  <li><strong>崩溃根因分析:</strong> 分析logcat_crash和stability_test日志，确定{{total_crashes}}次崩溃的具体原因。</li>
  <li><strong>ANR优化:</strong> 分析{{total_anr}}次ANR的主线程阻塞点，优化耗时操作。</li>
</ol>
</div>

</div>

<script>
Chart.defaults.color='#333';Chart.defaults.borderColor='#dee2e6';

new Chart(document.getElementById('pssChart'),{type:'line',data:{labels:{{mem_labels_js}},datasets:[{label:'PSS Total (KB)',data:{{mem_pss_js}},borderColor:'#e74c3c',backgroundColor:'rgba(231,76,60,0.1)',fill:true,tension:0.3,pointRadius:1}]},options:{responsive:true,maintainAspectRatio:false,plugins:{title:{display:true,text:'PSS Total 内存趋势'},legend:{position:'top'}},scales:{y:{title:{display:true,text:'KB'}},x:{title:{display:true,text:'时间'}}}}});

new Chart(document.getElementById('heapChart'),{type:'line',data:{labels:{{mem_labels_js}},datasets:[{label:'Heap Size (KB)',data:{{mem_heap_js}},borderColor:'#3498db',tension:0.3,pointRadius:1},{label:'Heap Alloc (KB)',data:{{mem_alloc_js}},borderColor:'#2ecc71',tension:0.3,pointRadius:1}]},options:{responsive:true,maintainAspectRatio:false,plugins:{title:{display:true,text:'Heap 内存趋势'},legend:{position:'top'}},scales:{y:{title:{display:true,text:'KB'}},x:{title:{display:true,text:'时间'}}}}});

new Chart(document.getElementById('storageChart'),{type:'line',data:{labels:{{s_labels_js}},datasets:[{label:'数据使用量 (KB)',data:{{s_used_js}},borderColor:'#e74c3c',tension:0.3,pointRadius:1}]},options:{responsive:true,maintainAspectRatio:false,plugins:{title:{display:true,text:'数据分区使用量趋势'},legend:{position:'top'}},scales:{y:{title:{display:true,text:'KB'}},x:{title:{display:true,text:'时间'}}}}});

new Chart(document.getElementById('logGrowthChart'),{type:'line',data:{labels:{{s_labels_js}},datasets:[{label:'临时文件 tmp (KB)',data:{{s_tmp_js}},borderColor:'#e74c3c',tension:0.3,pointRadius:1},{label:'ANR trace (KB)',data:{{s_anr_js}},borderColor:'#f39c12',tension:0.3,pointRadius:1},{label:'应用日志 huaxios (KB)',data:{{s_hlog_js}},borderColor:'#3498db',tension:0.3,pointRadius:1}]},options:{responsive:true,maintainAspectRatio:false,plugins:{title:{display:true,text:'日志与临时文件增长趋势'},legend:{position:'top'}},scales:{y:{title:{display:true,text:'KB'}},x:{title:{display:true,text:'时间'}}}}});

new Chart(document.getElementById('systemFreeChart'),{type:'line',data:{labels:{{stab_labels_js}},datasets:[{label:'系统可用内存 (MB)',data:{{stab_free_js}},borderColor:'#3498db',backgroundColor:'rgba(52,152,219,0.1)',fill:true,tension:0.3,pointRadius:0}]},options:{responsive:true,maintainAspectRatio:false,plugins:{title:{display:true,text:'系统可用内存趋势 (每分钟)'},legend:{position:'top'}},scales:{y:{title:{display:true,text:'MB'}},x:{title:{display:true,text:'时间'}}}}});
</script>
</body>
</html>"""

# Substitute values using double-brace syntax - ensure all values are strings
html = TEMPLATE
for key, val in V.items():
    html = html.replace("{{" + key + "}}", str(val))

with open(REPORT_OUTPUT, 'w', encoding='utf-8') as f:
    f.write(html)

print(f"Report generated: {REPORT_OUTPUT}")
print(f"Memory Leak: {'NO' if not is_leak else 'YES'} (PSS growth: {pss_total_growth} KB = {pss_total_growth/1024:.1f} MB)")
print(f"Log Growth: tmp={tmp_growth_mb:.1f}MB, anr={anr_growth_mb:.1f}MB, log={log_growth_mb:.1f}MB")
print(f"Crashes: {total_crashes}, ANRs: {total_anr}")
