#!/system/bin/sh
# ============================================================
# HYS Test Auto-Start Daemon
# Runs as a persistent init service (NOT oneshot)
# Stays alive as supervisor so init won't kill child processes
# ============================================================

LOG_DIR="/data/local/tmp/hys"
AUTOSTART_LOG="$LOG_DIR/autostart.log"

# Wait for boot to fully complete (system services + app ready)
echo "[$(date '+%Y-%m-%d %H:%M:%S')] autostart.sh triggered" >> $AUTOSTART_LOG

# Wait for boot_completed property
BOOT_DONE=$(getprop sys.boot_completed)
while [ "$BOOT_DONE" != "1" ]; do
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Waiting for boot_completed..." >> $AUTOSTART_LOG
    sleep 5
    BOOT_DONE=$(getprop sys.boot_completed)
done
echo "[$(date '+%Y-%m-%d %H:%M:%S')] boot_completed=1, system ready" >> $AUTOSTART_LOG

# Additional wait for app stack to stabilize
sleep 30
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Starting test suite after 30s settle" >> $AUTOSTART_LOG

# Check if tests are already running (avoid double-start after manual launch)
ALREADY_RUNNING=$(pidof -s mem_growth_test.sh 2>/dev/null)
if [ -n "$ALREADY_RUNNING" ]; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Tests already running (PID=$ALREADY_RUNNING), skipping launch" >> $AUTOSTART_LOG
else
    # --- Check skip_from.txt for breakpoint resume control ---
    SKIP_FILE="$LOG_DIR/skip_from.txt"
    if [ -f "$SKIP_FILE" ]; then
        SKIP_CONTENT=$(cat "$SKIP_FILE" | tr -d '\n' | tr -d ' ')
        if [ "$SKIP_CONTENT" = "ALL" ] || [ "$SKIP_CONTENT" = "DONE" ]; then
            echo "[$(date '+%Y-%m-%d %H:%M:%S')] skip_from.txt=$SKIP_CONTENT, skipping all tests" >> $AUTOSTART_LOG
        fi
    fi

    if [ ! -f "$SKIP_FILE" ] || [ "$(cat "$SKIP_FILE" | tr -d '\n' | tr -d ' ')" != "ALL" ] && [ "$(cat "$SKIP_FILE" | tr -d '\n' | tr -d ' ')" != "DONE" ]; then
        # --- Launch each test in background ---
        # As persistent service children, won't be killed by init

        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Starting mem_growth_test.sh" >> $AUTOSTART_LOG
        sh $LOG_DIR/mem_growth_test.sh >> $AUTOSTART_LOG 2>&1 &

        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Starting stability_test.sh" >> $AUTOSTART_LOG
        sh $LOG_DIR/stability_test.sh >> $AUTOSTART_LOG 2>&1 &

        echo "[$(date '+%Y-%m-%d %H:%M:%S')] Starting storage_growth_test.sh" >> $AUTOSTART_LOG
        sh $LOG_DIR/storage_growth_test.sh >> $AUTOSTART_LOG 2>&1 &

        echo "[$(date '+%Y-%m-%d %H:%M:%S')] All tests launched. PIDs:" >> $AUTOSTART_LOG
        ps -ef | grep "$LOG_DIR" | grep -v grep >> $AUTOSTART_LOG 2>&1
    fi
fi

# --- Supervisor loop: stay alive as persistent daemon ---
# This prevents init from killing the process group when service exits
# Periodically check test health and log status
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Entering supervisor loop (daemon mode)" >> $AUTOSTART_LOG

while true; do
    sleep 600  # Check every 10 minutes
    ALIVE=$(ps -ef | grep 'mem_growth_test.sh' | grep -v grep | wc -l)
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Supervisor heartbeat: test processes=$ALIVE" >> $AUTOSTART_LOG
done
