# HYS Dashboard 项目记忆

## 项目概况
- **类型**: Electron 桌面应用（HYS Device Manager）
- **功能**: 通过 ADB 管理 Android 测试设备，拉取日志，启停测试脚本（.sh 在设备、.py 在本地）
- **入口**: `main.js` → `preload.js` → `renderer/{index.html, style.css, app.js}`
- **打包**: electron-builder, 产物在 `dist/`, 有 NSIS installer + `elevate.exe`

## 关键路径
- ADB: 通过 `adb-config.json` 配置, fallback `D:\platform-tools\platform-tools\adb.exe`
- Python: 通过 `py-config.json` 配置
- 设备: `devices.json` → { "116": "192.168.0.116:5566", ... }
- 测试脚本: `hysyun/{device}/sh/` + `hysyun/{device}/py/`
- 测试结果: `hysyun/{device}/sh_result/` + `hysyun/{device}/py_result/`

## 已知坑
- **启动**: 沙箱环境有 `ELECTRON_RUN_AS_NODE=1`, 需 `env -u ELECTRON_RUN_AS_NODE npm start`
- **electron path.txt**: `npm install` 后可能丢失, 内容为 `electron.exe`
- **Python spawn 弹窗**: stdio 必须用 pipe（不能 raw fd），否则 windowsHide 不生效 → Python 进程弹出 console 窗口
- **Python 子进程残留**: 必须在 app quit 时主动杀掉所有 tracked 进程，child.unref() 只防阻塞不防泄漏
