#!/bin/bash
# ============================================================
# HYS Log Collection Script - Pull test logs from device
# Run this after test completion to download all logs
# Usage: sh pull_hys_logs.sh [116|122]
# ============================================================
set -euo pipefail

ADB="/d/platform-tools/platform-tools/adb.exe"
DEVICE_LOG_DIR="/data/local/tmp/hys"

# ── Preflight ──────────────────────────────────────────────
if [ ! -f "$ADB" ]; then
    echo "Error: ADB not found at '$ADB'"
    echo "Check your platform-tools path."
    exit 1
fi

# ── Target device selection ────────────────────────────────
TARGET="${1:-116}"
case "$TARGET" in
    122) DEVICE="192.168.0.122:5566" ;;
    116) DEVICE="192.168.0.116:5566" ;;
    *)
        echo "Error: Unknown target '$TARGET'. Use 116 or 122."
        exit 1
        ;;
esac

LOCAL_DIR="C:/work/hardware/hys_logs_${TARGET}_$(date +%Y%m%d_%H%M%S)"

echo "==========================================="
echo "  HYS Log Collection Script"
echo "  Target device: $DEVICE"
echo "  Local  dir   : $LOCAL_DIR"
echo "==========================================="
echo ""

# ── Step 1: Connect ───────────────────────────────────────
echo "[1/6] Connecting to device..."
if ! $ADB -s "$DEVICE" connect "$DEVICE" 2>&1; then
    echo "Error: Failed to connect to $DEVICE"
    exit 1
fi

echo "Connected devices:"
$ADB devices -l
echo ""

# Verify the target device is actually listed
if ! $ADB devices | grep -q "$DEVICE"; then
    echo "Error: Device $DEVICE not found in adb device list."
    exit 1
fi

# ── Step 2: Create local directory ─────────────────────────
echo "[2/6] Creating local directory..."
mkdir -p "$LOCAL_DIR"

# ── Step 3: Pull HYS logs ──────────────────────────────────
echo "[3/6] Pulling hys test logs from device..."
if ! $ADB -s "$DEVICE" pull "$DEVICE_LOG_DIR" "$LOCAL_DIR"; then
    echo "Warning: Failed to pull $DEVICE_LOG_DIR (may not exist yet)"
fi

# ── Step 4: Pull system logs ──────────────────────────────
echo "[4/6] Pulling system logs..."

echo "  → logcat..."
$ADB -s "$DEVICE" shell "logcat -d" > "$LOCAL_DIR/logcat_final.log" 2>/dev/null || \
    echo "  (skipped: logcat failed)"

for log in huaxios_service.log reboot_test.log network_guard.log; do
    echo "  → $log..."
    $ADB -s "$DEVICE" pull "/data/local/tmp/$log" "$LOCAL_DIR/" 2>/dev/null || \
        echo "  (skipped: $log not found)"
done

# ── Step 5: System state snapshot ──────────────────────────
echo "[5/6] Collecting final system state..."

SNAP="$LOCAL_DIR/system_state_final.txt"
{
    echo "=== Final System State ==="
    echo "Date: $(date)"
    echo "Device: $DEVICE"
    echo ""
    echo "--- Uptime ---"
    $ADB -s "$DEVICE" shell "uptime" 2>/dev/null || echo "(n/a)"
    echo ""
    echo "--- Memory ---"
    $ADB -s "$DEVICE" shell "cat /proc/meminfo 2>/dev/null | head -5" || echo "(n/a)"
    echo ""
    echo "--- Battery ---"
    $ADB -s "$DEVICE" shell "dumpsys battery" 2>/dev/null | head -30 || echo "(n/a)"
    echo ""
    echo "--- Storage ---"
    $ADB -s "$DEVICE" shell "df -h /data" 2>/dev/null || echo "(n/a)"
    echo ""
    echo "--- Huaxi Processes ---"
    $ADB -s "$DEVICE" shell "ps -A 2>/dev/null | grep -i huaxi" || echo "(none)"
} > "$SNAP"

# ── Step 6: Summarize results ──────────────────────────────
echo "[6/6] Listing pulled files..."
echo ""
echo "  Top-level:"
ls -lh "$LOCAL_DIR/" 2>/dev/null || echo "  (empty)"
echo ""
echo "  hys/:"
ls -lh "$LOCAL_DIR/hys/" 2>/dev/null || echo "  (no hys dir)"
echo ""
echo "  hys/wn/:"
ls -lh "$LOCAL_DIR/hys/wn/" 2>/dev/null || echo "  (no wn dir)"

# ── Done ───────────────────────────────────────────────────
echo ""
echo "==========================================="
echo "  Log Collection Complete!"
echo "==========================================="
echo "Logs saved to: $LOCAL_DIR"
echo ""
echo "Key summary files to check:"
echo "  hys/mem_growth_summary.log       — 内存增长"
echo "  hys/stability_summary.log        — 稳定性"
echo "  hys/storage_growth_summary.log   — 存储增长"
echo "  hys/wn/weak_network_result.txt   — 弱网测试结果"
echo "  hys/wn/weak_network_summary.csv  — 弱网汇总CSV"
echo "  hys/wn/weak_network_test.log     — 弱网详细日志"
echo "  system_state_final.txt           — 设备终态快照"
