#!/system/bin/sh
# ============================================================
# Master Test Deployment Script
# Creates hys directory, pushes all test scripts, and
# provides start/stop/status control
# ============================================================

ADB="/d/platform-tools/platform-tools/adb.exe"
DEVICE_NAME="${1:-116}"
DEVICE_LOG_DIR="/data/local/tmp/hys"
SCRIPT_DIR="/c/work/hardware/hys_dashboard/hysyun/${DEVICE_NAME}"
COMMON_DIR="/c/work/hardware/hys_dashboard/hysyun/common"

# Resolve device IP from devices.json
DEVICE_IP=$(grep "\"$DEVICE_NAME\"" "$COMMON_DIR/../devices.json" 2>/dev/null | sed 's/.*: "\(.*\)".*/\1/')
if [ -z "$DEVICE_IP" ]; then
    echo "Error: Device '$DEVICE_NAME' not found in devices.json"
    exit 1
fi

echo "==========================================="
echo "  HYS Test Deployment Script"
echo "  Device: $DEVICE_NAME ($DEVICE_IP)"
echo "==========================================="
echo ""

# Step 1: Connect
echo "[1] Connecting to device..."
$ADB connect "$DEVICE_IP"

# Step 2: Create hys directory on device
echo "[2] Creating hys directory on device..."
$ADB -s "$DEVICE_IP" shell "mkdir -p $DEVICE_LOG_DIR"
$ADB -s "$DEVICE_IP" shell "chmod 777 $DEVICE_LOG_DIR"
echo "  Done: $DEVICE_LOG_DIR created"

# Step 3: Push test scripts from per-device folder
echo "[3] Pushing test scripts for .$DEVICE_NAME..."
pushed=0
for script in "$SCRIPT_DIR"/*_test.sh; do
    script_name=$(basename "$script")
    if [ -f "$script" ]; then
        $ADB -s "$DEVICE_IP" push "$script" "$DEVICE_LOG_DIR/$script_name"
        $ADB -s "$DEVICE_IP" shell "chmod 755 $DEVICE_LOG_DIR/$script_name"
        echo "  Pushed: $script_name"
        pushed=$((pushed + 1))
    fi
done

# Also push autostart.sh from common
if [ -f "$COMMON_DIR/autostart.sh" ]; then
    $ADB -s "$DEVICE_IP" push "$COMMON_DIR/autostart.sh" "$DEVICE_LOG_DIR/autostart.sh"
    $ADB -s "$DEVICE_IP" shell "chmod 755 $DEVICE_LOG_DIR/autostart.sh"
    echo "  Pushed: autostart.sh (common)"
fi

# Step 3: Verify
echo "[3] Verifying deployment..."
$ADB shell "ls -la $DEVICE_LOG_DIR/"

echo ""
echo "==========================================="
echo "  Deployment Complete!"
echo "==========================================="
echo ""
echo "Test scripts available on device:"
i=1
for script in "$SCRIPT_DIR"/*_test.sh; do
    script_name=$(basename "$script")
    echo "  $i. $script_name"
    i=$((i + 1))
done
echo ""
echo "To start a test (example):"
echo "  adb shell sh /data/local/tmp/hys/mem_growth_test.sh &"
echo ""
echo "To check test status:"
echo "  adb shell ls /data/local/tmp/hys/"
echo ""
echo "To pull logs after test:"
echo "  sh pull_hys_logs.sh"
