#!/system/bin/sh
# ============================================================
# HX3576 弱网自动化测试脚本 v2
# 覆盖8个功能模块，39条测试用例（已完成7条）
# 所有弱网注入只影响云端IP，ADB(局域网192.168.0.x)始终可控
# 支持断点续跑：通过 skip_from.txt 指定起始用例
# ============================================================

PKG="com.huaxi.hx_mini_xi"
LOG_DIR="/data/local/tmp/hys/wn"
MAIN_LOG="$LOG_DIR/weak_network_test.log"
SUMMARY_CSV="$LOG_DIR/weak_network_summary.csv"
CLOUD_HTTP="175.27.239.81"
CLOUD_MQTT="43.142.149.0/24"
LAN_NET="192.168.0.0/24"

# ---- Skip/Resume Mechanism ----
SKIP_FROM=""
REACHED_START=0
if [ -f "$LOG_DIR/skip_from.txt" ]; then
    SKIP_FROM=$(cat "$LOG_DIR/skip_from.txt" 2>/dev/null)
    log "Resume mode: skipping cases until $SKIP_FROM"
fi

skip_case() {
    CID=$1
    if [ -n "$SKIP_FROM" ] && [ $REACHED_START -eq 0 ]; then
        if [ "$CID" = "$SKIP_FROM" ]; then
            REACHED_START=1
            echo "[$(ts)] Reached start point: $CID, resuming test execution" | tee -a $MAIN_LOG
            return 1  # don't skip
        fi
        echo "[$(ts)] Skipping completed case: $CID" | tee -a $MAIN_LOG
        return 0  # skip
    fi
    return 1  # don't skip
}

# ---- Helper Functions ----

ts() { date '+%Y-%m-%d %H:%M:%S'; }
log() { echo "[$(ts)] $1" | tee -a $MAIN_LOG; }

get_pss() {
    dumpsys meminfo $PKG 2>/dev/null | grep -m1 "TOTAL" | awk '{print $2}'
}

app_alive() {
    pidof $PKG > /dev/null 2>&1
}

count_crashes() {
    ls /data/system/dropbox/*crash* 2>/dev/null | wc -l
}

count_anrs() {
    ls /data/system/dropbox/*anr* 2>/dev/null | wc -l
}

mqtt_connected() {
    netstat -tn 2>/dev/null | grep ":1883" | grep ESTABL | wc -l
}

hal_alive() {
    pidof HuaxiHAL > /dev/null 2>&1
}

# ---- Network Injection Functions ----

net_restore() {
    log "Restoring network to normal state..."
    iptables -D OUTPUT -d $CLOUD_HTTP -j REJECT 2>/dev/null
    iptables -D OUTPUT -d $CLOUD_MQTT -j REJECT 2>/dev/null
    iptables -D OUTPUT -d $CLOUD_MQTT -p tcp --dport 1883 -j REJECT 2>/dev/null
    iptables -D OUTPUT -d $CLOUD_HTTP -p tcp --dport 8088 -j REJECT 2>/dev/null
    iptables -D OUTPUT -d $CLOUD_HTTP -p tcp --dport 7500 -j REJECT 2>/dev/null
    tc qdisc del dev wlan0 root 2>/dev/null
    sleep 3
    ping -c 1 -W 2 192.168.0.1 > /dev/null 2>&1
    if [ $? -eq 0 ]; then
        log "Network restored OK (gateway reachable)"
    else
        log "WARNING: Gateway not reachable after restore!"
        sleep 5
        ping -c 1 -W 2 192.168.0.1 > /dev/null 2>&1
        if [ $? -eq 0 ]; then
            log "Network recovered after extra wait"
        else
            log "FATAL: Network still unreachable!"
        fi
    fi
}

net_block_all() {
    log "Blocking all cloud IPs..."
    iptables -I OUTPUT -d $CLOUD_HTTP -j REJECT 2>&1 | tee -a $MAIN_LOG
    iptables -I OUTPUT -d $CLOUD_MQTT -j REJECT 2>&1 | tee -a $MAIN_LOG
    sleep 1
}

net_block_mqtt() {
    log "Blocking MQTT port 1883 only..."
    iptables -I OUTPUT -d $CLOUD_MQTT -p tcp --dport 1883 -j REJECT 2>&1 | tee -a $MAIN_LOG
    sleep 1
}

net_block_http() {
    log "Blocking HTTP API port 8088/7500 only..."
    iptables -I OUTPUT -d $CLOUD_HTTP -p tcp --dport 8088 -j REJECT 2>&1 | tee -a $MAIN_LOG
    iptables -I OUTPUT -d $CLOUD_HTTP -p tcp --dport 7500 -j REJECT 2>&1 | tee -a $MAIN_LOG
    sleep 1
}

net_delay() {
    DELAY_MS=$1
    log "Injecting ${DELAY_MS}ms delay to cloud IPs..."
    tc qdisc del dev wlan0 root 2>/dev/null
    tc qdisc add dev wlan0 root handle 1: htb default 20
    tc class add dev wlan0 parent 1: classid 1:1 htb rate 1000mbit ceil 1000mbit
    tc class add dev wlan0 parent 1:1 classid 1:10 htb rate 1000mbit ceil 1000mbit
    tc class add dev wlan0 parent 1:1 classid 1:20 htb rate 1000mbit ceil 1000mbit
    tc filter add dev wlan0 parent 1: protocol ip prio 1 u32 match ip dst $CLOUD_HTTP flowid 1:10
    tc filter add dev wlan0 parent 1: protocol ip prio 2 u32 match ip dst 43.142.149.243 flowid 1:10
    tc filter add dev wlan0 parent 1: protocol ip prio 3 u32 match ip dst $LAN_NET flowid 1:20
    tc qdisc add dev wlan0 parent 1:10 handle 10: netem delay ${DELAY_MS}ms
    sleep 2
}

net_delay_loss() {
    DELAY_MS=$1
    LOSS_PCT=$2
    log "Injecting ${DELAY_MS}ms delay + ${LOSS_PCT}% loss to cloud IPs..."
    tc qdisc del dev wlan0 root 2>/dev/null
    tc qdisc add dev wlan0 root handle 1: htb default 20
    tc class add dev wlan0 parent 1: classid 1:1 htb rate 1000mbit ceil 1000mbit
    tc class add dev wlan0 parent 1:1 classid 1:10 htb rate 1000mbit ceil 1000mbit
    tc class add dev wlan0 parent 1:1 classid 1:20 htb rate 1000mbit ceil 1000mbit
    tc filter add dev wlan0 parent 1: protocol ip prio 1 u32 match ip dst $CLOUD_HTTP flowid 1:10
    tc filter add dev wlan0 parent 1: protocol ip prio 2 u32 match ip dst 43.142.149.243 flowid 1:10
    tc filter add dev wlan0 parent 1: protocol ip prio 3 u32 match ip dst $LAN_NET flowid 1:20
    tc qdisc add dev wlan0 parent 1:10 handle 10: netem delay ${DELAY_MS}ms loss ${LOSS_PCT}%
    sleep 2
}

net_rate() {
    RATE_KBIT=$1
    log "Rate limiting cloud IPs to ${RATE_KBIT}kbit/s..."
    tc qdisc del dev wlan0 root 2>/dev/null
    tc qdisc add dev wlan0 root handle 1: htb default 20
    tc class add dev wlan0 parent 1: classid 1:1 htb rate 1000mbit ceil 1000mbit
    tc class add dev wlan0 parent 1:1 classid 1:10 htb rate ${RATE_KBIT}kbit ceil ${RATE_KBIT}kbit burst 1600
    tc class add dev wlan0 parent 1:1 classid 1:20 htb rate 1000mbit ceil 1000mbit
    tc filter add dev wlan0 parent 1: protocol ip prio 1 u32 match ip dst $CLOUD_HTTP flowid 1:10
    tc filter add dev wlan0 parent 1: protocol ip prio 2 u32 match ip dst 43.142.149.243 flowid 1:10
    tc filter add dev wlan0 parent 1: protocol ip prio 3 u32 match ip dst $LAN_NET flowid 1:20
    sleep 2
}

net_combined() {
    DELAY_MS=$1
    LOSS_PCT=$2
    RATE_KBIT=$3
    log "Injecting combined: ${DELAY_MS}ms delay + ${LOSS_PCT}% loss + ${RATE_KBIT}kbit/s rate..."
    tc qdisc del dev wlan0 root 2>/dev/null
    tc qdisc add dev wlan0 root handle 1: htb default 20
    tc class add dev wlan0 parent 1: classid 1:1 htb rate 1000mbit ceil 1000mbit
    tc class add dev wlan0 parent 1:1 classid 1:10 htb rate ${RATE_KBIT}kbit ceil ${RATE_KBIT}kbit burst 1600
    tc class add dev wlan0 parent 1:1 classid 1:20 htb rate 1000mbit ceil 1000mbit
    tc filter add dev wlan0 parent 1: protocol ip prio 1 u32 match ip dst $CLOUD_HTTP flowid 1:10
    tc filter add dev wlan0 parent 1: protocol ip prio 2 u32 match ip dst 43.142.149.243 flowid 1:10
    tc filter add dev wlan0 parent 1: protocol ip prio 3 u32 match ip dst $LAN_NET flowid 1:20
    tc qdisc add dev wlan0 parent 1:10 handle 10: netem delay ${DELAY_MS}ms loss ${LOSS_PCT}%
    sleep 2
}

# ---- Monitoring Functions ----

monitor_snapshot() {
    SNAPSHOT_FILE="$LOG_DIR/snapshots.log"
    echo "=== Snapshot $(ts) ===" >> $SNAPSHOT_FILE
    echo "App alive: $(app_alive && echo YES || echo NO)" >> $SNAPSHOT_FILE
    echo "App PSS: $(get_pss) KB" >> $SNAPSHOT_FILE
    echo "HAL alive: $(hal_alive && echo YES || echo NO)" >> $SNAPSHOT_FILE
    echo "MQTT connected: $(mqtt_connected)" >> $SNAPSHOT_FILE
    echo "Crash count: $(count_crashes)" >> $SNAPSHOT_FILE
    echo "ANR count: $(count_anrs)" >> $SNAPSHOT_FILE
    echo "Gateway ping: $(ping -c 1 -W 2 192.168.0.1 > /dev/null 2>&1 && echo OK || echo FAIL)" >> $SNAPSHOT_FILE
    echo "Cloud ping: $(ping -c 1 -W 3 8.8.8.8 > /dev/null 2>&1 && echo OK || echo FAIL)" >> $SNAPSHOT_FILE
    cat /sys/class/thermal/thermal_zone0/temp 2>/dev/null | awk '{printf "CPU temp: %.0f C\n", $1/1000}' >> $SNAPSHOT_FILE
    echo "---" >> $SNAPSHOT_FILE
}

collect_logs() {
    DURATION_SEC=$1
    TAG="$2"
    log "Collecting logs for ${DURATION_SEC}s (tag: $TAG)..."
    LOGCAT_FILE="$LOG_DIR/logcat_${TAG}.log"
    timeout ${DURATION_SEC} logcat -v time 2>/dev/null | \
        grep -E 'HuaxiHAL|HuaxiOSService|EventCloud|mqtt|MQTT|hehe_jni|AssistLog|ReminderTask|BottomChat|EmbeddedMonitor|MediaCodec|am_crash|am_anr|AndroidRuntime|FATAL|sync_schedule|heartbeat|reconnect|connection.*lost|connection.*closed|Failed to connect|物体|检测|报警|告警|gas|GAS|auto report|weather|定时|提醒|seamless|Checking.*maintaining|no free image' | \
        grep -v 'sendCamera|mImageSlot|HardwareBuffer|chatty' > $LOGCAT_FILE 2>/dev/null &
    LOGCAT_PID=$!
}

stop_log_collection() {
    kill $LOGCAT_PID 2>/dev/null
    wait $LOGCAT_PID 2>/dev/null
}

# ---- Test Execution Framework ----

# Standard test: inject network condition, monitor for duration
run_test() {
    CASE_ID=$1
    MODULE=$2
    DESCRIPTION=$3
    DURATION_SEC=$4
    NETWORK_FUNC=$5

    # Skip check
    if skip_case "$CASE_ID"; then
        # For skipped disconnect/recovery cases, also skip the custom handling
        return 0
    fi

    log "========================================"
    log "CASE: $CASE_ID | $MODULE | $DESCRIPTION"
    log "Duration: ${DURATION_SEC}s"
    log "========================================"

    if ! app_alive; then
        log "App not running, launching..."
        monkey -p $PKG -c android.intent.category.LAUNCHER 1 2>&1 | tee -a $MAIN_LOG
        sleep 5
    fi

    PRE_PSS=$(get_pss)
    PRE_CRASH=$(count_crashes)
    PRE_ANR=$(count_anrs)
    PRE_MQTT=$(mqtt_connected)
    log "Baseline: PSS=$PRE_PSS Crash=$PRE_CRASH ANR=$PRE_ANR MQTT=$PRE_MQTT"

    if [ "$NETWORK_FUNC" != "none" ]; then
        $NETWORK_FUNC
    else
        log "No network injection (baseline test)"
    fi

    collect_logs $DURATION_SEC "$CASE_ID"

    SAMPLE_INTERVAL=30
    SAMPLE_COUNT=0
    MAX_SAMPLES=$((DURATION_SEC / SAMPLE_INTERVAL + 1))

    while [ $SAMPLE_COUNT -lt $MAX_SAMPLES ]; do
        monitor_snapshot
        CUR_PSS=$(get_pss)
        log "Sample #$((SAMPLE_COUNT+1)): PSS=$CUR_PSS MQTT=$(mqtt_connected) App=$(app_alive && echo OK || echo DEAD)"

        if ! app_alive; then
            log "FATAL: App process died during test!"
            monkey -p $PKG -c android.intent.category.LAUNCHER 1 2>&1 | tee -a $MAIN_LOG
            sleep 5
        fi

        sleep $SAMPLE_INTERVAL
        SAMPLE_COUNT=$((SAMPLE_COUNT + 1))
    done

    stop_log_collection

    POST_PSS=$(get_pss)
    POST_CRASH=$(count_crashes)
    POST_ANR=$(count_anrs)
    POST_MQTT=$(mqtt_connected)
    PSS_DELTA=$((POST_PSS - PRE_PSS))
    NEW_CRASH=$((POST_CRASH - PRE_CRASH))
    NEW_ANR=$((POST_ANR - PRE_ANR))

    log "Final: PSS=$POST_PSS(delta=$PSS_DELTA) Crash=$NEW_CRASH ANR=$NEW_ANR MQTT=$POST_MQTT"

    net_restore
    sleep 5

    echo "$CASE_ID,$MODULE,$DESCRIPTION,$DURATION_SEC,$PRE_PSS,$POST_PSS,$PSS_DELTA,$PRE_MQTT,$POST_MQTT,$NEW_CRASH,$NEW_ANR,$(app_alive && echo OK || echo DEAD)" >> $SUMMARY_CSV

    if [ $NEW_CRASH -gt 0 ]; then
        log "FAIL: $NEW_CRASH new crash(es) detected"
    elif [ $NEW_ANR -gt 0 ]; then
        log "FAIL: $NEW_ANR new ANR(s) detected"
    elif [ $PSS_DELTA -gt 100000 ]; then
        log "FAIL: PSS grew >100MB ($PSS_DELTA KB)"
    else
        log "PASS: No crash, no ANR, PSS delta within limits"
    fi

    log "Case $CASE_ID completed. Waiting 10s before next case..."
    sleep 10
}

# Recovery test: block network, then restore and monitor reconnection
run_recovery_test() {
    CASE_ID=$1
    MODULE=$2
    DESCRIPTION=$3
    BLOCK_SEC=$4
    RECOVERY_SEC=$5

    if skip_case "$CASE_ID"; then
        return 0
    fi

    TOTAL_SEC=$((BLOCK_SEC + RECOVERY_SEC))

    log "========================================"
    log "CASE: $CASE_ID | $MODULE | $DESCRIPTION (recovery)"
    log "Block: ${BLOCK_SEC}s, Recovery: ${RECOVERY_SEC}s, Total: ${TOTAL_SEC}s"
    log "========================================"

    if ! app_alive; then
        log "App not running, launching..."
        monkey -p $PKG -c android.intent.category.LAUNCHER 1 2>&1 | tee -a $MAIN_LOG
        sleep 5
    fi

    PRE_PSS=$(get_pss)
    PRE_CRASH=$(count_crashes)
    PRE_ANR=$(count_anrs)
    PRE_MQTT=$(mqtt_connected)
    log "Baseline: PSS=$PRE_PSS Crash=$PRE_CRASH ANR=$PRE_ANR MQTT=$PRE_MQTT"

    # Phase 1: Block network
    net_block_all
    log "Network blocked. Monitoring disconnect for ${BLOCK_SEC}s..."

    collect_logs $TOTAL_SEC "$CASE_ID"

    BLOCK_SAMPLES=$((BLOCK_SEC / 30))
    i=1
    while [ $i -le $BLOCK_SAMPLES ]; do
        monitor_snapshot
        log "Disconnect #$i: PSS=$(get_pss) MQTT=$(mqtt_connected) App=$(app_alive && echo OK || echo DEAD)"
        if ! app_alive; then
            log "FATAL: App died during disconnect!"
            monkey -p $PKG -c android.intent.category.LAUNCHER 1 2>&1 | tee -a $MAIN_LOG
            sleep 5
        fi
        sleep 30
        i=$((i + 1))
    done

    # Phase 2: Restore network and monitor recovery
    log "Restoring network. Monitoring recovery for ${RECOVERY_SEC}s..."
    net_restore

    RECOVERY_SAMPLES=$((RECOVERY_SEC / 30 + 1))
    i=1
    MQTT_RECONNECTED=0
    while [ $i -le $RECOVERY_SAMPLES ]; do
        monitor_snapshot
        CUR_MQTT=$(mqtt_connected)
        log "Recovery #$i: PSS=$(get_pss) MQTT=$CUR_MQTT App=$(app_alive && echo OK || echo DEAD)"

        if [ $CUR_MQTT -ge 1 ] && [ $MQTT_RECONNECTED -eq 0 ]; then
            MQTT_RECONNECTED=1
            log "MQTT reconnected at recovery sample #$i (~$((i * 30))s after restore)"
        fi

        if ! app_alive; then
            log "FATAL: App died during recovery!"
            monkey -p $PKG -c android.intent.category.LAUNCHER 1 2>&1 | tee -a $MAIN_LOG
            sleep 5
        fi

        sleep 30
        i=$((i + 1))
    done

    stop_log_collection

    POST_PSS=$(get_pss)
    POST_CRASH=$(count_crashes)
    POST_ANR=$(count_anrs)
    POST_MQTT=$(mqtt_connected)
    PSS_DELTA=$((POST_PSS - PRE_PSS))
    NEW_CRASH=$((POST_CRASH - PRE_CRASH))
    NEW_ANR=$((POST_ANR - PRE_ANR))

    log "Recovery final: PSS=$POST_PSS(delta=$PSS_DELTA) Crash=$NEW_CRASH ANR=$NEW_ANR MQTT=$POST_MQTT"

    net_restore
    sleep 5

    echo "$CASE_ID,$MODULE,$DESCRIPTION(recovery),$TOTAL_SEC,$PRE_PSS,$POST_PSS,$PSS_DELTA,$PRE_MQTT,$POST_MQTT,$NEW_CRASH,$NEW_ANR,$(app_alive && echo OK || echo DEAD)" >> $SUMMARY_CSV

    if [ $NEW_CRASH -gt 0 ]; then
        log "FAIL: $NEW_CRASH new crash(es) detected"
    elif [ $NEW_ANR -gt 0 ]; then
        log "FAIL: $NEW_ANR new ANR(s) detected"
    elif [ $MQTT_RECONNECTED -eq 0 ]; then
        log "FAIL: MQTT did not reconnect after network restore"
    else
        log "PASS: No crash, no ANR, MQTT reconnected after recovery"
    fi

    log "Case $CASE_ID completed. Waiting 10s before next case..."
    sleep 10
}

# Fluctuation test: cycle between good and bad network
run_fluctuation_test() {
    CASE_ID=$1
    MODULE=$2
    DESCRIPTION=$3
    TOTAL_SEC=$4
    CYCLE_SEC=$5

    if skip_case "$CASE_ID"; then
        return 0
    fi

    log "========================================"
    log "CASE: $CASE_ID | $MODULE | $DESCRIPTION (fluctuation)"
    log "Total: ${TOTAL_SEC}s, Cycle: ${CYCLE_SEC}s good/bad"
    log "========================================"

    PRE_PSS=$(get_pss)
    PRE_CRASH=$(count_crashes)
    PRE_ANR=$(count_anrs)

    collect_logs $TOTAL_SEC "$CASE_ID"

    ELAPSED=0
    CYCLE_NUM=0
    while [ $ELAPSED -lt $TOTAL_SEC ]; do
        CYCLE_NUM=$((CYCLE_NUM + 1))
        log "Cycle #$CYCLE_NUM: GOOD network phase (${CYCLE_SEC}s)"
        net_restore
        sleep $CYCLE_SEC
        monitor_snapshot
        ELAPSED=$((ELAPSED + CYCLE_SEC))

        if [ $ELAPSED -ge $TOTAL_SEC ]; then break; fi

        log "Cycle #$CYCLE_NUM: BAD network phase (${CYCLE_SEC}s)"
        net_delay_loss 500 20
        sleep $CYCLE_SEC
        monitor_snapshot
        ELAPSED=$((ELAPSED + CYCLE_SEC))

        if ! app_alive; then
            log "FATAL: App died during fluctuation!"
            monkey -p $PKG -c android.intent.category.LAUNCHER 1 2>&1 | tee -a $MAIN_LOG
            sleep 5
        fi
    done

    stop_log_collection

    POST_PSS=$(get_pss)
    POST_CRASH=$(count_crashes)
    POST_ANR=$(count_anrs)
    PSS_DELTA=$((POST_PSS - PRE_PSS))
    NEW_CRASH=$((POST_CRASH - PRE_CRASH))
    NEW_ANR=$((POST_ANR - PRE_ANR))

    net_restore

    log "Fluctuation final: PSS=$POST_PSS(delta=$PSS_DELTA) Crash=$NEW_CRASH ANR=$NEW_ANR"
    echo "$CASE_ID,$MODULE,$DESCRIPTION(fluctuation),$TOTAL_SEC,$PRE_PSS,$POST_PSS,$PSS_DELTA,-,$(mqtt_connected),$NEW_CRASH,$NEW_ANR,$(app_alive && echo OK || echo DEAD)" >> $SUMMARY_CSV

    if [ $NEW_CRASH -gt 0 ] || [ $NEW_ANR -gt 0 ]; then
        log "FAIL: Crashes or ANRs detected"
    else
        log "PASS: No crash/ANR through $CYCLE_NUM fluctuation cycles"
    fi

    sleep 10
}

# ============================================================
# MAIN TEST EXECUTION
# ============================================================

# Initialize - resume mode preserves existing CSV
mkdir -p $LOG_DIR
if [ -n "$SKIP_FROM" ]; then
    # Resume: append to existing log and CSV
    echo "=== HX3576 Weak Network Test Resumed: $(ts) (from $SKIP_FROM) ===" >> $MAIN_LOG
    log "Resuming from case $SKIP_FROM, preserving existing results"
else
    # Fresh start: create new files
    echo "=== HX3576 Weak Network Test Started: $(ts) ===" > $MAIN_LOG
    if [ ! -f "$SUMMARY_CSV" ]; then
        echo "case_id,module,description,duration_sec,pre_pss,post_pss,pss_delta,pre_mqtt,post_mqtt,new_crash,new_anr,app_status" > $SUMMARY_CSV
    fi
fi

# Record initial state
log "Initial system state:"
monitor_snapshot
INIT_CRASH=$(count_crashes)
INIT_ANR=$(count_anrs)
log "Initial baseline: Crash=$INIT_CRASH ANR=$INIT_ANR"

# ---- Module 1: Timer/Reminder Push (5 cases) ----
log "========== Module 1: Timer/Reminder Push =========="
# WN-TMR-001~005 already completed (skipped via SKIP_FROM)

run_test "WN-TMR-001" "定时提醒推送" "正常网络基线" 180 "none"
run_test "WN-TMR-002" "定时提醒推送" "高延迟500ms" 180 "net_delay 500"
run_test "WN-TMR-003" "定时提醒推送" "丢包20%" 180 "net_delay_loss 0 20"
run_test "WN-TMR-004" "定时提醒推送" "完全断网" 180 "net_block_all"
run_recovery_test "WN-TMR-005" "定时提醒推送" "断网恢复" 90 180

# ---- Module 2: MQTT Alert/Command (7 cases) ----
log "========== Module 2: MQTT Alert/Command =========="
# WN-MQTT-001~002 already completed (skipped via SKIP_FROM)

run_test "WN-MQTT-001" "MQTT告警指令" "正常连接基线" 180 "none"
run_test "WN-MQTT-002" "MQTT告警指令" "高延迟500ms" 180 "net_delay 500"
run_test "WN-MQTT-003" "MQTT告警指令" "丢包20%" 180 "net_delay_loss 0 20"
run_test "WN-MQTT-004" "MQTT告警指令" "完全断网(MQTT)" 180 "net_block_mqtt"
run_test "WN-MQTT-005" "MQTT告警指令" "仅断HTTP保留MQTT" 180 "net_block_http"
run_recovery_test "WN-MQTT-006" "MQTT告警指令" "断网恢复" 90 180
run_fluctuation_test "WN-MQTT-007" "MQTT告警指令" "网络波动循环" 180 30

# ---- Module 3: AI Frame Transfer (5 cases) ----
log "========== Module 3: AI Frame Transfer =========="

run_test "WN-FRAME-001" "AI帧传输" "正常传输基线" 180 "none"
run_test "WN-FRAME-002" "AI帧传输" "高延迟500ms" 180 "net_delay 500"
run_test "WN-FRAME-003" "AI帧传输" "窄带宽200kbit/s" 180 "net_rate 200"
run_test "WN-FRAME-004" "AI帧传输" "完全断网" 180 "net_block_all"
run_recovery_test "WN-FRAME-005" "AI帧传输" "断网恢复" 90 180

# ---- Module 4: Gas Detection Report (5 cases) ----
log "========== Module 4: Gas Detection Report =========="

run_test "WN-GAS-001" "气体上报" "正常上报基线" 180 "none"
run_test "WN-GAS-002" "气体上报" "高延迟500ms" 180 "net_delay 500"
run_test "WN-GAS-003" "气体上报" "丢包20%" 180 "net_delay_loss 0 20"
run_test "WN-GAS-004" "气体上报" "完全断网" 180 "net_block_all"
run_recovery_test "WN-GAS-005" "气体上报" "断网恢复" 90 180

# ---- Module 5: Voice Dialog (6 cases) ----
log "========== Module 5: Voice Dialog =========="
log "NOTE: Voice tests require manual interaction. Script injects network conditions only."

run_test "WN-VOICE-001" "语音对话" "正常对话基线(需手动触发对话)" 180 "none"
run_test "WN-VOICE-002" "语音对话" "高延迟500ms(需手动触发对话)" 180 "net_delay 500"
run_test "WN-VOICE-003" "语音对话" "丢包20%(需手动触发对话)" 180 "net_delay_loss 0 20"
run_test "WN-VOICE-004" "语音对话" "窄带宽200kbit/s(需手动触发对话)" 180 "net_rate 200"
run_test "WN-VOICE-005" "语音对话" "完全断网(需手动触发对话)" 180 "net_block_all"
run_recovery_test "WN-VOICE-006" "语音对话" "断网恢复(需手动触发对话)" 90 180

# ---- Module 6: Loop Recording (4 cases) ----
log "========== Module 6: Loop Recording =========="

run_test "WN-REC-001" "循环录像" "正常录像基线" 180 "none"
run_test "WN-REC-002" "循环录像" "高延迟500ms" 180 "net_delay 500"
run_test "WN-REC-003" "循环录像" "完全断网" 180 "net_block_all"
run_test "WN-REC-004" "循环录像" "组合弱网(delay500+loss20)" 300 "net_delay_loss 500 20"

# ---- Module 7: Device Status Sync (5 cases) ----
log "========== Module 7: Device Status Sync =========="

run_test "WN-SYNC-001" "状态同步心跳" "正常同步基线" 180 "none"
run_test "WN-SYNC-002" "状态同步心跳" "高延迟500ms" 180 "net_delay 500"
run_test "WN-SYNC-003" "状态同步心跳" "丢包20%" 180 "net_delay_loss 0 20"
run_test "WN-SYNC-004" "状态同步心跳" "完全断网" 180 "net_block_all"
run_recovery_test "WN-SYNC-005" "状态同步心跳" "断网恢复" 90 180

# ---- Module 8: Combined Pressure (2 cases) ----
log "========== Module 8: Combined Pressure =========="

run_test "WN-COMP-001" "综合压力" "组合弱网(delay500+loss20+rate200)" 300 "net_combined 500 20 200"
run_fluctuation_test "WN-COMP-002" "综合压力" "网络波动循环" 180 30

# ============================================================
# FINAL REPORT
# ============================================================

log "========================================"
log "ALL TESTS COMPLETED"
log "========================================"

monitor_snapshot
FINAL_CRASH=$(count_crashes)
FINAL_ANR=$(count_anrs)
TOTAL_NEW_CRASH=$((FINAL_CRASH - INIT_CRASH))
TOTAL_NEW_ANR=$((FINAL_ANR - INIT_ANR))

log "Total new crashes: $TOTAL_NEW_CRASH"
log "Total new ANRs: $TOTAL_NEW_ANR"

RESULT_FILE="$LOG_DIR/weak_network_result.txt"
echo "=== HX3576 Weak Network Test Result ===" > $RESULT_FILE
echo "Test completed: $(ts)" >> $RESULT_FILE
echo "" >> $RESULT_FILE
echo "Overall Statistics:" >> $RESULT_FILE
echo "  Total new crashes: $TOTAL_NEW_CRASH" >> $RESULT_FILE
echo "  Total new ANRs: $TOTAL_NEW_ANR" >> $RESULT_FILE
echo "" >> $RESULT_FILE
echo "Per-Case Summary (from CSV):" >> $RESULT_FILE
cat $SUMMARY_CSV >> $RESULT_FILE

log "Test report saved to $RESULT_FILE"
log "CSV summary saved to $SUMMARY_CSV"
log "All done. Use pull_hys_logs.sh to retrieve results."

# Ensure network is fully restored
net_restore

# Clean up skip_from file
rm "$LOG_DIR/skip_from.txt" 2>/dev/null
