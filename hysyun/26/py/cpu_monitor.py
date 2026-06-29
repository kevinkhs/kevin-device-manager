#!/usr/bin/env python3
# ============================================================
# CPU Monitor Test — 检测设备 CPU 使用情况
# 用法: python cpu_monitor.py <device_ip>
# 示例: python cpu_monitor.py 192.168.0.26:5566
# ============================================================

import subprocess
import sys
import os
import time
from datetime import datetime

# ADB path: 优先使用命令行参数传入的完整路径，否则 fallback 到 PATH 中的 'adb'
if len(sys.argv) >= 3 and sys.argv[2]:
    ADB = sys.argv[2]
else:
    ADB = "adb"

# ═══════════════════════════════════════════════════════════════
# Windows: 多层窗口抑制，确保子进程绝对不会弹出终端
# ═══════════════════════════════════════════════════════════════
_CREATE_NO_WINDOW = 0x08000000  # 防止系统为新进程分配控制台
_STARTF_USESHOWWINDOW = 0x00000001  # 使用 wShowWindow 成员
_SW_HIDE = 0  # 隐藏窗口

def _subprocess_kwargs():
    """返回 Windows 上抑制终端窗口的 subprocess 参数"""
    if sys.platform != "win32":
        return {}
    kwargs = {"creationflags": _CREATE_NO_WINDOW}
    # STARTUPINFO + SW_HIDE: 第二层防护，显式告知 Windows 不显示窗口
    try:
        startupinfo = subprocess.STARTUPINFO()
        startupinfo.dwFlags |= _STARTF_USESHOWWINDOW
        startupinfo.wShowWindow = _SW_HIDE
        kwargs["startupinfo"] = startupinfo
    except Exception:
        pass
    return kwargs

def ts():
    return datetime.now().strftime("%Y-%m-%d %H:%M:%S")

def adb(device_ip, cmd, timeout=15):
    """在指定设备上执行 adb shell 命令（无声窗口）"""
    result = subprocess.run(
        [ADB, "-s", device_ip, "shell", cmd],
        capture_output=True, text=True, timeout=timeout,
        **_subprocess_kwargs()
    )
    if result.returncode != 0 and result.stderr:
        raise RuntimeError(result.stderr.strip())
    return result.stdout.strip()

def get_cpu_info(device_ip):
    """获取 CPU 核心数和架构"""
    cores = adb(device_ip, "cat /proc/cpuinfo | grep processor | wc -l")
    arch = adb(device_ip, "getprop ro.product.cpu.abi")
    return int(cores), arch

def get_cpu_usage(device_ip):
    """获取整体 CPU 使用率（通过 top 采样）"""
    out = adb(device_ip, "top -bn1 | head -5")
    # 解析 top 输出第一行获取 CPU 使用率
    # 格式: Tasks: 123 total, 1 running, 122 sleeping
    #       Mem: ...
    #       CPU: 12% usr 5% sys 0% nic 80% idle 2% iowait
    lines = out.split("\n")
    cpu_line = ""
    for line in lines:
        if "cpu" in line.lower() or "CPU" in line:
            cpu_line = line
            break
    return cpu_line if cpu_line else out

def get_top_processes(device_ip, count=10):
    """获取 CPU 占用最高的进程"""
    out = adb(device_ip, f"top -bn1 -o %CPU | head -{count + 5}")
    return out

def get_load_avg(device_ip):
    """获取系统负载"""
    try:
        out = adb(device_ip, "cat /proc/loadavg")
        return out
    except:
        return "N/A"

def get_thermal(device_ip):
    """获取 CPU 温度"""
    try:
        temp = adb(device_ip, "cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null")
        if temp:
            return f"{int(temp) / 1000:.1f}°C"
    except:
        pass
    return "N/A"

def get_freq(device_ip):
    """获取 CPU 当前频率"""
    freqs = []
    for i in range(8):  # 最多 8 核
        try:
            freq = adb(device_ip, f"cat /sys/devices/system/cpu/cpu{i}/cpufreq/scaling_cur_freq 2>/dev/null")
            if freq and freq.isdigit():
                freqs.append(f"cpu{i}:{int(freq)//1000}MHz")
        except:
            break
    return " ".join(freqs) if freqs else "N/A"

def main():
    if len(sys.argv) < 2:
        print("用法: python cpu_monitor.py <device_ip>")
        print("示例: python cpu_monitor.py 192.168.0.26:5566")
        sys.exit(1)

    device_ip = sys.argv[1]
    sample_interval = 10  # 采样间隔（秒）

    print(f"[{ts()}] ===== CPU Monitor Starting =====")
    print(f"[{ts()}] Device: {device_ip}")
    print(f"[{ts()}] Sample interval: {sample_interval}s")

    # 设备信息
    try:
        cores, arch = get_cpu_info(device_ip)
        print(f"[{ts()}] CPU: {cores} cores, arch: {arch}")
    except Exception as e:
        print(f"[{ts()}] ERROR: Cannot connect to device — {e}")
        print(f"[{ts()}] 请确认: 1) 设备已连接 2) adb 在 PATH 中 3) IP 正确")
        sys.exit(1)

    print(f"[{ts()}] {'='*60}")
    print(f"{'时间':<22} {'CPU使用率':<50} {'温度':<10} {'负载'}")
    print(f"[{ts()}] {'='*60}")

    sample_count = 0
    try:
        while True:
            sample_count += 1
            now = ts()

            cpu_usage = get_cpu_usage(device_ip).strip().replace("\n", " | ")
            temp = get_thermal(device_ip)
            load = get_load_avg(device_ip)

            print(f"[{now}] Sample #{sample_count}")
            print(f"[{now}]   CPU: {cpu_usage}")
            print(f"[{now}]   Temp: {temp}  |  Load: {load}")
            print(f"[{now}]   Freq: {get_freq(device_ip)}")

            # 每 5 次采样打印 top 进程
            if sample_count % 5 == 0:
                print(f"[{now}]   --- Top CPU Processes ---")
                top = get_top_processes(device_ip, 8)
                for line in top.split("\n"):
                    print(f"[{now}]   {line}")
                print(f"[{now}]   -------------------------")

            print()

            time.sleep(sample_interval)
    except KeyboardInterrupt:
        print(f"[{ts()}] ===== CPU Monitor Stopped ({sample_count} samples) =====")

if __name__ == "__main__":
    main()
