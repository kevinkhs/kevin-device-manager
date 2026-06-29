# HYS Device Manager

跨平台桌面应用，用于管理多台 Android 测试设备的连接、脚本部署、测试控制和日志查看。

## 技术栈

| 层级 | 技术 |
|---|---|
| 框架 | Electron 42.5.0 |
| 运行时 | Node.js v24.16.0 |
| 前端 | 原生 HTML + CSS + Vanilla JS（无框架） |
| 设备通信 | ADB (Android Debug Bridge) |
| 打包 | electron-builder 26.x |

## 项目结构

```
hys_dashboard/
├── package.json              # 项目配置、依赖、打包脚本
├── .npmrc                    # npm 镜像配置 (淘宝源)
├── main.js                   # Electron 主进程 — 所有 IPC handlers + ADB 操作
├── preload.js                # contextBridge 安全桥接层
├── devices.json              # 设备配置文件（动态读写）
├── adb-config.json           # ADB 路径持久化（UI 配置，自动生成）
├── py-config.json            # Python 路径持久化（UI 配置，自动生成）
├── hysyun/                   # 每设备独立脚本与结果文件夹
│   ├── 26/
│   │   ├── sh/               # .sh 脚本
│   │   ├── py/               # .py 脚本
│   │   ├── sh_result/        # .sh 运行结果（拉取日志存放）
│   │   └── py_result/        # .py 运行结果（_output.log）
│   ├── 59/       (同上)
│   ├── 116/      (同上)
│   └── common/               # 公共工具脚本
│       ├── autostart.sh
│       ├── deploy_tests.sh
│       ├── pull_hys_logs.sh
│       └── hys_test.rc
├── renderer/
│   ├── index.html            # 主界面布局
│   ├── style.css             # Dark 主题样式
│   └── app.js                # 渲染进程全部逻辑
├── dist/                     # 打包输出
│   └── HYS_Device_Manager.exe  (88 MB portable)
└── node_modules/             # 依赖
```

## 启动方式

### 开发模式
```bash
cd hys_dashboard
npm start
```

### 生产打包
```bash
npm run build              # 生成 portable exe (dist/HYS_Device_Manager.exe)
npm run build:installer    # 生成 NSIS 安装包
```

### 打包注意事项

#### 1. electron 下载镜像
安装 electron 时需要设置镜像，否则会因网络问题下载失败：
```bash
ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/" npm install
```

#### 2. electron-builder 打包时的 ECONNRESET 问题

**现象**：运行 `npm run build` 时，electron-builder 在下载 electron 二进制文件阶段报错：
```
read ECONNRESET  failedTask=build
stackTrace=RequestError: read ECONNRESET
    at ClientRequest.<anonymous> (.../got/dist/source/core/index.js:970:111)
```

**根因**：electron-builder 打包时会从 GitHub Releases 下载 electron 预编译二进制（约 80MB），国内网络直连 GitHub 不稳定，即使 npm 已配置淘宝源，electron-builder 也不会自动使用该镜像。

**解决方案**：执行打包命令时设置 `ELECTRON_MIRROR` 环境变量：
```bash
ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/" npm run build
```

#### 3. electron 二进制缓存
如果 electron 二进制下载失败，缓存位于 `%LOCALAPPDATA%/electron/Cache/`，手动解压到 `node_modules/electron/dist/` 即可跳过下载。

## 架构设计

### IPC 通道一览

| Channel | 方向 | 说明 |
|---|---|---|
| `adb:check` | renderer → main | 检测 adb.exe 是否存在 |
| `adb:get-path` | renderer → main | 获取当前 ADB 路径及状态 |
| `adb:set-path` | renderer → main | 打开文件对话框选择 adb.exe → 持久化 |
| `adb:devices` | renderer → main | 获取 `adb devices -l` 输出 |
| `adb:connect` | renderer → main | 连接指定设备 |
| `adb:disconnect` | renderer → main | 断开指定设备 |
| `adb:shell` | renderer → main | 在设备上执行 shell 命令 |
| `py:get-path` | renderer → main | 获取当前 Python 路径及状态 |
| `py:set-path` | renderer → main | 打开文件对话框选择 python.exe → 持久化 |
| `py:check` | renderer → main | 执行 `python --version` 检测环境 |
| `device:list` | renderer → main | 获取已配置设备列表 (devices.json) |
| `device:add` | renderer → main | 添加设备 → 创建 sh/py/sh_result/py_result 子文件夹 |
| `device:remove` | renderer → main | 删除设备 → 同时删除 hysyun/{name}/ 文件夹 |
| `device:status` | renderer → main | 聚合查询：连接状态、进程、内存、日志大小 |
| `device:kill` | renderer → main | 终止进程（设备端 kill -9 / 本地 taskkill） |
| `test:start` | renderer → main | 启动脚本（.sh 推送设备执行 / .py 本地后台执行） |
| `scripts:list` | renderer → main | 列出 hysyun/{device}/sh/ 或 py/ 下脚本 |
| `script:push` | renderer → main | 推送 .sh 脚本到设备 /data/local/tmp/hys/ |
| `script:check` | renderer → main | 检查脚本状态（.sh 检查设备 / .py 检查本地） |
| `script:delete` | renderer → main | 从本地子文件夹删除脚本 |
| `script:import` | renderer → main | 文件对话框导入 .sh/.py → 放入对应子文件夹 |
| `results:read` | renderer → main | 读取测试结果（.sh 从设备 / .py 从 py_result/） |
| `process:query` | renderer → main | 按 PID 查询设备进程状态 |
| `logs:pull` | renderer → main | 一键拉取设备日志 → sh_result/hys_logs_{ts}/ |
| `logs:pull:custom` | renderer → main | 自定义路径拉取 → sh_result/custom_logs_{ts}/ |
| `logs:read` | renderer → main | 读取本地文件（遍历 4 个子文件夹） |
| `logs:list` | renderer → main | 列出 hysyun/{device}/ 下所有子文件夹文件 |
| `shell:open` | renderer → main | 打开本地文件夹 |

### 数据流

```
                  ┌─────────────┐
                  │   main.js   │
                  │  (Node.js)  │── ADB ──→ Android 设备 (.sh)
                  └──────┬──────┘
                         │ IPC (contextBridge)
                  ┌──────┴──────┐
                  │   app.js    │
                  │  (Renderer) │── Python ──→ 本地后台 (.py)
                  └──────┬──────┘
                         │ DOM
                  ┌──────┴──────┐
                  │  index.html │
                  └─────────────┘
```

### 路径解析（开发 vs 打包）

```javascript
const RESOURCES = app.isPackaged ? process.resourcesPath : __dirname;
const DEVICES_FILE = path.join(RESOURCES, 'devices.json');
const HYSYUN_DIR = path.join(RESOURCES, 'hysyun');
const ADB_CONFIG_FILE = path.join(RESOURCES, 'adb-config.json');
const PY_CONFIG_FILE = path.join(RESOURCES, 'py-config.json');
```

### ADB 路径加载优先级

```
adb-config.json 中的路径 → 旧默认路径 D:\platform-tools\platform-tools\adb.exe → PATH 中的 adb → 空（提示配置）
```

### Python 路径加载优先级

```
py-config.json 中的路径 → PATH 中的 python → 空（提示配置）
```

## 功能页面

### 1. 设备面板（左侧常驻）
- 动态设备卡片（从 devices.json 加载）
- 连接状态指示灯（绿色=在线 / 红色=离线）
- 显示型号、Android 版本、uptime、内存、日志大小
- 连接/断开按钮（连接后隐藏连接按钮，只显示断开）
- 添加/删除设备（+ 按钮 → 表单输入名称和 IP，× 按钮 → 确认删除 → 同时删除 hysyun 文件夹）
- 测试进程列表（过滤掉 autostart.sh、network_guard.sh）
- 自动刷新（30 秒间隔）

### 2. 结果查看
- 选择设备 → 选择脚本 → 查看对应日志
- .sh 映射：`xxx_test.sh` → `/data/local/tmp/hys/xxx_summary.log`（设备端）
- .py 映射：`xxx.py` → `hysyun/{device}/py_result/xxx_output.log`（本地）
- 弱网测试特殊映射：`weak_network_test.sh` → `weak_network_result.txt`
- 翻页显示（60 行/页）

### 3. 拉取日志
- **一键拉取**：选择设备 → 拉取 `/data/local/tmp/hys/` + logcat + 系统快照 → 保存到 `hysyun/{device}/sh_result/hys_logs_{ts}/`
- **自定义拉取**：选择设备 + 配置远程路径（一行一个）→ 保存到 `hysyun/{device}/sh_result/custom_logs_{ts}/` 或自定义目录
- 进度条显示步骤
- 完成后可点击打开本地目录

### 4. 测试控制
- 设备选择标签 + **脚本类型切换 `[ sh | py ]`**
- **sh 模式**：脚本名 + [推送] [启动] [停止] [删除]
  - 灰色 → 未推送 / 红色 → 已推送未运行 / 绿色 → 运行中 (PID)
  - [推送] → `hysyun/{device}/sh/` → 设备 `/data/local/tmp/hys/`
  - [启动] → `adb shell sh script.sh &`
  - [停止] → `kill -9`
- **py 模式**：脚本名 + [启动] [停止] [删除]（无推送按钮）
  - Python 环境检测：绿色 ✓ (版本号) / 红色 ✗
  - [配置 Python] → 选择 python.exe → 持久化
  - [检测环境] → 执行 `python --version`
  - [启动] → 本地后台运行 `python -u script.py <device_ip>` → 日志写入 `py_result/`
  - [停止] → `taskkill` 终止本地进程
  - 显示：`运行中 — PID xxx | HH:MM:SS`
- [+ 导入脚本] → 文件对话框选择 .sh/.py → 自动放入对应子文件夹
- [检查状态] → 手动刷新

### 5. 进程搜索
- 选择设备 → 输入 PID → 查询（支持回车）
- 显示运行状态（绿色=运行中 / 红色=已停止）

## 目录结构详解

### hysyun/{device}/ 子文件夹

| 文件夹 | 用途 |
|---|---|
| `sh/` | .sh 脚本存放（推送到设备执行） |
| `py/` | .py 脚本存放（本地后台执行） |
| `sh_result/` | .sh 运行结果 + 拉取日志 |
| `py_result/` | .py 运行结果（_output.log） |

### 新增设备时自动创建结构
```
hysyun/{name}/
├── sh/
├── py/
├── sh_result/
└── py_result/
```

### 删除设备时
自动删除 `hysyun/{name}/` 整个文件夹，防止残留。

## 脚本说明

### .sh 测试脚本

| 脚本 | 测试内容 | 时长 | 运行位置 |
|---|---|---|---|
| `mem_growth_test.sh` | 24h 内存增长 (P0) | 24h | 设备端 |
| `stability_test.sh` | 24h 稳定性 (P0) | 24h | 设备端 |
| `storage_growth_test.sh` | 24h 存储增长 (P2) | 24h | 设备端 |
| `weak_network_test.sh` | 弱网测试 | — | 设备端 |

### .py 测试脚本

| 脚本 | 测试内容 | 运行位置 |
|---|---|---|
| `cpu_monitor.py` | CPU 使用率/温度/频率监控 | 电脑本地 (通过 adb 操控设备) |

### 公共脚本（在 hysyun/common/ 下）

| 脚本 | 用途 |
|---|---|
| `autostart.sh` | 设备开机自启守护进程 |
| `deploy_tests.sh` | 命令行批量部署脚本 |
| `pull_hys_logs.sh` | 命令行日志拉取脚本 |
| `hys_test.rc` | Android init 配置 |

### 脚本依赖

脚本内部硬编码了华系应用包名 `com.huaxi.hx_mini_xi`，不同品牌的设备需修改此值。

## 关键修复记录

| 问题 | 根因 | 修复 |
|---|---|---|
| 断开连接无效 | device:status 自动重连 | 去掉自动重连，只检查 adb devices 列表 |
| 停止按钮无效 | kill (SIGTERM) 对 shell 不生效 | 改用 kill -9 |
| 结果页面无法滚动 | CSS flex + overflow 冲突 | 改为翻页方案（60行/页） |
| 进程搜索返回 exit 1 | Android busybox 不支持 ps -p -o | 改用 `ps \| grep` |
| import 脚本不显示 | 过滤条件 `*_test.sh` 太窄 | 改为 `*.sh` + `*.py` |
| autostart 显示在测试列表 | 未过滤守护脚本 | 过滤 autostart.sh 和 network_guard.sh |
| ADB 硬编码路径 | 换电脑需手动改源码 | UI 配置 + adb-config.json 持久化 |
| Python 输出缓冲不写盘 | 重定向到文件时 Python 4KB 缓冲 | `-u` 参数 + `PYTHONUNBUFFERED=1` |
| py 启动后状态被 revert | updateControlMeta 用旧缓存覆盖 UI | 启动/停止时同步更新 state._scriptStatus |
| 拉取日志存到外部路径 | LOCAL_BASE 硬编码 C:\work\hardware | 改为 hysyun/{device}/sh_result/ |
| Summary 文件重启被截断 | `> $SUMMARY_FILE` 覆盖写入 | 改为 `if [ ! -f ]` 首次创建 |
| 删除设备后文件夹残留 | device:remove 未删 hysyun 目录 | 新增 fs.rmSync 递归删除 |
| py 脚本嵌套引号失败 | cmd /c "..." 中路径空格引号冲突 | 去掉 shell:true，直接用 spawn |
| 点击 py 启动按钮频繁弹出终端 | ① adb() execFile 缺少 windowsHide ② spawn detached:true 与 windowsHide 冲突 ③ cpu_monitor.py subprocess.run 未加窗口抑制 ④ python.exe 是控制台子系统，子进程继承控制台属性 | ① execFile/Spawn 统一 windowsHide:true ② 使用 pythonw.exe (GUI子系统) ③ py 脚本三层窗口抑制: CREATE_NO_WINDOW + STARTF_USESHOWWINDOW + SW_HIDE ④ ADB 路径由 Electron 传入 |
| py 启动后按钮自动从停止变回启动 | checkScriptsOnDevice() 对 py 脚本直接覆盖 _scriptStatus 为 {exists:true, local:true}，丢失 running 状态 | 移除 py 特殊分支，统一走 script:check IPC，后端通过 runningPyProcs 返回真实运行状态 |

## 设备配置

### devices.json 格式
```json
{
  "26": "192.168.0.26:5566",
  "59": "192.168.0.59:5566",
  "116": "192.168.0.116:5566"
}
```

### adb-config.json（自动生成）
```json
{ "adbPath": "D:\\platform-tools\\platform-tools\\adb.exe" }
```

### py-config.json（自动生成）
```json
{ "pythonPath": "C:\\Program Files\\Python312\\python.exe" }
```

## release-checklist

- [ ] ADB 路径通过 UI 配置（点击右上角 ⚙ 配置ADB）
- [ ] Python 路径通过 UI 配置（测试控制 → py 标签 → 配置 Python）
- [ ] devices.json 中设备 IP 可访问
- [ ] hysyun/ 下每设备文件夹包含所需脚本
- [ ] 运行 `npm run build` 生成 exe
- [ ] 将 `dist/HYS_Device_Manager.exe` 复制到目标电脑
