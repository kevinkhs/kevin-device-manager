#!/system/bin/sh
# ============================================================
# Test 1: Memory Performance - 24h Memory Growth Test
# Verify memory leak over 24h of APP running
# Priority: P0
# ============================================================

PKG="com.huaxi.hx_mini_xi"
LOG_DIR="/data/local/tmp/hys"
LOG_FILE="$LOG_DIR/mem_growth_test.log"
SUMMARY_FILE="$LOG_DIR/mem_growth_summary.log"
DURATION_HOURS=24
SAMPLE_INTERVAL=300  # 5 minutes

# Create log directory
mkdir -p "$LOG_DIR"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] ===== Memory Growth Test Starting =====" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Package: $PKG" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Duration: ${DURATION_HOURS}h" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Sample interval: ${SAMPLE_INTERVAL}s" | tee -a $LOG_FILE

# Ensure app is running
monkey -p $PKG -c android.intent.category.LAUNCHER 1 2>&1 >> $LOG_FILE
sleep 5

# Record baseline
echo "[$(date '+%Y-%m-%d %H:%M:%S')] === Baseline Memory ===" | tee -a $LOG_FILE
dumpsys meminfo $PKG | head -40 >> $LOG_FILE

BASELINE_PSS=$(dumpsys meminfo $PKG | grep -m1 "^        TOTAL" | awk '{print $2}')
BASELINE_HEAP=$(dumpsys meminfo $PKG | grep -m1 "^        TOTAL" | awk '{print $7}')
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Baseline PSS Total: $BASELINE_PSS KB" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Baseline Heap Size: $BASELINE_HEAP KB" | tee -a $LOG_FILE

# Write header to summary (only on first run, preserve data across restarts)
if [ ! -f "$SUMMARY_FILE" ]; then
    echo "timestamp,pss_total_kb,heap_size_kb,heap_alloc_kb,heap_free_kb,rss_total_kb" > $SUMMARY_FILE
fi

# Sampling loop
TOTAL_SECONDS=$((DURATION_HOURS * 3600))
elapsed=0
sample_count=0

while [ $elapsed -lt $TOTAL_SECONDS ]; do
    ts=$(date '+%Y-%m-%d %H:%M:%S')

    # Check if app is still alive
    pid=$(pidof $PKG)
    if [ -z "$pid" ]; then
        echo "[$ts] FATAL: App process died! Restarting..." | tee -a $LOG_FILE
        monkey -p $PKG -c android.intent.category.LAUNCHER 1 2>&1 >> $LOG_FILE
        sleep 10
        pid=$(pidof $PKG)
        if [ -z "$pid" ]; then
            echo "[$ts] FATAL: App cannot be restarted! Test failed." | tee -a $LOG_FILE
            break
        fi
    fi

    # Collect memory metrics (TOTAL line: $2=Pss $3=Dirty $4=Clean $5=Swap $6=Rss $7=HeapSize $8=HeapAlloc $9=HeapFree)
    MEMINFO_TOTAL=$(dumpsys meminfo $PKG | grep -m1 "^        TOTAL")
    PSS_TOTAL=$(echo "$MEMINFO_TOTAL" | awk '{print $2}')
    HEAP_SIZE=$(echo "$MEMINFO_TOTAL" | awk '{print $7}')
    HEAP_ALLOC=$(echo "$MEMINFO_TOTAL" | awk '{print $8}')
    HEAP_FREE=$(echo "$MEMINFO_TOTAL" | awk '{print $9}')
    RSS_TOTAL=$(echo "$MEMINFO_TOTAL" | awk '{print $6}')

    # Handle empty values
    [ -z "$PSS_TOTAL" ] && PSS_TOTAL=0
    [ -z "$HEAP_SIZE" ] && HEAP_SIZE=0
    [ -z "$HEAP_ALLOC" ] && HEAP_ALLOC=0
    [ -z "$HEAP_FREE" ] && HEAP_FREE=0
    [ -z "$RSS_TOTAL" ] && RSS_TOTAL=0

    echo "[$ts] Sample #$((sample_count + 1)): PSS=$PSS_TOTAL KB, Heap=$HEAP_SIZE KB, Alloc=$HEAP_ALLOC KB" | tee -a $LOG_FILE
    echo "$ts,$PSS_TOTAL,$HEAP_SIZE,$HEAP_ALLOC,$HEAP_FREE,$RSS_TOTAL" >> $SUMMARY_FILE

    sample_count=$((sample_count + 1))
    elapsed=$((elapsed + SAMPLE_INTERVAL))
    sleep $SAMPLE_INTERVAL
done

# Final analysis
echo "" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] ===== Memory Growth Test Completed =====" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Total samples: $sample_count" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Baseline PSS: $BASELINE_PSS KB" | tee -a $LOG_FILE

FINAL_PSS=$(dumpsys meminfo $PKG | grep -m1 "^        TOTAL" | awk '{print $2}')
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Final PSS: $FINAL_PSS KB" | tee -a $LOG_FILE

if [ -n "$BASELINE_PSS" ] && [ -n "$FINAL_PSS" ]; then
    GROWTH=$((FINAL_PSS - BASELINE_PSS))
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] Memory growth: $GROWTH KB" | tee -a $LOG_FILE
    # If growth exceeds 50MB (50000KB), flag as potential leak
    if [ $GROWTH -gt 50000 ]; then
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] RESULT: FAIL - Memory growth exceeds 50MB threshold" | tee -a $LOG_FILE
    else
        echo "[$(date '+%Y-%m-%d %H:%M:%S')] RESULT: PASS - No significant memory leak detected" | tee -a $LOG_FILE
    fi
fi

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Logs saved to: $LOG_FILE and $SUMMARY_FILE" | tee -a $LOG_FILE
