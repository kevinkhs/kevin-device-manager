# HYS Logs Analysis - Project Memory

## Project Context
- Android device memory/storage/stability testing for `com.huaxi.hx_mini_xi`
- Test scripts: mem_growth_test.sh, stability_test.sh, storage_growth_test.sh
- Key log files: mem_growth_summary.log, storage_growth_summary.log, stability_summary.log, logcat_final.log

## Key Findings (2026-06-26)
- **Memory Leak**: PASS - No significant leak. PSS steady at 115-122 MB, heap stable at 66-69 MB
- **Tmp File Leak**: FAIL - /data/local/tmp grows linearly at ~1 KB/10min, 7-day estimate ~7.6 GB
- **ANR trace accumulation**: 47+ MB, needs cleanup policy
- **Stability**: 33 crashes, 76,915 ANRs (severe - nearly every minute), system free memory slowly declining
- **Data storage**: 15% usage, growing at ~3.7 MB/h

## Data Format Notes
- stability_summary.log has a broken line at row 617 (cached value split across 2 lines)
- CSV parsing needs special handling for this
- mem_growth_summary.log: 5-min sampling, PSS dips <100000 indicate app restart
- storage_growth_summary.log: 10-min sampling
