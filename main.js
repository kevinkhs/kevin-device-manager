const { app, BrowserWindow, ipcMain, shell, dialog, Menu } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

// Enable remote debugging for DevTools
app.commandLine.appendSwitch('remote-debugging-port', '9222');

// Remove default menu bar
Menu.setApplicationMenu(null);

// Resolve paths for both dev and packaged modes
const RESOURCES = app.isPackaged ? process.resourcesPath : __dirname;
const DEVICES_FILE = path.join(RESOURCES, 'devices.json');
const HYSYUN_DIR = path.join(RESOURCES, 'hysyun');

// Script & result folder helpers (sh → sh/, py → py/, results → sh_result/ py_result/)
function scriptSubDir(ext) { return ext === '.py' ? 'py' : 'sh'; }
function resultSubDir(ext) { return ext === '.py' ? 'py_result' : 'sh_result'; }
function getScriptDir(device, ext) { return path.join(HYSYUN_DIR, device, scriptSubDir(ext)); }
function getResultDir(device, ext) { return path.join(HYSYUN_DIR, device, resultSubDir(ext)); }

// ── ADB Config ──────────────────────────────────────────────
const ADB_CONFIG_FILE = path.join(RESOURCES, 'adb-config.json');
let ADB_PATH = '';

function getAdbPath() { return ADB_PATH; }

function loadAdbPath() {
  // 1. Try config file
  try {
    if (fs.existsSync(ADB_CONFIG_FILE)) {
      const cfg = JSON.parse(fs.readFileSync(ADB_CONFIG_FILE, 'utf-8'));
      if (cfg.adbPath && fs.existsSync(cfg.adbPath)) {
        ADB_PATH = cfg.adbPath;
        return;
      }
    }
  } catch (_) {}

  // 2. Try default path (keep backward compat)
  const legacyPath = 'D:\\platform-tools\\platform-tools\\adb.exe';
  if (fs.existsSync(legacyPath)) {
    ADB_PATH = legacyPath;
    return;
  }

  // 3. Try 'adb' on PATH
  try {
    const which = require('child_process').execSync('where adb 2>nul', { encoding: 'utf-8' });
    const lines = which.trim().split('\n');
    if (lines.length > 0 && lines[0].trim()) {
      ADB_PATH = lines[0].trim();
      return;
    }
  } catch (_) {}

  // 4. Not found
  ADB_PATH = '';
}

function saveAdbPath(p) {
  try {
    fs.writeFileSync(ADB_CONFIG_FILE, JSON.stringify({ adbPath: p }, null, 2), 'utf-8');
    ADB_PATH = p;
    return true;
  } catch (e) {
    return false;
  }
}

// ── Python Config ──────────────────────────────────────────
const PY_CONFIG_FILE = path.join(RESOURCES, 'py-config.json');
let PYTHON_PATH = '';

function loadPythonPath() {
  try {
    if (fs.existsSync(PY_CONFIG_FILE)) {
      const cfg = JSON.parse(fs.readFileSync(PY_CONFIG_FILE, 'utf-8'));
      if (cfg.pythonPath && fs.existsSync(cfg.pythonPath)) {
        PYTHON_PATH = cfg.pythonPath;
        return;
      }
    }
  } catch (_) {}
  // Try 'python' on PATH
  try {
    const which = require('child_process').execSync('where python 2>nul', { encoding: 'utf-8' });
    const lines = which.trim().split('\n');
    if (lines.length > 0 && lines[0].trim()) {
      PYTHON_PATH = lines[0].trim();
      return;
    }
  } catch (_) {}
  PYTHON_PATH = '';
}

function savePythonPath(p) {
  try {
    fs.writeFileSync(PY_CONFIG_FILE, JSON.stringify({ pythonPath: p }, null, 2), 'utf-8');
    PYTHON_PATH = p;
    return true;
  } catch (e) { return false; }
}

loadPythonPath();

// ── Pythonw helper (Windows GUI subsystem, no console window ever) ──
function getPythonwPath() {
  if (!PYTHON_PATH) return '';
  if (process.platform !== 'win32') return PYTHON_PATH;
  // Replace python.exe → pythonw.exe (same dir, same Python, but GUI subsystem = no console)
  const pythonw = PYTHON_PATH.replace(/python\.exe$/i, 'pythonw.exe');
  if (fs.existsSync(pythonw)) return pythonw;
  // If pythonw.exe not found, fall back to python.exe (with windowsHide)
  return PYTHON_PATH;
}

function loadDevices() {
  try { return JSON.parse(fs.readFileSync(DEVICES_FILE, 'utf-8')); }
  catch (_) { return { '116': '192.168.0.116:5566' }; }
}
function saveDevices(devs) {
  fs.writeFileSync(DEVICES_FILE, JSON.stringify(devs, null, 2), 'utf-8');
}
let DEVICES = loadDevices();
const DEVICE_LOG_DIR = '/data/local/tmp/hys';

// Load ADB path on startup
loadAdbPath();

// ── Adb helper ──────────────────────────────────────────────
function adb(args, timeout = 15000) {
  if (!ADB_PATH) {
    return Promise.reject(new Error('ADB 未配置，请点击页面右上角"配置ADB"按钮选择 adb.exe 路径'));
  }
  return new Promise((resolve, reject) => {
    const child = execFile(ADB_PATH, args, { timeout, maxBuffer: 50 * 1024 * 1024, windowsHide: true });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    child.on('close', (code) => {
      if (code === 0) resolve(stdout.trim());
      else reject(new Error(stderr.trim() || stdout.trim() || `exit ${code}`));
    });
    child.on('error', (err) => reject(err));
  });
}

function adbShell(device, cmd, timeout = 15000) {
  return adb(['-s', device, 'shell', cmd], timeout);
}

// ── IPC Handlers ────────────────────────────────────────────

// Get raw adb devices list
ipcMain.handle('adb:devices', async () => {
  try {
    const out = await adb(['devices', '-l']);
    return { ok: true, data: out };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// Connect to a device
ipcMain.handle('adb:connect', async (_e, target) => {
  const ip = DEVICES[target];
  if (!ip) return { ok: false, error: `Unknown device: ${target}` };
  try {
    const out = await adb(['-s', ip, 'connect', ip]);
    return { ok: true, data: out };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// Disconnect a device
ipcMain.handle('adb:disconnect', async (_e, target) => {
  const ip = DEVICES[target];
  if (!ip) return { ok: false, error: `Unknown device: ${target}` };
  try {
    const out = await adb(['disconnect', ip]);
    return { ok: true, data: out };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// Execute shell command on device
ipcMain.handle('adb:shell', async (_e, target, cmd) => {
  const ip = DEVICES[target];
  if (!ip) return { ok: false, error: `Unknown device: ${target}` };
  try {
    const out = await adbShell(ip, cmd);
    return { ok: true, data: out };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// Get aggregated device status
ipcMain.handle('device:status', async (_e, target) => {
  const ip = DEVICES[target];
  if (!ip) return { ok: false, error: `Unknown device: ${target}` };

  const status = {
    target,
    ip,
    connected: false,
    model: '',
    androidVersion: '',
    uptime: '',
    processes: [],
    memTotal: '',
    memAvailable: '',
    logFiles: [],
    logSizes: {},
  };

  try {
    // Check if device is connected (don't auto-connect)
    let alreadyConnected = false;
    try {
      const devList = await adb(['devices']);
      alreadyConnected = devList.includes(ip) && devList.includes('device');
    } catch (_) {}

    if (!alreadyConnected) {
      status.connected = false;
      status.error = 'Device not connected';
      return { ok: true, data: status };
    }

    // Check connectivity — try a simple command
    const buildProp = await adbShell(ip, 'getprop ro.product.model; getprop ro.build.version.release');
    status.connected = true;
    const lines = buildProp.split('\n').filter(Boolean);
    status.model = lines[0] || '';
    status.androidVersion = lines[1] || '';

    // Uptime
    try { status.uptime = await adbShell(ip, 'uptime'); } catch (_) {}

    // Memory
    try {
      const mem = await adbShell(ip, 'cat /proc/meminfo | grep -E "MemTotal|MemAvailable"');
      const m = mem.split('\n');
      status.memTotal = m[0] || '';
      status.memAvailable = m[1] || '';
    } catch (_) {}

    // Running test processes (filter out daemon scripts)
    try {
      const ps = await adbShell(ip, 'ps -ef | grep "/data/local/tmp/hys/" | grep -v grep');
      if (ps) {
        status.processes = ps.split('\n')
          .map((line) => {
            const parts = line.trim().split(/\s+/);
            const pid = parts[1] || '';
            const stime = parts[4] || '';
            const script = parts.slice(7).join(' ') || '';
            return { pid, stime, script: script.replace('/data/local/tmp/hys/', '') };
          })
          .filter(p => !p.script.includes('autostart.sh') && !p.script.includes('network_guard.sh'));
      }
    } catch (_) {}

    // Log file list and sizes
    try {
      const ls = await adbShell(ip, `ls -lh ${DEVICE_LOG_DIR}/*.log ${DEVICE_LOG_DIR}/*.sh 2>/dev/null`);
      if (ls) {
        status.logFiles = ls.split('\n').filter(Boolean);
      }
    } catch (_) {}

    // Individual log sizes as numbers
    try {
      const du = await adbShell(ip, `du -sh ${DEVICE_LOG_DIR}/ 2>/dev/null`);
      status.totalSize = du ? du.split('\t')[0] : '0';
    } catch (_) {}

  } catch (e) {
    status.connected = false;
    status.error = e.message;
  }

  return { ok: true, data: status };
});

// Pull logs from device
ipcMain.handle('logs:pull', async (event, target) => {
  const ip = DEVICES[target];
  if (!ip) return { ok: false, error: `Unknown device: ${target}` };

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const localDir = path.join(getResultDir(target, '.sh'), `hys_logs_${timestamp}`);
  const steps = [];
  let progress = 0;

  const report = (msg, pct) => {
    progress = pct;
    steps.push(msg);
    event.sender.send('logs:pull:progress', { progress, steps, currentStep: msg });
  };

  try {
    // Step 1: Ensure connected
    report('Connecting to device...', 5);
    await adb(['-s', ip, 'connect', ip]);

    // Step 2: Create local dir
    report('Creating local directory...', 10);
    fs.mkdirSync(localDir, { recursive: true });

    // Step 3: Pull hys logs
    report('Pulling HYS test logs...', 20);
    try {
      await adb(['-s', ip, 'pull', DEVICE_LOG_DIR, localDir], 120000);
    } catch (e) {
      report(`Warning: HYS pull had issues — ${e.message}`, 40);
    }

    // Step 4: Pull logcat
    report('Pulling logcat...', 60);
    try {
      const logcat = await adbShell(ip, 'logcat -d', 30000);
      fs.writeFileSync(path.join(localDir, 'logcat_final.log'), logcat);
    } catch (_) {
      report('Warning: logcat pull failed', 70);
    }

    // Step 5: System state snapshot
    report('Collecting system state...', 80);
    const snapLines = [];
    snapLines.push('=== Final System State ===');
    snapLines.push(`Date: ${new Date().toISOString()}`);
    snapLines.push(`Device: ${ip}`);
    try { snapLines.push(`Uptime: ${await adbShell(ip, 'uptime')}`); } catch (_) {}
    try { snapLines.push(`Memory:\n${await adbShell(ip, 'cat /proc/meminfo | head -5')}`); } catch (_) {}
    try { snapLines.push(`Storage:\n${await adbShell(ip, 'df -h /data')}`); } catch (_) {}
    try { snapLines.push(`Processes:\n${await adbShell(ip, 'ps -A | grep -i huaxi')}`); } catch (_) {}
    fs.writeFileSync(path.join(localDir, 'system_state_final.txt'), snapLines.join('\n'));

    // Done
    report('Pull complete!', 100);

    return {
      ok: true,
      data: {
        localDir,
        steps,
        fileCount: fs.readdirSync(localDir).length,
      },
    };
  } catch (e) {
    return { ok: false, error: e.message, steps, localDir };
  }
});

// Pull logs from device (custom paths)
ipcMain.handle('logs:pull:custom', async (event, target, remotePaths, customLocalDir) => {
  const ip = DEVICES[target];
  if (!ip) return { ok: false, error: `Unknown device: ${target}` };
  if (!remotePaths || remotePaths.length === 0) {
    return { ok: false, error: 'No remote paths specified' };
  }

  const timestamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const localDir = customLocalDir || path.join(getResultDir(target, '.sh'), `custom_logs_${timestamp}`);
  const steps = [];
  const errors = [];
  let progress = 0;

  const report = (msg, pct) => {
    progress = pct;
    steps.push(msg);
    event.sender.send('logs:pull:progress', { progress, steps, currentStep: msg });
  };

  try {
    // Step 1: Connect
    report(`Connecting to ${ip}...`, 5);
    await adb(['-s', ip, 'connect', ip]);

    // Step 2: Create local dir
    report(`Creating ${localDir}...`, 10);
    fs.mkdirSync(localDir, { recursive: true });

    // Step 3: Pull each remote path
    const total = remotePaths.length;
    for (let i = 0; i < total; i++) {
      const remotePath = remotePaths[i].trim();
      if (!remotePath) continue;

      const baseProgress = 10;
      const perItemPct = 85 / total;
      const pct = Math.round(baseProgress + perItemPct * (i + 1));

      report(`Pulling ${remotePath}...`, pct);
      try {
        // Create subdirectory in localDir to mirror the remote path structure
        // Strip leading / and replace remaining / with _ for flat structure
        const safeName = remotePath.replace(/^\/+/, '').replace(/[\/\\:*?"<>|]/g, '_');
        const dest = path.join(localDir, safeName);
        await adb(['-s', ip, 'pull', remotePath, dest], 120000);
      } catch (e) {
        errors.push(`${remotePath}: ${e.message}`);
        report(`Warning: failed to pull ${remotePath} — ${e.message}`, pct);
      }
    }

    // Done
    report('Custom pull complete!', 100);

    const fileCount = fs.existsSync(localDir) ? fs.readdirSync(localDir).length : 0;

    return {
      ok: true,
      data: {
        localDir,
        steps,
        fileCount,
        errors: errors.length > 0 ? errors : undefined,
      },
    };
  } catch (e) {
    return { ok: false, error: e.message, steps, localDir, errors };
  }
});

// Read a file from local hysyun/{device}/ subfolders
ipcMain.handle('logs:read', async (_e, target, filename) => {
  const base = path.join(HYSYUN_DIR, target);
  // Search subfolders for the file
  for (const sub of ['sh', 'py', 'sh_result', 'py_result']) {
    const filePath = path.join(base, sub, filename);
    if (fs.existsSync(filePath)) {
      try {
        const content = fs.readFileSync(filePath, 'utf-8');
        return { ok: true, data: content };
      } catch (e) {
        return { ok: false, error: e.message };
      }
    }
  }
  return { ok: false, error: `File not found: ${filename}` };
});

// Read test result summary from device (maps script → summary file)
ipcMain.handle('results:read', async (_e, target, scriptName) => {
  // .py scripts: read local output log from py_result/
  if (scriptName.endsWith('.py')) {
    const logFile = path.join(getResultDir(target, '.py'), scriptName.replace(/\.py$/, '_output.log'));
    try {
      if (fs.existsSync(logFile)) {
        const content = fs.readFileSync(logFile, 'utf-8');
        return { ok: true, data: { content: content || '(无数据)', file: logFile, local: true } };
      }
      return { ok: true, data: { content: '(尚未产生日志，请先启动脚本)', file: logFile, local: true } };
    } catch (e) {
      return { ok: false, error: e.message };
    }
  }

  const ip = DEVICES[target];
  if (!ip) return { ok: false, error: `Unknown device: ${target}` };
  // Map xxx_test.sh → xxx_summary.log (or xxx_result.txt for weak_network)
  const base = scriptName.replace(/\.sh$/, '');
  let summaryFile;
  if (base === 'weak_network_test') {
    summaryFile = 'weak_network_result.txt';
  } else {
    summaryFile = base.replace(/_test$/, '_summary.log');
  }
  try {
    // Check if device is connected first
    const devList = await adb(['devices']);
    if (!devList.includes(ip)) {
      return { ok: false, error: '设备未连接，请先在设备面板点击"连接"' };
    }
    const content = await adbShell(ip, `cat ${DEVICE_LOG_DIR}/${summaryFile} 2>/dev/null`);
    return { ok: true, data: { content: content || '(无数据)', file: summaryFile } };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// List files in local hysyun/{device}/ subfolders
ipcMain.handle('logs:list', async (_e, target) => {
  const base = path.join(HYSYUN_DIR, target);
  try {
    if (!fs.existsSync(base)) return { ok: true, data: [] };
    const results = [];
    for (const sub of ['sh', 'py', 'sh_result', 'py_result']) {
      const subDir = path.join(base, sub);
      if (fs.existsSync(subDir)) {
        const files = fs.readdirSync(subDir);
        for (const f of files) {
          results.push({ name: f, subfolder: sub });
        }
      }
    }
    return { ok: true, data: results };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// Query process status by PID
ipcMain.handle('process:query', async (_e, target, pid) => {
  const ip = DEVICES[target];
  if (!ip) return { ok: false, error: `Unknown device: ${target}` };
  try {
    // Check connection
    const devList = await adb(['devices']);
    if (!devList.includes(ip)) {
      return { ok: false, error: '设备未连接' };
    }
    // Android ps: use grep to find the PID line
    const out = await adbShell(ip, `ps | grep -E '^[^ ]+[ ]+${pid} ' || echo NOT_FOUND`);
    if (out.includes('NOT_FOUND') || !out.trim()) {
      return { ok: true, data: { running: false, info: `PID ${pid} 不存在或已停止` } };
    }
    return { ok: true, data: { running: true, info: out.trim() } };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// Kill a process on device
ipcMain.handle('device:kill', async (_e, target, pidOrScript) => {
  const ip = DEVICES[target];
  if (!ip) return { ok: false, error: `Unknown device: ${target}` };

  // Local Python process — kill by PID + window title cleanup
  if (typeof pidOrScript === 'string' && pidOrScript.endsWith('.py')) {
    const key = `${target}-${pidOrScript}`;
    const procInfo = runningPyProcs.get(key);
    if (procInfo) {
      try { procInfo.child.kill('SIGTERM'); } catch (_) {}
      try { require('child_process').execSync(`taskkill /PID ${procInfo.pid} /F 2>nul`); } catch (_) {}
      try { require('child_process').execSync(`taskkill /FI "WINDOWTITLE eq ${procInfo.winTitle}" /F 2>nul`); } catch (_) {}
      runningPyProcs.delete(key);
      return { ok: true };
    }
    return { ok: false, error: 'Process not found (may have already exited)' };
  }

  // Device process — kill via adb
  try {
    await adbShell(ip, `kill -9 ${pidOrScript}`);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// Push a script to device (from hysyun/{device}/sh/)
ipcMain.handle('script:push', async (_e, target, scriptName) => {
  const ip = DEVICES[target];
  if (!ip) return { ok: false, error: `Unknown device: ${target}` };
  const localPath = path.join(getScriptDir(target, '.sh'), scriptName);
  if (!fs.existsSync(localPath)) {
    return { ok: false, error: `Script not found: ${localPath}` };
  }
  try {
    // Ensure device is connected
    await adb(['-s', ip, 'connect', ip]);
    // Ensure hys directory exists
    await adbShell(ip, `mkdir -p ${DEVICE_LOG_DIR} && chmod 777 ${DEVICE_LOG_DIR}`);
    // Push and make executable (overwrites existing)
    await adb(['-s', ip, 'push', localPath, `${DEVICE_LOG_DIR}/${scriptName}`]);
    await adbShell(ip, `chmod 755 ${DEVICE_LOG_DIR}/${scriptName}`);
    return { ok: true, data: `${scriptName} → ${ip}` };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// Delete a script from local device folder
ipcMain.handle('script:delete', async (_e, target, scriptName) => {
  const ext = scriptName.endsWith('.py') ? '.py' : '.sh';
  const localPath = path.join(getScriptDir(target, ext), scriptName);
  try {
    if (fs.existsSync(localPath)) fs.unlinkSync(localPath);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// Check if a script exists on device
ipcMain.handle('script:check', async (_e, target, scriptName) => {
  // .py scripts: check local file existence + running status
  if (scriptName.endsWith('.py')) {
    const localPath = path.join(getScriptDir(target, '.py'), scriptName);
    const exists = fs.existsSync(localPath);
    const key = `${target}-${scriptName}`;
    const running = runningPyProcs.has(key);
    return { ok: true, data: { exists, local: true, running } };
  }

  const ip = DEVICES[target];
  if (!ip) return { ok: false, error: `Unknown device: ${target}` };
  try {
    // First ensure connected
    const devList = await adb(['devices']);
    if (!devList.includes(ip)) {
      return { ok: true, data: { exists: false, reason: 'disconnected' } };
    }
    const out = await adbShell(ip, `test -f ${DEVICE_LOG_DIR}/${scriptName} && echo yes || echo no`);
    return { ok: true, data: { exists: out.trim() === 'yes' } };
  } catch (e) {
    return { ok: true, data: { exists: false, reason: e.message } };
  }
});

// ── Local Python process tracking ──────────────────────────
const runningPyProcs = new Map(); // key: 'target-scriptName' → { winTitle, logFile }

// Start a test script
ipcMain.handle('test:start', async (_e, target, scriptName) => {
  const ip = DEVICES[target];
  if (!ip) return { ok: false, error: `Unknown device: ${target}` };

  // .py scripts run locally on the computer
  if (scriptName.endsWith('.py')) {
    if (!PYTHON_PATH) {
      return { ok: false, error: 'Python 未配置，请在测试控制页点击"配置 Python"' };
    }
    const scriptPath = path.join(getScriptDir(target, '.py'), scriptName);
    if (!fs.existsSync(scriptPath)) {
      return { ok: false, error: `Script not found: ${scriptPath}` };
    }

    const resultDir = getResultDir(target, '.py');
    fs.mkdirSync(resultDir, { recursive: true });
    const logFile = path.join(resultDir, scriptName.replace(/\.py$/, '_output.log'));
    const key = `${target}-${scriptName}`;
    const winTitle = `HYS_${target}_${scriptName.replace('.py', '')}`;

    // Kill existing same-key process if any
    if (runningPyProcs.has(key)) {
      try { runningPyProcs.get(key).child.kill('SIGTERM'); } catch (_) {}
      try { require('child_process').execSync(`taskkill /FI "WINDOWTITLE eq ${winTitle}" /F 2>nul`); } catch (_) {}
      runningPyProcs.delete(key);
    }

    try {
      const { spawn } = require('child_process');

      // Use pythonw.exe on Windows — it's the GUI subsystem Python that NEVER
      // allocates a console window, unlike python.exe which is a console binary.
      const pythonExe = getPythonwPath() || PYTHON_PATH;

      const child = spawn(pythonExe, ['-u', scriptPath, ip, ADB_PATH], {
        windowsHide: true,
        env: { ...process.env, PYTHONUNBUFFERED: '1' },
        stdio: ['ignore', 'pipe', 'pipe']
      });
      // Use pipe stdio so windowsHide actually works on Windows (raw fd bypasses CREATE_NO_WINDOW).
      // Pipe output to the log file via a WriteStream — append mode so restart doesn't overwrite.
      const isRestart = fs.existsSync(logFile);
      const logStream = fs.createWriteStream(logFile, { flags: 'a' });
      if (isRestart) {
        logStream.write(`\n${'═'.repeat(60)}\n`);
        logStream.write(`=== Restarted at ${new Date().toISOString()} ===\n`);
        logStream.write(`${'═'.repeat(60)}\n\n`);
      }
      child.stdout.pipe(logStream);
      child.stderr.pipe(logStream);
      const pid = child.pid;
      const startTime = new Date().toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
      child.unref();

      child.on('close', () => {
        if (runningPyProcs.get(key)) runningPyProcs.delete(key);
      });

      runningPyProcs.set(key, { pid, startTime, winTitle, logFile, child });

      return { ok: true, data: { pid, local: true, logFile, startTime } };
    } catch (e) {
      runningPyProcs.delete(key);
      return { ok: false, error: e.message };
    }
  }

  // .sh scripts run on the device
  try {
    const cmd = `sh ${DEVICE_LOG_DIR}/${scriptName} >> ${DEVICE_LOG_DIR}/autostart.log 2>&1 &`;
    await adbShell(ip, cmd);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// Open local folder
ipcMain.handle('shell:open', async (_e, dirPath) => {
  try {
    await shell.openPath(dirPath);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// Check if adb exists
ipcMain.handle('adb:check', async () => {
  const exists = ADB_PATH && fs.existsSync(ADB_PATH);
  return { ok: true, data: { path: ADB_PATH, exists } };
});

// Get current ADB path
ipcMain.handle('adb:get-path', async () => {
  return { ok: true, data: { path: ADB_PATH, exists: ADB_PATH && fs.existsSync(ADB_PATH) } };
});

// Set ADB path via file dialog
ipcMain.handle('adb:set-path', async () => {
  const result = await dialog.showOpenDialog({
    title: '选择 adb.exe 路径',
    filters: [{ name: 'ADB Executable', extensions: ['exe'] }],
    properties: ['openFile'],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { ok: false, error: 'cancelled' };
  }

  const chosen = result.filePaths[0];
  const saved = saveAdbPath(chosen);

  if (!saved) {
    return { ok: false, error: 'Failed to save ADB config' };
  }

  return { ok: true, data: { path: ADB_PATH, exists: fs.existsSync(ADB_PATH) } };
});

// ── Python IPC ────────────────────────────────────────────
ipcMain.handle('py:get-path', async () => {
  const exists = PYTHON_PATH && fs.existsSync(PYTHON_PATH);
  return { ok: true, data: { path: PYTHON_PATH, exists } };
});

ipcMain.handle('py:set-path', async () => {
  const result = await dialog.showOpenDialog({
    title: '选择 python.exe 路径',
    filters: [{ name: 'Python Executable', extensions: ['exe'] }],
    properties: ['openFile'],
  });
  if (result.canceled || result.filePaths.length === 0) {
    return { ok: false, error: 'cancelled' };
  }
  const chosen = result.filePaths[0];
  const saved = savePythonPath(chosen);
  if (!saved) return { ok: false, error: 'Failed to save Python config' };
  return { ok: true, data: { path: PYTHON_PATH, exists: fs.existsSync(PYTHON_PATH) } };
});

ipcMain.handle('py:check', async () => {
  if (!PYTHON_PATH) return { ok: true, data: { found: false, version: '' } };
  try {
    const version = await new Promise((resolve, reject) => {
      const child = execFile(PYTHON_PATH, ['--version'], { timeout: 10000, windowsHide: true });
      let out = '';
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (out += d));
      child.on('close', (code) => {
        if (code === 0) resolve(out.trim());
        else reject(new Error(`exit ${code}`));
      });
      child.on('error', reject);
    });
    return { ok: true, data: { found: true, version, path: PYTHON_PATH } };
  } catch (e) {
    return { ok: true, data: { found: false, version: '', error: e.message } };
  }
});

// List all configured devices
ipcMain.handle('device:list', async () => {
  DEVICES = loadDevices();
  const list = Object.entries(DEVICES).map(([name, ip]) => ({ name, ip }));
  return { ok: true, data: list };
});

// Add a new device
ipcMain.handle('device:add', async (_e, name, ip) => {
  if (!name || !ip) return { ok: false, error: 'Name and IP required' };
  DEVICES = loadDevices();
  if (DEVICES[name]) return { ok: false, error: `Device "${name}" already exists` };
  DEVICES[name] = ip;
  saveDevices(DEVICES);
  // Create per-device folder structure
  for (const sub of ['sh', 'py', 'sh_result', 'py_result']) {
    const d = path.join(HYSYUN_DIR, name, sub);
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  }
  return { ok: true, data: { name, ip } };
});

// Remove a device
ipcMain.handle('device:remove', async (_e, name) => {
  DEVICES = loadDevices();
  if (!DEVICES[name]) return { ok: false, error: `Device "${name}" not found` };
  delete DEVICES[name];
  saveDevices(DEVICES);
  // Also delete the device's script folder
  const deviceDir = path.join(HYSYUN_DIR, name);
  if (fs.existsSync(deviceDir)) {
    try { fs.rmSync(deviceDir, { recursive: true, force: true }); } catch (_) {}
  }
  return { ok: true, data: { name } };
});

// List test scripts for a specific device from hysyun/{device}/sh/ or hysyun/{device}/py/
ipcMain.handle('scripts:list', async (_e, deviceName, ext) => {
  const filterExt = ext || '.sh';
  const scriptsDir = getScriptDir(deviceName || '', filterExt);
  try {
    if (!fs.existsSync(scriptsDir)) {
      fs.mkdirSync(scriptsDir, { recursive: true });
      return { ok: true, data: [] };
    }
    const files = fs.readdirSync(scriptsDir);
    const testScripts = files
      .filter(f => f.endsWith(filterExt))
      .map(f => ({ name: f, path: path.join(scriptsDir, f) }));
    return { ok: true, data: testScripts };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

// Import a script file from local computer to device folder
ipcMain.handle('script:import', async (_e, deviceName) => {
  const deviceBase = path.join(HYSYUN_DIR, deviceName);
  // Ensure all subdirs exist
  for (const sub of ['sh', 'py', 'sh_result', 'py_result']) {
    const d = path.join(deviceBase, sub);
    if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true });
  }

  const result = await dialog.showOpenDialog({
    title: `导入脚本到 .${deviceName}`,
    filters: [{ name: 'Scripts', extensions: ['sh', 'py'] }],
    properties: ['openFile', 'multiSelections'],
  });

  if (result.canceled || result.filePaths.length === 0) {
    return { ok: false, error: 'cancelled' };
  }

  const imported = [];
  for (const src of result.filePaths) {
    const name = path.basename(src);
    const ext = name.endsWith('.py') ? '.py' : '.sh';
    const dest = path.join(getScriptDir(deviceName, ext), name);
    fs.copyFileSync(src, dest);
    imported.push(name);
  }
  return { ok: true, data: imported };
});

// ── Window ─────────────────────────────────────────────────
function createWindow() {
  const win = new BrowserWindow({
    width: 1366,
    height: 860,
    minWidth: 1024,
    minHeight: 640,
    title: 'HYS Device Manager',
    backgroundColor: '#0d1117',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });

  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
}

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  // Kill all tracked Python child processes before quitting
  for (const [key, info] of runningPyProcs) {
    try { info.child.kill('SIGTERM'); } catch (_) {}
    try { require('child_process').execSync(`taskkill /PID ${info.pid} /F 2>nul`); } catch (_) {}
    runningPyProcs.delete(key);
  }
  app.quit();
});

// Also clean up on before-quit (covers Cmd-Q, menu quit, etc.)
app.on('before-quit', () => {
  for (const [key, info] of runningPyProcs) {
    try { info.child.kill('SIGTERM'); } catch (_) {}
    try { require('child_process').execSync(`taskkill /PID ${info.pid} /F 2>nul`); } catch (_) {}
    runningPyProcs.delete(key);
  }
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
