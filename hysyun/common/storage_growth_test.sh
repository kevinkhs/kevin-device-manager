#!/system/bin/sh
# ============================================================
# Test 3: Storage Performance - Log Growth Performance Test
# Verify log mechanism, check storage growth over 24h
# Priority: P2
# ============================================================

LOG_DIR="/data/local/tmp/hys"
LOG_FILE="$LOG_DIR/storage_growth_test.log"
SUMMARY_FILE="$LOG_DIR/storage_growth_summary.log"
DURATION_HOURS=24
SAMPLE_INTERVAL=600  # 10 minutes

# Create log directory
mkdir -p "$LOG_DIR"

echo "[$(date '+%Y-%m-%d %H:%M:%S')] ===== Storage Growth Test Starting =====" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Duration: ${DURATION_HOURS}h" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Sample interval: ${SAMPLE_INTERVAL}s" | tee -a $LOG_FILE

# Paths to monitor
MONITOR_PATHS="/data/local/tmp /data/data/com.huaxi.hx_mini_xi /data/data/com.huaxi.factory.test /sdcard /data/tombstones /data/anr /data/local/tmp/huaxios_service.log /data/local/tmp/huaxios"

# Record baseline sizes
echo "[$(date '+%Y-%m-%d %H:%M:%S')] === Baseline Storage ===" | tee -a $LOG_FILE
for path in $MONITOR_PATHS; do
    size=$(du -sk "$path" 2>/dev/null | awk '{print $1}')
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] $path: $size KB" | tee -a $LOG_FILE
done

# Overall data partition usage
DATA_TOTAL=$(df /data | tail -1 | awk '{print $2}')
DATA_USED=$(df /data | tail -1 | awk '{print $3}')
DATA_AVAIL=$(df /data | tail -1 | awk '{print $4}')
echo "[$(date '+%Y-%m-%d %H:%M:%S')] /data partition: Total=$DATA_TOTAL Used=$DATA_USED Available=$DATA_AVAIL" | tee -a $LOG_FILE

# Write summary header (only on first run, preserve data across restarts)
if [ ! -f "$SUMMARY_FILE" ]; then
    echo "timestamp,data_used_kb,data_avail_kb,tmp_kb,app_data_kb,sdcard_kb,tombstones_kb,anr_kb,huaxios_log_kb,huaxios_dir_kb" > $SUMMARY_FILE
fi

# Sampling loop
TOTAL_SECONDS=$((DURATION_HOURS * 3600))
elapsed=0
sample_count=0

while [ $elapsed -lt $TOTAL_SECONDS ]; do
    ts=$(date '+%Y-%m-%d %H:%M:%S')

    # Data partition
    data_used=$(df /data | tail -1 | awk '{print $3}')
    data_avail=$(df /data | tail -1 | awk '{print $4}')

    # Individual paths
    tmp_kb=$(du -sk /data/local/tmp 2>/dev/null | awk '{print $1}')
    app_kb=$(du -sk /data/data/com.huaxi.hx_mini_xi 2>/dev/null | awk '{print $1}')
    sdcard_kb=$(du -sk /sdcard 2>/dev/null | awk '{print $1}')
    tomb_kb=$(du -sk /data/tombstones 2>/dev/null | awk '{print $1}')
    anr_kb=$(du -sk /data/anr 2>/dev/null | awk '{print $1}')
    hlog_kb=$(du -sk /data/local/tmp/huaxios_service.log 2>/dev/null | awk '{print $1}')
    hdir_kb=$(du -sk /data/local/tmp/huaxios 2>/dev/null | awk '{print $1}')

    # Handle empty values
    [ -z "$data_used" ] && data_used=0
    [ -z "$data_avail" ] && data_avail=0
    [ -z "$tmp_kb" ] && tmp_kb=0
    [ -z "$app_kb" ] && app_kb=0
    [ -z "$sdcard_kb" ] && sdcard_kb=0
    [ -z "$tomb_kb" ] && tomb_kb=0
    [ -z "$anr_kb" ] && anr_kb=0
    [ -z "$hlog_kb" ] && hlog_kb=0
    [ -z "$hdir_kb" ] && hdir_kb=0

    echo "[$ts] Sample #$((sample_count + 1)): DataUsed=$data_used DataAvail=$data_avail tmp=$tmp_kb app=$app_kb sdcard=$sdcard_kb" | tee -a $LOG_FILE
    echo "$ts,$data_used,$data_avail,$tmp_kb,$app_kb,$sdcard_kb,$tomb_kb,$anr_kb,$hlog_kb,$hdir_kb" >> $SUMMARY_FILE

    sample_count=$((sample_count + 1))
    elapsed=$((elapsed + SAMPLE_INTERVAL))
    sleep $SAMPLE_INTERVAL
done

# Final analysis
echo "" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] ===== Storage Growth Test Completed =====" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Total samples: $sample_count" | tee -a $LOG_FILE

FINAL_DATA_USED=$(df /data | tail -1 | awk '{print $3}')
GROWTH=$((FINAL_DATA_USED - DATA_USED))
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Baseline data used: $DATA_USED KB" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Final data used: $FINAL_DATA_USED KB" | tee -a $LOG_FILE
echo "[$(date '+%Y-%m-%d %H:%M:%S')] Total growth: $GROWTH KB" | tee -a $LOG_FILE

# Check if growth exceeds 500MB (500000KB) threshold
if [ $GROWTH -gt 500000 ]; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] RESULT: FAIL - Storage growth exceeds 500MB threshold" | tee -a $LOG_FILE
elif [ $GROWTH -gt 100000 ]; then
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] RESULT: WARNING - Storage growth between 100MB-500MB, review needed" | tee -a $LOG_FILE
else
    echo "[$(date '+%Y-%m-%d %H:%M:%S')] RESULT: PASS - Storage growth within acceptable range" | tee -a $LOG_FILE
fi

echo "[$(date '+%Y-%m-%d %H:%M:%S')] Logs saved to: $LOG_FILE and $SUMMARY_FILE" | tee -a $LOG_FILE
