#!/system/bin/sh
# ============================================================
# Test 2: Stability - 24h Stability Test
# Verify long-term running capability, check for crashes/ANR
# Priority: P0
# ============================================================

PKG="com.huaxi.hx_mini_xi"
LOG_DIR="/data/local/tmp/hys"
LOG_FILE="$LOG_DIR/stability_test.log"
SUMMARY_FILE="$LOG_DIR/stability_summary.log"
DURATION_HOURS=24
SAMPLE_INTERVAL=60  # 1 minute

# Create log directory
mkdir -p "$LOG_DIR"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] ===== Stability Test Starting =====" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Package: $PKG" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Duration: ${DURATION_HOURS}h" | tee -a $LOG_FILE

# Ensure app is running
monkey -p $PKG -c android.intent.category.LAUNCHER 1 2>&1 >> $LOG_FILE
sleep 3

# Clear logcat buffer for clean monitoring
logcat -c

# Start background logcat monitor for crashes
logcat -v time "AndroidRuntime:E *:S" > "$LOG_DIR/logcat_crash.log" &
CRASH_LOGCAT_PID=$!
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Crash logcat monitor PID: $CRASH_LOGCAT_PID" | tee -a $LOG_FILE

logcat -v time "ActivityManager:I *:S" > "$LOG_DIR/logcat_am.log" &
AM_LOGCAT_PID=$!
echo "[$(date '+%Y-%m-%d %H:%M:%S')] AM logcat monitor PID: $AM_LOGCAT_PID" | tee -a $LOG_FILE

logcat -v time "HuaxiOSService:D HuaxiHAL:I *:S" > "$LOG_DIR/logcat_huaxi.log" &
HUAXI_LOGCAT_PID=$!
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Huaxi logcat monitor PID: $HUAXI_LOGCAT_PID" | tee -a $LOG_FILE

# Write summary header (only on first run, preserve data across restarts)
if [ ! -f "$SUMMARY_FILE" ]; then
    echo "timestamp,uptime_s,app_alive,crash_count,anr_count,pss_kb,cpu_pct,system_free_mb" > $SUMMARY_FILE
fi

# Initialize counters
total_crashes=0
total_anr=0
restart_count=0

# Sampling loop
TOTAL_SECONDS=$((DURATION_HOURS * 3600))
elapsed=0
sample_count=0

while [ $elapsed -lt $TOTAL_SECONDS ]; do
    ts=$(date '+%Y-%m-%d %H:%M:%S')

    # Check app process
    pid=$(pidof $PKG)
    app_alive=1
    if [ -z "$pid" ]; then
        app_alive=0
        total_crashes=$((total_crashes + 1))
        restart_count=$((restart_count + 1))
        echo "[$ts] WARNING: App crashed! Restarting (restart #$restart_count)..." | tee -a $LOG_FILE
        monkey -p $PKG -c android.intent.category.LAUNCHER 1 2>&1 >> $LOG_FILE
        sleep 10
        pid=$(pidof $PKG)
        if [ -z "$pid" ]; then
            echo "[$ts] FATAL: App cannot be restarted!" | tee -a $LOG_FILE
            app_alive=0
        else
            app_alive=1
            echo "[$ts] App restarted successfully, new PID: $pid" | tee -a $LOG_FILE
        fi
    fi

    # Get uptime
    uptime_s=$(cat /proc/uptime | awk '{print int($1)}')

    # Check for ANR
    anr_count=$(ls /data/anr/ 2>/dev/null | wc -l)
    if [ $anr_count -gt 0 ]; then
        total_anr=$((total_anr + anr_count))
        echo "[$ts] ANR detected! ANR files: $anr_count" | tee -a $LOG_FILE
    fi

    # Memory snapshot
    pss_kb=$(dumpsys meminfo $PKG 2>/dev/null | grep -m1 "^        TOTAL" | awk '{print $2}')
    [ -z "$pss_kb" ] && pss_kb=0

    # CPU usage
    cpu_pct=$(top -bn1 -p $pid 2>/dev/null | grep $pid | awk '{print $9}')
    [ -z "$cpu_pct" ] && cpu_pct=0

    # Free memory
    system_free_mb=$(cat /proc/meminfo | grep MemAvailable | awk '{printf "%.0f", $2/1024}')
    [ -z "$system_free_mb" ] && system_free_mb=0

    echo "[$ts] Sample #$((sample_count + 1)): alive=$app_alive, uptime=$uptime_s, PSS=$pss_kb, crashes=$total_crashes, ANR=$total_anr" | tee -a $LOG_FILE
    echo "$ts,$uptime_s,$app_alive,$total_crashes,$total_anr,$pss_kb,$cpu_pct,$system_free_mb" >> $SUMMARY_FILE

    sample_count=$((sample_count + 1))
    elapsed=$((elapsed + SAMPLE_INTERVAL))
    sleep $SAMPLE_INTERVAL
done

# Stop background monitors
kill $CRASH_LOGCAT_PID 2>/dev/null
kill $AM_LOGCAT_PID 2>/dev/null
kill $HUAXI_LOGCAT_PID 2>/dev/null

# Final summary
echo "" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] ===== Stability Test Completed =====" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Total samples: $sample_count" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Total crashes: $total_crashes" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Total ANR events: $total_anr" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] App restarts: $restart_count" | tee -a $LOG_FILE

if [ $total_crashes -eq 0 ] && [ $total_anr -eq 0 ]; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] RESULT: PASS - Zero crash, zero ANR in 24h" | tee -a $LOG_FILE
else
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] RESULT: FAIL - $total_crashes crashes, $total_anr ANR in 24h" | tee -a $LOG_FILE
fi

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Logs saved to: $LOG_DIR/stability_*" | tee -a $LOG_FILE
