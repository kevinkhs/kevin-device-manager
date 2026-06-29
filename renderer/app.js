// ── State ──────────────────────────────────────────────────
const state = {
  deviceList: [],     // [{name, ip}, ...]
  deviceData: {},     // {name: statusData, ...}
  autoRefresh: true,
  refreshTimer: null,
  scripts: [],
  scriptType: 'sh',
  ctrlDevice: null,
  _scriptStatus: {},
};

// ── Init ───────────────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  setupTabs();
  await loadDevices();
  await loadScripts(state.ctrlDevice);
  renderDeviceCards();
  renderDeviceTabs();
  renderPullButtons();
  renderCustomDeviceSelect();
  renderLogSelects();
  buildControlGrid();
  setupButtons();
  await checkAdbStatus();
  await refreshAll();
  state.refreshTimer = setInterval(() => {
    if (state.autoRefresh) refreshAll();
  }, 30000);
});

// ── Device Loading ─────────────────────────────────────────
async function loadDevices() {
  const r = await window.electronAPI.deviceList();
  if (r.ok) state.deviceList = r.data;
  if (state.deviceList.length > 0 && !state.ctrlDevice) {
    state.ctrlDevice = state.deviceList[0].name;
  }
}

function showAddForm() {
  document.getElementById('add-device-form').classList.remove('hidden');
  document.getElementById('new-device-name').focus();
}

async function confirmAddDevice() {
  const name = document.getElementById('new-device-name').value.trim();
  const ip = document.getElementById('new-device-ip').value.trim();
  if (!name || !ip) { alert('请填写设备名和IP'); return; }
  const r = await window.electronAPI.deviceAdd(name, ip);
  if (r.ok) {
    document.getElementById('add-device-form').classList.add('hidden');
    document.getElementById('new-device-name').value = '';
    document.getElementById('new-device-ip').value = '';
    await loadDevices();
    renderDeviceCards();
    renderDeviceTabs();
    renderPullButtons();
    renderCustomDeviceSelect();
    renderLogSelects();
    renderProcDeviceSelect();
    buildControlGrid();
    await refreshAll();
  } else {
    alert(`添加失败: ${r.error}`);
  }
}

async function removeDevice(name) {
  if (!confirm(`确认删除设备 "${name}"? 此操作不可撤销。`)) return;
  const r = await window.electronAPI.deviceRemove(name);
  if (r.ok) {
    await loadDevices();
    if (state.ctrlDevice === name && state.deviceList.length > 0) {
      state.ctrlDevice = state.deviceList[0].name;
    }
    renderDeviceCards();
    renderDeviceTabs();
    renderPullButtons();
    renderLogSelects();
    renderProcDeviceSelect();
    buildControlGrid();
    await refreshAll();
  } else {
    alert(`删除失败: ${r.error}`);
  }
}

// ── Rendering ──────────────────────────────────────────────
function renderDeviceCards() {
  const container = document.getElementById('devices-container');
  if (state.deviceList.length === 0) {
    container.innerHTML = '<div class="proc-empty">暂无设备，点击"+ 添加"</div>';
    return;
  }
  container.innerHTML = state.deviceList.map(d => `
    <div class="device-card" id="card-${d.name}">
      <div class="device-header">
        <span class="device-name">.${d.name}</span>
        <span class="device-ip">${d.ip}</span>
        <span class="status-dot" id="dot-${d.name}"></span>
        <button class="btn-del-device" data-name="${d.name}" title="删除设备">×</button>
      </div>
      <div class="device-info" id="info-${d.name}">
        <div class="info-row"><span class="label">状态:</span><span class="value" id="conn-${d.name}">-</span></div>
        <div class="info-row"><span class="label">型号:</span><span class="value" id="model-${d.name}">-</span></div>
        <div class="info-row"><span class="label">运行:</span><span class="value" id="uptime-${d.name}">-</span></div>
        <div class="info-row"><span class="label">内存:</span><span class="value" id="mem-${d.name}">-</span></div>
        <div class="info-row"><span class="label">日志:</span><span class="value" id="size-${d.name}">-</span></div>
      </div>
      <div class="device-actions">
        <button class="btn btn-connect" data-target="${d.name}" data-action="connect">连接</button>
        <button class="btn btn-disconnect" data-target="${d.name}" data-action="disconnect">断开</button>
      </div>
    </div>
  `).join('');

  // Bind delete buttons
  container.querySelectorAll('.btn-del-device').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      removeDevice(btn.dataset.name);
    });
  });

  // Render process sections
  const procList = document.getElementById('process-list');
  procList.innerHTML = state.deviceList.map(d => `
    <div class="process-section" id="proc-${d.name}">
      <h3>.${d.name}</h3>
      <div class="proc-entries" id="proc-entries-${d.name}"></div>
    </div>
  `).join('');
}

function renderDeviceTabs() {
  const tabs = document.getElementById('ctrl-device-tabs');
  if (state.deviceList.length === 0) {
    tabs.innerHTML = '<span class="proc-empty">暂无设备</span>';
    return;
  }
  tabs.innerHTML = state.deviceList.map((d, i) => `
    <button class="device-tab ${d.name === state.ctrlDevice ? 'active' : ''}" data-ctrl-device="${d.name}">
      .${d.name} (${d.ip})
    </button>
  `).join('');

  tabs.querySelectorAll('.device-tab').forEach(tab => {
    tab.addEventListener('click', () => switchDevice(tab.dataset.ctrlDevice));
  });
}

function renderPullButtons() {
  const actions = document.querySelector('.pull-actions');
  if (!actions) return;
  actions.innerHTML = state.deviceList.map(d => `
    <button class="btn btn-primary btn-lg" data-pull="${d.name}">拉取 .${d.name} 日志</button>
  `).join('');
}

function renderCustomDeviceSelect() {
  const sel = document.getElementById('custom-pull-device');
  if (!sel) return;
  sel.innerHTML = state.deviceList.map(d =>
    `<option value="${d.name}">.${d.name} (${d.ip})</option>`
  ).join('');
  // Auto-generate local dir when device changes
  updateCustomLocalDir();
}

function updateCustomLocalDir() {
  const device = document.getElementById('custom-pull-device')?.value;
  const input = document.getElementById('custom-pull-localdir');
  if (!input || !device) return;
  const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  input.placeholder = `C:\\work\\hardware\\hys_logs_${device}_${ts}\\`;
}

function renderLogSelects() {
  const sel = document.getElementById('log-device-select');
  if (!sel) return;
  sel.innerHTML = state.deviceList.map(d =>
    `<option value="${d.name}">.${d.name}</option>`
  ).join('');
}

// ── Script Loading ────────────────────────────────────────
async function loadScripts(deviceName) {
  const name = deviceName || state.ctrlDevice;
  if (!name) { state.scripts = []; return; }
  const ext = '.' + state.scriptType;
  const r = await window.electronAPI.scriptsList(name, ext);
  state.scripts = r.ok ? r.data.map(s => s.name) : [];
}

async function importScript() {
  if (!state.ctrlDevice) return;
  const r = await window.electronAPI.scriptImport(state.ctrlDevice);
  if (r.ok && r.data.length > 0) {
    await loadScripts(state.ctrlDevice);
    buildControlGrid();
  }
}

// ── Refresh All ───────────────────────────────────────────
async function refreshAll() {
  document.getElementById('status-text').textContent = '刷新中...';
  await Promise.all(state.deviceList.map(d => refreshDevice(d.name)));
  checkScriptsOnDevice();
  document.getElementById('status-text').textContent = '就绪';
  document.getElementById('status-time').textContent = new Date().toLocaleTimeString();
}

async function refreshDevice(name) {
  const r = await window.electronAPI.deviceStatus(name);
  if (r.ok) {
    state.deviceData[name] = r.data;
    updateDeviceCard(name, r.data);
    updateProcessList(name, r.data);
  }
}

// ── Update Device Card ─────────────────────────────────────
function updateDeviceCard(name, data) {
  const dot = document.getElementById(`dot-${name}`);
  if (dot) dot.className = data.connected ? 'status-dot online' : 'status-dot';

  const setVal = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val || '-'; };
  setVal(`conn-${name}`, data.connected ? '已连接' : (data.error || '未连接'));
  setVal(`model-${name}`, data.model);
  setVal(`uptime-${name}`, data.uptime);
  setVal(`size-${name}`, data.totalSize);

  const memTotal = data.memTotal ? data.memTotal.replace(/^MemTotal:\s*/, '').trim() : '-';
  const memAvail = data.memAvailable ? data.memAvailable.replace(/^MemAvailable:\s*/, '').trim() : '';
  setVal(`mem-${name}`, memAvail ? `${memAvail} / ${memTotal}` : memTotal);

  const card = document.getElementById(`card-${name}`);
  if (card) card.style.borderColor = data.connected ? '#3fb950' : 'var(--border)';

  const btnConnect = document.querySelector(`[data-target="${name}"][data-action="connect"]`);
  const btnDisconnect = document.querySelector(`[data-target="${name}"][data-action="disconnect"]`);
  if (btnConnect) btnConnect.style.display = data.connected ? 'none' : 'flex';
  if (btnDisconnect) btnDisconnect.style.display = data.connected ? 'flex' : 'none';
}

function updateProcessList(name, data) {
  const container = document.getElementById(`proc-entries-${name}`);
  if (!container) return;
  if (!data.processes || data.processes.length === 0) {
    container.innerHTML = '<div class="proc-empty">无运行中测试</div>';
    return;
  }
  container.innerHTML = data.processes.map(p => `
    <div class="proc-entry">
      <span class="script">${p.script.replace('.sh', '')}</span>
      <span class="meta">PID ${p.pid} | ${p.stime}</span>
      <button class="btn-kill" data-target="${name}" data-pid="${p.pid}">停止</button>
    </div>
  `).join('');

  container.querySelectorAll('.btn-kill').forEach(btn => {
    btn.addEventListener('click', async () => {
      if (confirm(`确认停止 .${btn.dataset.target} 上的进程 PID ${btn.dataset.pid}?`)) {
        await window.electronAPI.deviceKill(btn.dataset.target, btn.dataset.pid);
        setTimeout(() => refreshDevice(btn.dataset.target), 1000);
      }
    });
  });
}

// ── Tabs ──────────────────────────────────────────────────
function setupTabs() {
  document.querySelectorAll('.tab').forEach(tab => {
    tab.addEventListener('click', () => {
      document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));
      tab.classList.add('active');
      document.getElementById(`tab-${tab.dataset.tab}`).classList.add('active');
    });
  });
}

// ── ADB Config ────────────────────────────────────────────
async function checkAdbStatus() {
  const statusEl = document.getElementById('adb-status');
  if (!statusEl) return;
  try {
    const r = await window.electronAPI.adbGetPath();
    if (r.ok && r.data.exists) {
      statusEl.textContent = 'ADB: ✓';
      statusEl.className = 'adb-status ok';
      statusEl.title = r.data.path;
    } else {
      statusEl.textContent = 'ADB: ✗';
      statusEl.className = 'adb-status err';
      statusEl.title = r.data.path ? `未找到: ${r.data.path}` : '未配置';
    }
  } catch (_) {
    statusEl.textContent = 'ADB: ✗';
    statusEl.className = 'adb-status err';
  }
}

async function configAdb() {
  const r = await window.electronAPI.adbSetPath();
  if (r.ok) {
    await checkAdbStatus();
  } else if (r.error !== 'cancelled') {
    alert(`配置失败: ${r.error}`);
  }
}

// ── Buttons ───────────────────────────────────────────────
function setupButtons() {
  // Check script status manually
  document.getElementById('btn-check-status').addEventListener('click', async () => {
    const target = state.ctrlDevice;
    if (!target) return;
    document.getElementById('status-text').textContent = '检测脚本状态...';
    await refreshDevice(target);
    await checkScriptsOnDevice();
    document.getElementById('status-text').textContent = '就绪';
  });

  // Import script
  document.getElementById('btn-import-script').addEventListener('click', importScript);

  // Add device - show form
  document.getElementById('btn-add-device').addEventListener('click', showAddForm);
  document.getElementById('btn-confirm-add').addEventListener('click', confirmAddDevice);
  document.getElementById('btn-cancel-add').addEventListener('click', () => {
    document.getElementById('add-device-form').classList.add('hidden');
  });
  // Enter key in IP field triggers add
  document.getElementById('new-device-ip').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') confirmAddDevice();
  });

  // Connect / Disconnect (delegated on body since cards are dynamic)
  document.body.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action="connect"]');
    if (btn) {
      btn.disabled = true;
      const name = btn.dataset.target;
      await window.electronAPI.adbConnect(name);
      await refreshDevice(name);
      checkScriptsOnDevice();
      btn.disabled = false;
    }
  });
  document.body.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-action="disconnect"]');
    if (btn) {
      btn.disabled = true;
      const name = btn.dataset.target;
      await window.electronAPI.adbDisconnect(name);
      await refreshDevice(name);
      checkScriptsOnDevice();
      btn.disabled = false;
    }
  });

  // Load result
  document.getElementById('btn-load-log').addEventListener('click', loadLog);
  document.getElementById('btn-refresh-result').addEventListener('click', loadLog);
  document.getElementById('btn-prev-page').addEventListener('click', () => {
    if (resultCurrentPage > 1) showPage(resultCurrentPage - 1);
  });
  document.getElementById('btn-next-page').addEventListener('click', () => {
    if (resultCurrentPage < resultTotalPages) showPage(resultCurrentPage + 1);
  });

  // Pull buttons (delegated)
  document.body.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-pull]');
    if (btn) {
      await pullLogs(btn.dataset.pull);
    }
  });

  // Process query
  renderProcDeviceSelect();
  document.getElementById('btn-query-process').addEventListener('click', queryProcess);
  document.getElementById('proc-pid-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') queryProcess();
  });

  // Custom pull button
  document.getElementById('btn-custom-pull').addEventListener('click', pullCustom);

  // Auto-update local dir when device or paths change
  document.getElementById('custom-pull-device').addEventListener('change', updateCustomLocalDir);
  document.getElementById('custom-pull-paths').addEventListener('input', updateCustomLocalDir);

  // ADB config button
  document.getElementById('btn-config-adb').addEventListener('click', configAdb);

  // Script type tabs
  document.querySelectorAll('.script-type-tab').forEach(tab => {
    tab.addEventListener('click', () => switchScriptType(tab.dataset.type));
  });

  // Python env buttons
  document.getElementById('btn-check-py').addEventListener('click', checkPyStatus);
  document.getElementById('btn-config-py').addEventListener('click', configPython);

  // Pull progress listener
  window.electronAPI.onPullProgress(data => updatePullProgress(data));
}

function renderProcDeviceSelect() {
  const sel = document.getElementById('proc-device-select');
  if (!sel) return;
  sel.innerHTML = state.deviceList.map(d =>
    `<option value="${d.name}">.${d.name} (${d.ip})</option>`
  ).join('');
}

async function queryProcess() {
  const target = document.getElementById('proc-device-select').value;
  const pid = document.getElementById('proc-pid-input').value.trim();
  const result = document.getElementById('proc-result');
  if (!pid) { result.innerHTML = '<div class="placeholder" style="color:var(--red)">请输入 PID</div>'; return; }

  result.innerHTML = '<div class="placeholder">查询中...</div>';
  const r = await window.electronAPI.processQuery(target, pid);
  if (r.ok) {
    const d = r.data;
    if (d.running) {
      const cols = d.info.split(/\s+/);
      result.innerHTML = `
        <div class="proc-result-card running">
          <span class="proc-status-dot green"></span>
          <strong>运行中</strong>
          <div class="proc-detail">${d.info}</div>
        </div>`;
    } else {
      result.innerHTML = `
        <div class="proc-result-card stopped">
          <span class="proc-status-dot red"></span>
          <strong>已停止</strong>
          <div class="proc-detail">${d.info}</div>
        </div>`;
    }
  } else {
    result.innerHTML = `<div class="placeholder" style="color:var(--red)">${r.error}</div>`;
  }
}

// ── Results Viewer ────────────────────────────────────────
const PAGE_SIZE = 60;
let resultFullText = '';
let resultCurrentPage = 1;
let resultTotalPages = 1;

function renderLogSelects() {
  const devSel = document.getElementById('log-device-select');
  if (!devSel) return;
  devSel.innerHTML = state.deviceList.map(d =>
    `<option value="${d.name}">.${d.name}</option>`
  ).join('');
  devSel.addEventListener('change', refreshScriptSelect);
  refreshScriptSelect();
}

async function refreshScriptSelect() {
  const devSel = document.getElementById('log-device-select');
  const fileSel = document.getElementById('log-file-select');
  if (!devSel || !fileSel) return;
  const target = devSel.value;
  if (!target) return;

  const r = await window.electronAPI.scriptsList(target);
  if (r.ok) {
    fileSel.innerHTML = r.data.map(s =>
      `<option value="${s.name}">${s.name}</option>`
    ).join('');
  }
}

async function loadLog() {
  const target = document.getElementById('log-device-select').value;
  const script = document.getElementById('log-file-select').value;
  if (!script) return;
  const viewer = document.getElementById('log-viewer-content');

  viewer.innerHTML = '<div class="placeholder">加载中...</div>';
  document.getElementById('page-nav').classList.add('hidden');

  const r = await window.electronAPI.resultsRead(target, script);
  if (r.ok) {
    resultFullText = r.data.content || '(无数据)';
    resultCurrentPage = 1;
    const lines = resultFullText.split('\n');
    resultTotalPages = Math.ceil(lines.length / PAGE_SIZE) || 1;
    showPage(1);
    updatePageNav();
  } else {
    viewer.innerHTML = `<div class="placeholder" style="color:var(--red)">错误: ${r.error}</div>`;
  }
}

function showPage(n) {
  resultCurrentPage = n;
  const viewer = document.getElementById('log-viewer-content');
  const lines = resultFullText.split('\n');
  const start = (n - 1) * PAGE_SIZE;
  const pageLines = lines.slice(start, start + PAGE_SIZE);
  viewer.textContent = pageLines.join('\n') || '(空)';
  updatePageNav();
}

function updatePageNav() {
  const nav = document.getElementById('page-nav');
  if (resultTotalPages <= 1) {
    nav.classList.add('hidden');
    return;
  }
  nav.classList.remove('hidden');
  document.getElementById('page-info').textContent = `${resultCurrentPage}/${resultTotalPages}`;
  document.getElementById('btn-prev-page').disabled = resultCurrentPage <= 1;
  document.getElementById('btn-next-page').disabled = resultCurrentPage >= resultTotalPages;
}

// ── Pull Logs ─────────────────────────────────────────────
async function pullLogs(target) {
  const progressEl = document.getElementById('pull-progress');
  const resultEl = document.getElementById('pull-result');
  progressEl.classList.remove('hidden');
  resultEl.classList.add('hidden');
  document.getElementById('progress-fill').style.width = '0%';
  document.getElementById('progress-text').textContent = `开始拉取 .${target} 日志...`;
  document.getElementById('progress-steps').textContent = '';

  const r = await window.electronAPI.logsPull(target);
  if (r.ok) {
    resultEl.classList.remove('hidden');
    resultEl.innerHTML = `
      <div style="color:var(--green)">拉取成功! ${r.data.fileCount} 个文件</div>
      <div>保存至: <a id="open-dir-link">${r.data.localDir}</a></div>`;
    document.getElementById('open-dir-link').addEventListener('click', () => {
      window.electronAPI.shellOpen(r.data.localDir);
    });
  } else {
    resultEl.classList.remove('hidden');
    resultEl.innerHTML = `<div style="color:var(--red)">拉取失败: ${r.error}</div>`;
    if (r.localDir) {
      resultEl.innerHTML += `<div>部分文件已保存至: <a id="open-dir-link">${r.localDir}</a></div>`;
    }
  }
  setTimeout(() => progressEl.classList.add('hidden'), 3000);
}

function updatePullProgress(data) {
  document.getElementById('progress-fill').style.width = data.progress + '%';
  document.getElementById('progress-text').textContent = data.currentStep;
  document.getElementById('progress-steps').innerHTML = data.steps.map((s, i) => `<div>${i + 1}. ${s}</div>`).join('');
}

// ── Custom Pull ────────────────────────────────────────────
async function pullCustom() {
  const target = document.getElementById('custom-pull-device').value;
  const pathsText = document.getElementById('custom-pull-paths').value.trim();
  let localDir = document.getElementById('custom-pull-localdir').value.trim();

  if (!target) { alert('请选择设备'); return; }
  if (!pathsText) { alert('请输入远程路径'); return; }

  // Use placeholder if localDir is empty
  if (!localDir) {
    localDir = document.getElementById('custom-pull-localdir').placeholder;
  }

  const remotePaths = pathsText.split('\n').map(s => s.trim()).filter(Boolean);

  const progressEl = document.getElementById('pull-progress');
  const resultEl = document.getElementById('pull-result');
  progressEl.classList.remove('hidden');
  resultEl.classList.add('hidden');
  document.getElementById('progress-fill').style.width = '0%';
  document.getElementById('progress-text').textContent = `开始自定义拉取 .${target}...`;
  document.getElementById('progress-steps').textContent = '';

  const r = await window.electronAPI.logsPullCustom(target, remotePaths, localDir);

  if (r.ok) {
    const d = r.data;
    let html = `<div style="color:var(--green)">拉取成功! ${d.fileCount} 个文件</div>
      <div>保存至: <a id="open-dir-link">${d.localDir}</a></div>`;
    if (d.errors && d.errors.length > 0) {
      html += `<div style="color:var(--orange);margin-top:6px;font-size:11px;">⚠ 部分路径失败:<br>${d.errors.map(e => `&nbsp;&nbsp;• ${e}`).join('<br>')}</div>`;
    }
    resultEl.classList.remove('hidden');
    resultEl.innerHTML = html;
    document.getElementById('open-dir-link').addEventListener('click', () => {
      window.electronAPI.shellOpen(d.localDir);
    });
  } else {
    resultEl.classList.remove('hidden');
    resultEl.innerHTML = `<div style="color:var(--red)">拉取失败: ${r.error}</div>`;
    if (r.localDir) {
      resultEl.innerHTML += `<div>部分文件已保存至: <a id="open-dir-link">${r.localDir}</a></div>`;
      document.getElementById('open-dir-link').addEventListener('click', () => {
        window.electronAPI.shellOpen(r.localDir);
      });
    }
  }
  setTimeout(() => progressEl.classList.add('hidden'), 5000);
}

// ── Test Control Grid ─────────────────────────────────────
function buildControlGrid() {
  const grid = document.getElementById('control-grid');
  grid.innerHTML = '';
  const target = state.ctrlDevice;
  if (!target) { grid.innerHTML = '<div class="proc-empty">请先添加设备</div>'; return; }

  const isPy = state.scriptType === 'py';
  state.scripts.forEach(script => {
    const row = document.createElement('div');
    row.className = 'control-row';
    row.id = `ctrl-${target}-${script}`;
    const pushBtn = isPy
      ? ''
      : '<button class="btn btn-sm btn-push" data-target="' + target + '" data-script="' + script + '" title="推送脚本到设备">推送</button>';
    row.innerHTML = `
      <div class="info">
        <span class="test-name">${script.replace(/\.(sh|py)$/, '')}</span>
        <span class="test-meta" id="ctrl-meta-${target}-${script}">-</span>
      </div>
      <div class="control-actions">
        ${pushBtn}
        <button class="btn btn-primary btn-sm btn-start" data-target="${target}" data-script="${script}">启动</button>
        <button class="btn btn-disconnect btn-sm btn-stop" data-target="${target}" data-script="${script}">停止</button>
        <button class="btn btn-sm btn-del-script" data-target="${target}" data-script="${script}" title="删除脚本">删除</button>
      </div>`;
    grid.appendChild(row);
  });

  bindControlButtons();
  checkScriptsOnDevice();
}

async function switchDevice(name) {
  state.ctrlDevice = name;
  document.querySelectorAll('.device-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.ctrlDevice === name);
  });
  await loadScripts(name);
  buildControlGrid();
}

// ── Script Type Switcher ──────────────────────────────────
async function switchScriptType(type) {
  state.scriptType = type;
  document.querySelectorAll('.script-type-tab').forEach(t => {
    t.classList.toggle('active', t.dataset.type === type);
  });
  // Show/hide py env bar
  const pyBar = document.getElementById('py-env-actions');
  if (pyBar) pyBar.classList.toggle('hidden', type !== 'py');

  await loadScripts(state.ctrlDevice);
  buildControlGrid();
  if (type === 'py') await checkPyStatus();
}

async function checkPyStatus() {
  const statusEl = document.getElementById('py-env-status');
  if (!statusEl) return;
  statusEl.textContent = 'Python: 检测中...';
  statusEl.className = 'py-env-status';
  try {
    // 真正运行 python --version 来检测
    const r = await window.electronAPI.pyCheck();
    if (r.ok && r.data.found) {
      statusEl.textContent = `Python: ✓ (${r.data.version})`;
      statusEl.className = 'py-env-status ok';
      statusEl.title = r.data.path;
    } else {
      statusEl.textContent = 'Python: ✗ 未检测到';
      statusEl.className = 'py-env-status err';
      statusEl.title = r.data.error || 'Python 未安装或未配置';
    }
  } catch (_) {
    statusEl.textContent = 'Python: ✗ 检测失败';
    statusEl.className = 'py-env-status err';
  }
}

async function configPython() {
  const r = await window.electronAPI.pySetPath();
  if (r.ok) {
    await checkPyStatus();
  } else if (r.error !== 'cancelled') {
    alert(`配置失败: ${r.error}`);
  }
}

function bindControlButtons() {
  document.querySelectorAll('.btn-push').forEach(btn => {
    btn.addEventListener('click', async () => {
      const t = btn.dataset.target;
      const s = btn.dataset.script;
      btn.disabled = true; btn.textContent = '推送中...';
      const r = await window.electronAPI.scriptPush(t, s);
      if (r.ok) {
        btn.textContent = '✓ 已推送'; btn.style.color = 'var(--green)';
        checkScriptsOnDevice();
        setTimeout(() => { btn.textContent = '推送'; btn.style.color = ''; }, 2000);
      } else {
        btn.textContent = '✗ 失败'; btn.style.color = 'var(--red)';
        setTimeout(() => { btn.textContent = '推送'; btn.style.color = ''; }, 3000);
      }
      btn.disabled = false;
    });
  });

  document.querySelectorAll('.btn-start').forEach(btn => {
    btn.addEventListener('click', async () => {
      const t = btn.dataset.target;
      const s = btn.dataset.script;
      const isPy = s.endsWith('.py');
      btn.disabled = true;
      const r = await window.electronAPI.testStart(t, s);
      if (r.ok) {
        const meta = document.getElementById(`ctrl-meta-${t}-${s}`);
        if (isPy) {
          const pid = r.data?.pid || '?';
          const st = r.data?.startTime || '';
          meta.textContent = `运行中 — PID ${pid} | ${st}`;
          meta.style.color = 'var(--green)';
          btn.style.display = 'none';
          const stopBtn = document.querySelector(`.btn-stop[data-target="${t}"][data-script="${s}"]`);
          if (stopBtn) stopBtn.style.display = 'inline-flex';
          // Update status cache so updateControlMeta won't revert
          state._scriptStatus[`${t}-${s}`] = { exists: true, local: true, running: true, pid, startTime: st };
        } else {
          meta.textContent = '已启动';
          setTimeout(() => refreshDevice(t), 2000);
        }
      } else {
        document.getElementById(`ctrl-meta-${t}-${s}`).textContent = `失败: ${r.error}`;
      }
      btn.disabled = false;
    });
  });

  document.querySelectorAll('.btn-stop').forEach(btn => {
    btn.addEventListener('click', async () => {
      const t = btn.dataset.target;
      const s = btn.dataset.script;
      const isPy = s.endsWith('.py');

      if (isPy) {
        btn.disabled = true;
        await window.electronAPI.deviceKill(t, s); // pass script name for py
        const meta = document.getElementById(`ctrl-meta-${t}-${s}`);
        if (meta) { meta.textContent = '已停止'; meta.style.color = 'var(--text2)'; }
        btn.style.display = 'none';
        const startBtn = document.querySelector(`.btn-start[data-target="${t}"][data-script="${s}"]`);
        if (startBtn) startBtn.style.display = 'inline-flex';
        // Update status cache
        state._scriptStatus[`${t}-${s}`] = { exists: true, local: true, running: false };
        btn.disabled = false;
        return;
      }

      const dev = state.deviceData[t];
      if (!dev || !dev.processes) return;
      const proc = dev.processes.find(p => p.script.includes(s));
      if (!proc) {
        document.getElementById(`ctrl-meta-${t}-${s}`).textContent = '未在运行';
        return;
      }
      btn.disabled = true;
      await window.electronAPI.deviceKill(t, proc.pid);
      document.getElementById(`ctrl-meta-${t}-${s}`).textContent = '已停止';
      setTimeout(() => refreshDevice(t), 1000);
      btn.disabled = false;
    });
  });

  // Delete script
  document.querySelectorAll('.btn-del-script').forEach(btn => {
    btn.addEventListener('click', async () => {
      const t = btn.dataset.target;
      const s = btn.dataset.script;
      if (!confirm(`确认删除脚本 "${s}"?\n\n这将：\n1. 停止设备上对应的进程\n2. 从本地文件夹移除该脚本`)) return;

      btn.disabled = true; btn.textContent = '删除中...';

      // Kill running process if any
      const dev = state.deviceData[t];
      if (dev && dev.processes) {
        const proc = dev.processes.find(p => p.script.includes(s));
        if (proc) {
          try { await window.electronAPI.deviceKill(t, proc.pid); } catch (_) {}
        }
      }

      // Delete from local folder
      const r = await window.electronAPI.scriptDelete(t, s);
      if (r.ok) {
        await loadScripts(t);
        buildControlGrid();
      } else {
        alert(`删除失败: ${r.error}`);
        btn.disabled = false; btn.textContent = '删除';
      }
    });
  });

  // clear old interval
  if (state._metaInterval) clearInterval(state._metaInterval);
  state._metaInterval = setInterval(updateControlMeta, 5000);
}

async function checkScriptsOnDevice() {
  const target = state.ctrlDevice;
  if (!target) return;
  state._scriptStatus = state._scriptStatus || {};

  // Both .py (local) and .sh (device) scripts query the backend IPC
  // which checks runningPyProcs for py and adb file existence for sh.
  for (const script of state.scripts) {
    try {
      const r = await window.electronAPI.scriptCheck(target, script);
      state._scriptStatus[`${target}-${script}`] = r.ok ? r.data : { exists: false };
    } catch (_) {
      state._scriptStatus[`${target}-${script}`] = { exists: false };
    }
  }
  updateControlMeta();
}

function updateControlMeta() {
  const target = state.ctrlDevice;
  if (!target) return;
  const dev = state.deviceData[target];
  const statusMap = state._scriptStatus || {};

  // .py scripts: local status
  if (state.scriptType === 'py') {
    state.scripts.forEach(script => {
      const meta = document.getElementById(`ctrl-meta-${target}-${script}`);
      const startBtn = document.querySelector(`.btn-start[data-target="${target}"][data-script="${script}"]`);
      const stopBtn = document.querySelector(`.btn-stop[data-target="${target}"][data-script="${script}"]`);
      if (!meta) return;
      const fileStatus = statusMap[`${target}-${script}`];
      const running = fileStatus && fileStatus.running;
      if (running) {
        const pid = fileStatus.pid || '?';
        const st = fileStatus.startTime || '';
        meta.textContent = `运行中 — PID ${pid} | ${st}`;
        meta.style.color = 'var(--green)';
        if (startBtn) startBtn.style.display = 'none';
        if (stopBtn) stopBtn.style.display = 'inline-flex';
      } else {
        meta.textContent = '本地脚本';
        meta.style.color = 'var(--text2)';
        if (startBtn) startBtn.style.display = 'inline-flex';
        if (stopBtn) stopBtn.style.display = 'none';
      }
    });
    return;
  }

  if (!dev || !dev.connected) {
    state.scripts.forEach(script => {
      const meta = document.getElementById(`ctrl-meta-${target}-${script}`);
      if (meta) { meta.textContent = '未连接设备'; meta.style.color = 'var(--text2)'; }
    });
    return;
  }

  state.scripts.forEach(script => {
    const meta = document.getElementById(`ctrl-meta-${target}-${script}`);
    const startBtn = document.querySelector(`.btn-start[data-target="${target}"][data-script="${script}"]`);
    const stopBtn = document.querySelector(`.btn-stop[data-target="${target}"][data-script="${script}"]`);
    if (!meta) return;

    const fileStatus = statusMap[`${target}-${script}`];
    const exists = fileStatus && fileStatus.exists;
    const proc = dev.processes ? dev.processes.find(p => p.script.includes(script)) : null;

    if (proc) {
      meta.textContent = `运行中 — PID ${proc.pid} | ${proc.stime}`;
      meta.style.color = 'var(--green)';
      if (startBtn) startBtn.style.display = 'none';
      if (stopBtn) stopBtn.style.display = 'inline-flex';
    } else if (exists) {
      meta.textContent = '已停止';
      meta.style.color = 'var(--red)';
      if (startBtn) startBtn.style.display = 'inline-flex';
      if (stopBtn) stopBtn.style.display = 'none';
    } else {
      meta.textContent = '未推送';
      meta.style.color = 'var(--text2)';
      if (startBtn) startBtn.style.display = 'inline-flex';
      if (stopBtn) stopBtn.style.display = 'none';
    }
  });
}
