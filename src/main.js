// UI 适配层：只负责交互、参数收集与结果呈现；所有计算交给 lib/tools.js。
import * as T from './lib/tools.js'
import * as TR from './lib/translator.js'

const PIN_STORAGE_KEY = 'reversekit.alwaysOnTop'
const SHORTCUT_STORAGE_KEY = 'reversekit.shortcuts'

function loadShortcutConfig() {
  try {
    const raw = localStorage.getItem(SHORTCUT_STORAGE_KEY)
    if (raw) {
      const saved = JSON.parse(raw)
      return { enabled: saved.enabled !== false, scheme: saved.scheme === 'ctrlshift' ? 'ctrlshift' : 'alt' }
    }
  } catch { /* 忽略损坏的本地配置 */ }
  return { enabled: true, scheme: 'alt' }
}
const shortcutCfg = loadShortcutConfig()

const tools = {
  curl: {
    context: 'REQUEST → PYTHON',
    title: 'curl 转 requests',
    description: '把浏览器里的请求还原成可读的 Python 脚本。',
    inputLabel: 'curl 命令',
    outputLabel: 'Python requests',
    inputPlaceholder: '粘贴完整的 curl 命令',
    outputPlaceholder: 'Python 脚本会在这里出现',
    inputFormat: 'CURL',
    outputFormat: 'PYTHON',
    action: '转换',
    hint: '支持 -H / -b / -d / -F / -x / -k 等常用参数，未识别项会在代码顶部标注',
  },
  timestamp: {
    context: 'UNIX → UTC+8',
    title: '时间戳工具',
    description: '10 位秒级、13 位毫秒级时间戳与北京时间互转。',
    inputLabel: '时间戳或北京时间',
    outputLabel: '转换结果',
    inputPlaceholder: '输入 10 / 13 位时间戳或 YYYY-MM-DD HH:mm:ss',
    outputPlaceholder: '北京时间与时间戳会在这里出现',
    inputFormat: 'UNIX / UTC+8',
    outputFormat: 'UTC+8 / UNIX',
    action: '转换',
    hint: '页面顶部「现在」大钟持续显示当前北京时间与 10 位 / 13 位时间戳',
  },
  base64: {
    context: 'TEXT → BASE64',
    title: 'Base64 编解码',
    description: '文本与 Base64 互转；解码出图片时自动预览（滑块背景图 / 拼图块直接看）。',
    action: '编码',
  },
  crypto: {
    context: 'INPUT → DIGEST / CIPHER',
    title: '加解密对照',
    description: '同一份输入查看编码、摘要与对称加密结果。',
    inputLabel: '明文或密文',
    outputLabel: '算法对照结果',
    inputPlaceholder: '输入需要对照计算的文本',
    outputPlaceholder: '算法与结果会在这里以 JSON 格式逐行出现',
    inputFormat: 'UTF-8',
    outputFormat: 'JSON',
    action: '计算',
    hint: '填写可选密钥可让 HMAC 与对称算法一并参与对照',
  },
  advanced: {
    context: 'PARAMETERS → CIPHER',
    title: '专业加解密',
    description: '精细控制密钥、IV、模式与填充，国密算法独立成组。',
    inputLabel: '待计算数据',
    outputLabel: '计算结果',
    inputPlaceholder: '输入明文、密文或待签名数据',
    outputPlaceholder: '按当前算法参数计算的结果会在这里出现',
    inputFormat: 'SCHEMA INPUT',
    outputFormat: 'HEX / BASE64',
    action: '计算',
    hint: '算法切换后参数表单自动重建；SM2 不显示 IV 与分组模式',
  },
  image: {
    context: 'BASE64 → IMAGE',
    title: 'Base64 转图片',
    description: '从 Data URI 或魔数识别格式，只在本地预览图片，区分背景图与滑块拼图块。',
    inputLabel: '图片 Base64',
    outputLabel: '图片预览与信息',
    inputPlaceholder: '粘贴裸 Base64 或完整 Data URI',
    outputPlaceholder: '图片预览、格式、字节数与尺寸会在这里出现',
    inputFormat: 'BASE64 / DATA URI',
    outputFormat: 'PNG / JPEG / GIF / WEBP',
    action: '预览',
    hint: '按魔数嗅探真实格式，图片只通过 img.src 在本地渲染',
  },
  translate: {
    context: 'EN ⇄ ZH · CODE',
    title: '编程术语英汉互译',
    description: '变量名、代码标识符与中文术语双向互译（编程语境），专名保留原文。',
    inputLabel: '英文或中文术语',
    outputLabel: '英汉对照',
    inputPlaceholder: '粘贴英文变量名 / 中文术语，如 ScrapeDiagnosisReport 或 集合',
    outputPlaceholder: '英汉对照结果会在这里出现',
    inputFormat: 'EN / ZH',
    outputFormat: 'ZH / EN',
    action: '翻译',
    hint: '自动识别方向：中文输入译成英文（反向词典 + AI），英文输入译成中文；失败自动回退离线',
  },
  json: {
    context: 'JSON → PRETTY / VALUE',
    title: 'JSON 格式化',
    description: '格式化、压缩、转义互转，支持按路径取值提取 token 等字段。',
    inputLabel: 'JSON 或字符串',
    outputLabel: '处理结果',
    inputPlaceholder: '粘贴 JSON 数据，如 {"code":0,"data":{"list":[]}}',
    outputPlaceholder: '处理结果会在这里出现',
    inputFormat: 'JSON',
    outputFormat: 'JSON / TEXT',
    action: '处理',
    hint: '解析出错会标注行号列号；提取字符串直接裸输出，方便复制 token',
  },
}

const toolOrder = Object.keys(tools)
const states = Object.fromEntries(
  toolOrder.map((id) => [
    id,
    { input: '', output: '', dirty: false, message: null, tone: 'neutral', preview: null },
  ]),
)

states.base64.input = '中文'
states.base64.mode = 'encode'
states.base64.urlSafe = false
states.base64.autoPad = true

states.crypto.key = ''
states.crypto.decrypt = false

states.translate.aiMode = TR.aiEnabled()

states.json.mode = '格式化'
states.json.indent = '2'
states.json.path = ''
states.json.repair = true
states.json.view = '树形'
states.json.level = '3'
states.json.nodeState = {}
states.json.treeValues = new Map()
states.json.selectedPath = ''

states.advanced.params = {
  algorithm: 'AES',
  decrypt: false,
  signMode: false,
  inputFormat: 'Utf8',
  keyFormat: 'Utf8',
  password: '',
  publicKey: '',
  iv: '',
  mode: 'CBC',
  padding: 'Pkcs7',
  salt: '',
  saltFormat: 'Utf8',
  iterations: '10000',
  keyLength: '32',
  hash: 'SHA256',
  userId: '1234567812345678',
  cipherMode: 'C1C3C2',
}

const FIELD_DEFS = {
  inputFormat: { label: '输入格式', kind: 'select', options: ['Utf8', 'Hex', 'Base64', 'Base64 URL Safe', 'Latin1'], def: 'Utf8' },
  keyFormat: { label: '密钥格式', kind: 'select', options: ['Utf8', 'Hex', 'Base64', 'Base64 URL Safe', 'Latin1'], def: 'Utf8' },
  saltFormat: { label: '盐格式', kind: 'select', options: ['Utf8', 'Hex', 'Base64', 'Latin1'], def: 'Utf8' },
  password: { label: '密钥', kind: 'text', def: '', wide: true, placeholder: '密钥或私钥' },
  publicKey: { label: '公钥', kind: 'text', def: '', wide: true, placeholder: '04 开头或裸 128 位 hex' },
  iv: { label: 'IV', kind: 'text', def: '', wide: true, placeholder: '初始化向量' },
  mode: { label: '分组模式', kind: 'select', options: ['CBC', 'ECB', 'CFB', 'OFB', 'CTR'], def: 'CBC' },
  padding: { label: '填充方式', kind: 'select', options: ['Pkcs7', 'Iso97971', 'AnsiX923', 'Iso10126', 'ZeroPadding', 'NoPadding'], def: 'Pkcs7' },
  salt: { label: '盐值', kind: 'text', def: '', placeholder: 'salt' },
  iterations: { label: '迭代次数', kind: 'number', def: '10000' },
  keyLength: { label: '密钥字节数', kind: 'number', def: '32' },
  hash: { label: '哈希算法', kind: 'select', options: ['MD5', 'SHA1', 'SHA224', 'SHA256', 'SHA384', 'SHA512', 'RIPEMD160'], def: 'SHA256' },
  userId: { label: '用户 ID', kind: 'text', def: '1234567812345678', wide: true },
  cipherMode: { label: '密文格式', kind: 'select', options: ['C1C3C2', 'C1C2C3'], def: 'C1C3C2' },
}

const $ = (selector) => document.querySelector(selector)
const $$ = (selector) => [...document.querySelectorAll(selector)]

const nav = $('.tool-nav')
const input = $('#workspace-input')
const output = $('#workspace-output')
const jsonTree = $('#json-tree')
const jsonTreeBody = $('#json-tree-body')
const jsonTreePath = $('#json-tree-path')
const treeCopyPath = $('#tree-copy-path')
const treeCopyNode = $('#tree-copy-node')
const shortcutEnabled = $('#shortcut-enabled')
const shortcutScheme = $('#shortcut-scheme')
const keyboardHint = $('#keyboard-hint')
const outputPane = $('.output-pane')
const runButton = $('#run-button')
const runLabel = $('#run-label')
const copyButton = $('#copy-button')
const clearButton = $('#clear-button')
const base64Options = $('#base64-options')
const dynamicOptions = $('#dynamic-options')
const moduleNote = $('#module-note')
const urlSafe = $('#url-safe')
const autoPad = $('#auto-pad')
const autoPadOption = $('#auto-pad-option')
const message = $('#message')
const messageText = $('#message-text')
const pinButton = $('#pin-button')
const pinLabel = $('#pin-label')
const imagePreview = $('#image-preview')
const imagePreviewImg = $('#image-preview-img')

let currentTool = 'base64'
let copyFeedbackTimer = 0
let nativeWindowPromise = null
let pinned = false
let clockTimer = null

function currentState() {
  return states[currentTool]
}

function countCharacters(text) {
  let count = 0
  for (const _ of text) count += 1
  return count
}

function formatNumber(value) {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
}

function escapeAttr(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

function defaultHint() {
  return currentTool === 'base64'
    ? (currentState().mode === 'encode' ? '粘贴文本，按 Enter 编码' : '粘贴 Base64，按 Enter 解码')
    : tools[currentTool].hint
}

function setMessage(tone, text) {
  const state = currentState()
  state.tone = tone
  state.message = text
  message.dataset.tone = tone
  messageText.textContent = text
}

function renderMessage() {
  const state = currentState()
  message.dataset.tone = state.tone
  messageText.textContent = state.message || defaultHint()
}

function updateReadouts() {
  const state = currentState()
  $('#input-characters').textContent = `${formatNumber(countCharacters(state.input))} 字符`
  $('#rail-input-bytes').textContent = `${formatNumber(T.byteLength(state.input))} B`
  $('#rail-output-bytes').textContent = `${formatNumber(T.byteLength(state.output))} B`
}

function renderOutputState() {
  const state = currentState()
  outputPane.classList.toggle('is-stale', state.dirty && Boolean(state.output))
  copyButton.disabled = !state.output || state.dirty
}

function renderBase64Options() {
  const state = states.base64
  $$('[data-mode]').forEach((button) => {
    button.setAttribute('aria-pressed', String(button.dataset.mode === state.mode))
  })
  urlSafe.checked = state.urlSafe
  autoPad.checked = state.autoPad
  autoPadOption.hidden = state.mode === 'encode'

  tools.base64.context = state.mode === 'encode' ? 'TEXT → BASE64' : 'BASE64 → TEXT'
  tools.base64.action = state.mode === 'encode' ? '编码' : '解码'
  tools.base64.inputLabel = state.mode === 'encode' ? '原始文本' : 'Base64 文本'
  tools.base64.outputLabel = state.mode === 'encode' ? 'Base64' : '解码结果'
  tools.base64.inputPlaceholder = state.mode === 'encode' ? '粘贴要编码的文本' : '粘贴 Base64（图片字节会自动预览，带 data:image/... 前缀也可以）'
  tools.base64.outputPlaceholder = state.mode === 'encode' ? '编码结果会在这里出现' : '解码文本会在这里出现；图片则显示预览与尺寸、格式信息'
  tools.base64.inputFormat = state.mode === 'encode' ? 'UTF-8' : state.urlSafe ? 'BASE64URL' : 'BASE64'
  tools.base64.outputFormat = state.mode === 'encode' ? (state.urlSafe ? 'BASE64URL' : 'BASE64') : 'UTF-8'
}

function fieldHTML(name, def, value) {
  const attr = `id="param-${name}" data-param="${name}"`
  if (def.kind === 'select') {
    const options = def.options
      .map((item) => `<option value="${escapeAttr(item)}"${item === value ? ' selected' : ''}>${escapeAttr(item)}</option>`)
      .join('')
    return `<label class="dynamic-field${def.wide ? ' is-wide' : ''}"><span>${def.label}</span><select ${attr}>${options}</select></label>`
  }
  return `<label class="dynamic-field${def.wide ? ' is-wide' : ''}"><span>${def.label}</span><input ${attr} type="${def.kind}" value="${escapeAttr(value)}" placeholder="${escapeAttr(def.placeholder || '')}" /></label>`
}

function checkHTML(name, label, checked) {
  return `<label class="check-option"><input id="param-${name}" data-param="${name}" type="checkbox"${checked ? ' checked' : ''}/><span>${label}</span></label>`
}

function algorithmHTML(value) {
  const groups = {}
  for (const item of T.ALGORITHMS) (groups[item.group] ||= []).push(item.name)
  const options = Object.entries(groups)
    .map(([group, names]) => `<optgroup label="${escapeAttr(group)}">${names.map((name) => `<option value="${escapeAttr(name)}"${name === value ? ' selected' : ''}>${escapeAttr(name)}</option>`).join('')}</optgroup>`)
    .join('')
  return `<label class="dynamic-field"><span>算法</span><select id="param-algorithm" data-param="algorithm">${options}</select></label>`
}

function fieldsForAlgorithm(item, params) {
  if (!item) return ['inputFormat']
  switch (item.category) {
    case 'encoding':
    case 'digest':
      return ['inputFormat']
    case 'hmac':
      return ['password', 'keyFormat', 'inputFormat']
    case 'symmetric':
      if (item.name === 'SM4') return ['password', 'mode', 'iv']
      if (!item.modes) return ['password', 'keyFormat', 'inputFormat']
      return ['password', 'keyFormat', 'inputFormat', 'iv', 'mode', 'padding']
    case 'asymmetric': {
      if (params.signMode) {
        return params.decrypt ? ['password', 'publicKey', 'userId'] : ['password', 'userId']
      }
      return params.decrypt ? ['password', 'userId', 'cipherMode'] : ['publicKey', 'userId', 'cipherMode']
    }
    case 'kdf':
      return ['password', 'salt', 'saltFormat', 'iterations', 'keyLength', 'hash']
    default:
      return ['inputFormat']
  }
}

function reverseLabel(item, params) {
  if (!item) return params.decrypt ? '反向' : '正向'
  if (['digest', 'hmac', 'kdf'].includes(item.category)) return null
  if (item.category === 'encoding') return params.decrypt ? '解码' : '编码'
  if (item.category === 'asymmetric' && params.signMode) return params.decrypt ? '验签' : '签名'
  return params.decrypt ? '解密' : '加密'
}

function renderAdvancedOptions() {
  const params = states.advanced.params
  const item = T.ALGORITHMS.find((entry) => entry.name === params.algorithm)
  const defs = { ...FIELD_DEFS }
  if (item?.name === 'SM4') defs.mode = { ...defs.mode, options: ['CBC', 'ECB'] }

  if (item?.category === 'asymmetric') {
    if (params.signMode) {
      defs.password = { label: params.decrypt ? '签名值' : '私钥', kind: 'text', def: '', wide: true, placeholder: params.decrypt ? '待验证的签名 hex' : 'SM2 私钥 hex' }
    } else {
      defs.password = { label: '私钥', kind: 'text', def: '', wide: true, placeholder: 'SM2 私钥 hex' }
    }
    defs.publicKey = { label: '公钥', kind: 'text', def: '', wide: true, placeholder: '04 开头或裸 128 位 hex' }
  }
  if (item?.category === 'hmac') defs.password = { label: 'HMAC 密钥', kind: 'text', def: '', wide: true }

  let html = algorithmHTML(params.algorithm)
  const label = reverseLabel(item, params)
  if (label) html += checkHTML('decrypt', label, params.decrypt)
  if (item?.category === 'asymmetric') html += checkHTML('signMode', '签名 / 验签', params.signMode)
  for (const name of fieldsForAlgorithm(item, params)) {
    html += fieldHTML(name, defs[name], params[name] ?? defs[name].def)
  }
  dynamicOptions.innerHTML = html
}

function renderCryptoOptions() {
  const state = states.crypto
  dynamicOptions.innerHTML =
    fieldHTML('cryptoKey', { label: '密钥（可选）', kind: 'text', def: '', wide: true, placeholder: 'HMAC 与对称算法使用' }, state.key) +
    checkHTML('cryptoDecrypt', '解密', state.decrypt)
}

function renderTranslateOptions() {
  const cfg = TR.getConfig()
  dynamicOptions.innerHTML = `
    <div class="ai-config">
      <div class="ai-config-head">
        <label class="check-option"><input id="ai-enabled" data-ai="enabled" type="checkbox"${cfg.enabled ? ' checked' : ''}/><span>启用 AI 翻译</span></label>
        <span class="ai-config-source">${TR.sourceLabel()}</span>
      </div>
      <div class="ai-config-grid">
        <label class="dynamic-field is-wide"><span>API Key</span><input id="ai-apikey" data-ai="apiKey" type="text" value="${escapeAttr(cfg.apiKey)}" placeholder="填入后请勿外传" autocomplete="off" spellcheck="false" /></label>
        <label class="dynamic-field is-wide"><span>接口地址</span><input id="ai-baseurl" data-ai="baseUrl" type="text" value="${escapeAttr(cfg.baseUrl)}" placeholder="https://open.bigmodel.cn/api/paas/v4" spellcheck="false" /></label>
        <label class="dynamic-field"><span>模型</span><input id="ai-model" data-ai="model" type="text" value="${escapeAttr(cfg.model)}" placeholder="glm-4-flash" spellcheck="false" /></label>
        <label class="check-option is-wide"><input id="ai-guard" data-ai="dictionaryGuard" type="checkbox"${cfg.dictionaryGuard !== false ? ' checked' : ''}/><span>词典校正（常见词用离线词典修正 AI 错译，建议开）</span></label>
      </div>
      <div class="ai-config-actions">
        <button class="ai-save" id="ai-save" type="button">保存</button>
        <button class="ai-reset" id="ai-reset" type="button">恢复文件默认</button>
        <span class="ai-config-hint">保存后立即生效，无需重新打包</span>
      </div>
      <div class="ai-config-status" id="ai-status"></div>
    </div>`
  moduleNote.hidden = true
  paintTranslateNote()
}

function paintTranslateNote() {
  const state = states.translate
  const cfg = TR.getConfig()
  const status = $('#ai-status')
  if (!status) return
  status.textContent = state.aiMode
    ? `AI 已启用 · ${cfg.model || 'glm-4-flash'} · ${cfg.dictionaryGuard === false ? '纯 AI 输出' : '词典校正已开 · 失败自动回退离线'}`
    : '离线术语库 · 不联网 · 勾选「启用 AI」并保存即可切换'
}

function renderJsonOptions() {
  const state = states.json
  dynamicOptions.innerHTML =
    fieldHTML('jsonMode', { label: '模式', kind: 'select', options: ['格式化', '压缩', '转义', '去转义', '取值'], def: '格式化' }, state.mode) +
    (state.mode === '格式化'
      ? fieldHTML('jsonIndent', { label: '缩进', kind: 'select', options: ['2', '4', '8', 'tab'], def: '2' }, state.indent)
      : '') +
    (state.mode === '取值'
      ? fieldHTML('jsonPath', { label: '取值路径', kind: 'text', def: '', wide: true, placeholder: 'data.list[0].token' }, state.path)
      : '') +
    ((state.mode === '格式化' || state.mode === '取值')
      ? fieldHTML('jsonView', { label: '输出视图', kind: 'select', options: ['树形', '文本'], def: '树形' }, state.view) +
        (state.view === '树形'
          ? fieldHTML('jsonLevel', { label: '展开层级', kind: 'select', options: ['全部展开', '5 层', '3 层', '2 层', '全部收起'], def: '3 层' }, state.level)
          : '')
      : '') +
    (state.mode === '格式化' || state.mode === '压缩' || state.mode === '取值'
      ? checkHTML('jsonRepair', '容错修复（缺括号 / JSONP / 混杂文本）', state.repair)
      : '')
}

const JSON_LEVEL_MAP = { 全部展开: 'all', 全部收起: 'none', '5 层': '5', '3 层': '3', '2 层': '2' }

function renderJsonTree() {
  const state = states.json
  const usable = currentTool === 'json'
    && (state.mode === '格式化' || state.mode === '取值')
    && state.view === '树形'
    && Boolean(state.output)
    && !state.dirty
  let parsed = null
  if (usable) {
    try { parsed = JSON.parse(state.output) } catch { parsed = null }
  }
  if (!parsed || typeof parsed !== 'object') {
    jsonTree.hidden = true
    output.hidden = false
    return
  }
  const built = T.buildJsonTreeHtml(parsed, {
    levelLimit: JSON_LEVEL_MAP[state.level] || '3',
    nodeState: state.nodeState,
  })
  state.treeValues = built.values
  jsonTreeBody.innerHTML = built.html
  jsonTree.hidden = false
  output.hidden = true
  if (state.selectedPath && built.values.has(state.selectedPath)) {
    jsonTreePath.textContent = state.selectedPath
    treeCopyPath.disabled = false
    treeCopyNode.disabled = false
  } else {
    state.selectedPath = ''
    jsonTreePath.textContent = '点击节点查看路径'
    treeCopyPath.disabled = true
    treeCopyNode.disabled = true
  }
}

function saveTranslateConfig() {
  const patch = {
    enabled: $('#ai-enabled').checked,
    apiKey: $('#ai-apikey').value.trim(),
    baseUrl: $('#ai-baseurl').value.trim(),
    model: $('#ai-model').value.trim(),
    dictionaryGuard: $('#ai-guard').checked,
  }
  TR.saveConfig(patch)
  states.translate.aiMode = TR.aiEnabled()
  renderTranslateOptions()
  setMessage('success', states.translate.aiMode ? 'AI 配置已保存并启用' : '配置已保存，当前仍为离线模式')
}

function resetTranslateConfig() {
  TR.resetConfig()
  states.translate.aiMode = TR.aiEnabled()
  renderTranslateOptions()
  setMessage('success', '已恢复文件默认配置')
}

function stopClock() {
  if (clockTimer) {
    window.clearInterval(clockTimer)
    clockTimer = null
  }
}

function tickClock() {
  const now = Date.now()
  const sec = $('#live-sec')
  const ms = $('#live-ms')
  const beijing = $('#live-bj')
  if (sec) sec.textContent = String(Math.floor(now / 1000))
  if (ms) ms.textContent = String(now)
  if (beijing) beijing.textContent = T.formatBeijing(now)
}

function renderClock() {
  dynamicOptions.innerHTML = `
    <div class="live-clock is-hero" role="timer" aria-label="实时时间戳">
      <div class="live-hero-head">
        <span class="live-hero-label">现在</span>
        <span class="live-hero-tz">UTC+8 · 北京</span>
      </div>
      <div class="live-hero-time"><code id="live-bj">—</code></div>
      <div class="live-hero-stamps">
        <span class="live-clock-item">10 位 <code id="live-sec">—</code></span>
        <span class="live-clock-item">13 位 <code id="live-ms">—</code></span>
      </div>
    </div>`
  stopClock()
  tickClock()
  clockTimer = window.setInterval(tickClock, 250)
}

function renderDynamicOptions() {
  base64Options.hidden = currentTool !== 'base64'
  dynamicOptions.hidden = currentTool === 'base64'
  stopClock()

  if (currentTool === 'advanced') renderAdvancedOptions()
  else if (currentTool === 'crypto') renderCryptoOptions()
  else if (currentTool === 'timestamp') renderClock()
  else if (currentTool === 'translate') renderTranslateOptions()
  else if (currentTool === 'json') renderJsonOptions()
  else {
    dynamicOptions.innerHTML = ''   // 无参数页（curl / image）清掉残留，防串台
  }
}

function updateRunLabel() {
  if (currentTool === 'advanced') {
    const params = states.advanced.params
    const item = T.ALGORITHMS.find((entry) => entry.name === params.algorithm)
    runLabel.textContent = reverseLabel(item, params) || '计算'
  } else {
    runLabel.textContent = tools[currentTool].action
  }
}

function hidePreview() {
  imagePreview.hidden = true
  imagePreviewImg.removeAttribute('src')
}

function renderPreview() {
  const state = currentState()
  const visible = (currentTool === 'image' || currentTool === 'base64') && Boolean(state.preview)
  if (!visible) imagePreviewImg.style.width = ''
  imagePreview.hidden = !visible
  if (!visible) imagePreviewImg.removeAttribute('src')
  else {
    if (imagePreviewImg.getAttribute('src') !== state.preview) {
      imagePreviewImg.style.width = ''
      imagePreviewImg.src = state.preview
    }
  }
}

function renderTool(toolId) {
  currentTool = toolId
  const config = tools[toolId]
  const state = currentState()

  if (toolId === 'base64') renderBase64Options()
  renderDynamicOptions()

  $$('.nav-item').forEach((button) => {
    const active = button.dataset.tool === toolId
    button.classList.toggle('is-active', active)
    if (active) button.setAttribute('aria-current', 'page')
    else button.removeAttribute('aria-current')
  })

  document.title = `${config.title} · 逆向聚合工具`
  $('#titlebar-context').textContent = config.context
  $('#tool-kicker').textContent = config.context
  $('#tool-title').textContent = config.title
  $('#tool-description').textContent = config.description
  $('#input-label').textContent = config.inputLabel
  $('#output-label').textContent = config.outputLabel
  $('#input-format').textContent = config.inputFormat
  $('#output-format').textContent = config.outputFormat

  input.value = state.input
  input.placeholder = config.inputPlaceholder
  output.value = state.output
  output.placeholder = config.outputPlaceholder
  output.classList.toggle('json-output', toolId === 'crypto' || toolId === 'json')

  if (toolId !== 'translate') moduleNote.hidden = true

  runButton.disabled = false
  updateRunLabel()
  runButton.title = `${runLabel.textContent}（Enter，Shift+Enter 换行）`

  window.clearTimeout(copyFeedbackTimer)
  copyButton.textContent = '复制'
  renderPreview()
  renderJsonTree()
  renderOutputState()
  updateReadouts()
  renderMessage()
}

function switchTool(toolId, { focusInput = true } = {}) {
  if (!tools[toolId]) return
  renderTool(toolId)
  if (focusInput) input.focus({ preventScroll: true })
}

function markInputDirty() {
  const state = currentState()
  state.dirty = Boolean(state.output)
  renderOutputState()
  updateReadouts()
  if (state.output) setMessage('neutral', `输入或参数已修改，请重新${runLabel.textContent}`)
  else setMessage('neutral', defaultHint())
}

/* ============ 各工具执行器 ============ */

function execBase64(text) {
  const state = states.base64
  if (state.mode === 'encode') {
    const result = T.b64Encode(text, { urlSafe: state.urlSafe })
    return {
      output: result.text,
      message: state.urlSafe ? 'URL-safe 编码完成' : '编码完成',
      inputFormat: 'UTF-8',
      outputFormat: state.urlSafe ? 'BASE64URL' : 'BASE64',
    }
  }
  const result = T.b64Decode(text, { urlSafe: state.urlSafe, autoPad: state.autoPad })

  // 解出来是图片字节（PNG/JPEG/WebP/GIF/BMP/ICO）就直接在面板里预览，
  // 不再硬按 UTF-8 解码成乱码——滑块验证码的背景图 / 滑块图就是这么看的。
  const mime = T.sniffImageMime(result.bytes)
  if (mime) {
    const dataUri = `data:${mime};base64,${bytesToBase64(result.bytes)}`
    const out = presentImage(state, result.bytes, mime, dataUri, `识别为 ${mime.split('/')[1].toUpperCase()} 图片 · 已在下方预览`)
    out.inputFormat = state.urlSafe ? 'BASE64URL' : 'BASE64'
    return out
  }
  if (!result.utf8) throw new Error('解码结果不是合法 UTF-8 文本（是二进制数据，且不是常见图片格式）')

  const messageTextValue = result.paddingAdded > 0
    ? `已自动补齐 ${result.paddingAdded} 个 =`
    : !state.autoPad ? '未补齐 · 自动补齐已关闭' : '未补齐 · 填充已完整'
  return {
    output: result.text,
    message: messageTextValue,
    inputFormat: state.urlSafe ? 'BASE64URL' : 'BASE64',
    outputFormat: 'UTF-8',
  }
}

function execCurl(text) {
  const { code, warnings } = T.curlToRequests(text)
  return {
    output: code,
    message: warnings.length ? `已转换，${warnings.length} 处需人工确认` : '已转换为 requests 脚本',
    inputFormat: 'CURL',
    outputFormat: 'PYTHON',
  }
}

function execTimestamp(text) {
  const source = text.trim()
  if (/^\d{10}$/.test(source)) {
    const ms = Number(source) * 1000
    return {
      output: `北京时间    ${T.formatBeijing(ms)}\n秒级时间戳   ${source}\n毫秒时间戳   ${ms}`,
      message: '秒级时间戳 → 北京时间',
      inputFormat: 'UNIX 10',
      outputFormat: 'UTC+8',
    }
  }
  if (/^\d{13}$/.test(source)) {
    return {
      output: `北京时间    ${T.formatBeijing(Number(source))}\n秒级时间戳   ${Math.floor(Number(source) / 1000)}\n毫秒时间戳   ${source}`,
      message: '毫秒时间戳 → 北京时间',
      inputFormat: 'UNIX 13',
      outputFormat: 'UTC+8',
    }
  }
  const { sec, ms } = T.beijingToTs(source)
  return {
    output: `秒级时间戳   ${sec}\n毫秒时间戳   ${ms}\n北京时间    ${source}`,
    message: '北京时间 → 时间戳',
    inputFormat: 'UTC+8',
    outputFormat: 'UNIX',
  }
}

function execCrypto(text) {
  const state = states.crypto
  const results = T.runAll({
    text,
    inputFormat: 'Utf8',
    outputFormat: 'Hex',
    password: state.key || undefined,
    keyFormat: 'Utf8',
    decrypt: state.decrypt,
    mode: 'CBC',
    padding: 'Pkcs7',
  })
  return {
    output: JSON.stringify(results, null, 2),
    message: `已计算 ${Object.keys(results).length} 种算法${state.decrypt ? '（可逆算法）' : ''} · JSON`,
    inputFormat: 'UTF-8',
    outputFormat: 'JSON',
  }
}

function execAdvanced(text) {
  const params = states.advanced.params
  const item = T.ALGORITHMS.find((entry) => entry.name === params.algorithm)
  if (!item) throw new Error('请选择算法')

  const result = T.runAlgorithm(item, {
    text,
    inputFormat: params.inputFormat || 'Utf8',
    outputFormat: 'Hex',
    password: params.password || '',
    keyFormat: params.keyFormat || 'Utf8',
    publicKey: params.publicKey || '',
    iv: params.iv || '',
    mode: params.mode || 'CBC',
    padding: params.padding || 'Pkcs7',
    decrypt: Boolean(params.decrypt),
    signMode: Boolean(params.signMode),
    cipherMode: params.cipherMode,
    userId: params.userId,
    salt: params.salt,
    saltFormat: params.saltFormat,
    iterations: params.iterations,
    keyLength: params.keyLength,
    hash: params.hash,
  })

  return {
    output: String(result),
    message: `${item.name} · ${reverseLabel(item, params) || '计算'}完成`,
    inputFormat: (params.inputFormat || 'Utf8').toUpperCase(),
    outputFormat: item.category === 'symmetric' && !params.decrypt ? 'BASE64 (密文)' : 'HEX / TEXT',
  }
}

function sniffImage(bytes) {
  return T.sniffImageMime(bytes)
}

function parseImageBase64(raw) {
  let source = String(raw).trim()
  let declared = null
  const dataUri = source.match(/^data:(image\/[a-z0-9.+-]+);base64,([\s\S]*)$/i)
  if (dataUri) {
    declared = dataUri[1].toLowerCase()
    source = dataUri[2]
  }
  source = source.replace(/\s+/g, '')
  if (!source) throw new Error('请输入图片 Base64')

  const body = source.replace(/=+$/, '')
  const remainder = body.length % 4
  if (remainder === 1) throw new Error('长度不合法，补 = 也无法修复')
  const final = body + '='.repeat(remainder ? 4 - remainder : 0)

  let binary
  try { binary = atob(final) } catch { throw new Error('不是合法的 Base64 字符串') }
  const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0))
  const sniffed = sniffImage(bytes)
  if (!sniffed && !declared) throw new Error('无法识别图片格式，请确认内容为图片 Base64')
  if (declared && sniffed && declared !== sniffed) throw new Error(`声明的 ${declared} 与实际 ${sniffed} 不一致`)
  const mime = sniffed || declared
  if (!mime.startsWith('image/')) throw new Error('仅支持图片格式')

  return { bytes, mime, dataUri: `data:${mime};base64,${final}` }
}

function bytesToBase64(bytes) {
  let bin = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK))
  }
  return btoa(bin)
}

// 通过 canvas 读透明像素占比：滑块/拼图块通常是透明底小图，背景图整幅不透明。
// 只做参考判断，canvas 不可用时静默退回尺寸信息。
function analyzeImageKind(img) {
  try {
    const w = img.naturalWidth
    const h = img.naturalHeight
    if (!w || !h) return '无法分析'
    const scale = Math.min(1, 400 / Math.max(w, h))
    const cw = Math.max(1, Math.round(w * scale))
    const ch = Math.max(1, Math.round(h * scale))
    const canvas = document.createElement('canvas')
    canvas.width = cw
    canvas.height = ch
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    ctx.drawImage(img, 0, 0, cw, ch)
    const data = ctx.getImageData(0, 0, cw, ch).data
    let transparent = 0
    for (let i = 3; i < data.length; i += 4) if (data[i] < 16) transparent++
    const ratio = transparent / (cw * ch)
    if (ratio > 0.02) {
      return `含透明通道（透明像素约 ${Math.round(ratio * 100)}%）· 更像滑块 / 拼图块`
    }
    return '整幅不透明 · 更像背景图'
  } catch {
    return '无法分析'
  }
}

function imageInfoLines(mime, bytes) {
  return [
    `格式       ${mime}`,
    `字节数     ${T.formatBytes(bytes.length)}`,
    `Base64 长  ${formatNumber(Math.ceil(bytes.length / 3) * 4)} 字符`,
    '尺寸       读取中…',
    '来源判断   分析中…',
  ]
}

// 图片加载完成后补齐尺寸与「背景图 / 滑块图」参考判断
function attachImageMeta(state, dataUri) {
  const apply = () => {
    if (currentTool !== 'image' && currentTool !== 'base64') return
    if (state.preview !== dataUri) return
    if (!imagePreviewImg.naturalWidth) return
    const size = `${imagePreviewImg.naturalWidth} × ${imagePreviewImg.naturalHeight}`
    const kind = analyzeImageKind(imagePreviewImg)
    // 小图（滑块块常见 40–120px）放大 2 倍并保持像素清晰，方便看清形状
    const small = imagePreviewImg.naturalWidth < 140
    imagePreviewImg.style.width = small ? `${imagePreviewImg.naturalWidth * 2}px` : ''
    state.output = state.output
      .replace(/尺寸\s+读取中…/, `尺寸       ${size}`)
      .replace(/来源判断\s+分析中…/, `来源判断   ${kind}`)
    output.value = state.output
    updateReadouts()
  }
  imagePreviewImg.onload = apply
  // 同一张图再次执行时不会重新触发 load，这里直接补算
  if (imagePreviewImg.getAttribute('src') === dataUri && imagePreviewImg.complete) apply()
}

function presentImage(state, bytes, mime, dataUri, message) {
  state.preview = dataUri
  attachImageMeta(state, dataUri)
  return {
    output: imageInfoLines(mime, bytes).join('\n'),
    message,
    inputFormat: 'BASE64 / DATA URI',
    outputFormat: mime.toUpperCase(),
  }
}

function execImage(text) {
  const parsed = parseImageBase64(text)
  return presentImage(currentState(), parsed.bytes, parsed.mime, parsed.dataUri, '图片已在本地预览')
}

async function execTranslate(text) {
  const output = await TR.translate(text)
  const partial = /AI 未返回译文|已回退离线术语库|未收录/.test(output)
  const rows = output.split('\n').filter((line) => line.includes(' → '))
  const properOnly = rows.length > 0 && rows.every((line) => line.includes('专名，保留原文'))
  const message = partial
    ? '翻译完成 · 部分术语未识别（详见结果标注）'
    : properOnly
      ? '命中专名 · 保留原文（未调用 AI）'
      : (states.translate.aiMode ? 'AI 翻译完成' : '离线术语库翻译完成')
  return {
    output,
    message,
    inputFormat: 'EN / ZH',
    outputFormat: 'ZH / EN',
  }
}

const JSON_MODE_MAP = { 格式化: 'format', 压缩: 'minify', 转义: 'escape', 去转义: 'unescape', 取值: 'extract' }

function execJson(text) {
  const state = states.json
  const result = T.jsonProcess(text, {
    action: JSON_MODE_MAP[state.mode] || 'format',
    indent: state.indent,
    path: state.path,
    repair: state.repair,
  })
  const isJsonOut = ['format', 'minify', 'extract'].includes(JSON_MODE_MAP[state.mode])
  return {
    output: result.text,
    message: result.meta.message,
    inputFormat: state.mode === '转义' ? 'TEXT' : state.mode === '去转义' ? 'STRING' : 'JSON',
    outputFormat: state.mode === '转义' ? 'STRING' : isJsonOut ? 'JSON / TEXT' : 'TEXT',
  }
}

async function dispatch(tool, text) {
  if (tool === 'base64') return execBase64(text)
  if (tool === 'curl') return execCurl(text)
  if (tool === 'timestamp') return execTimestamp(text)
  if (tool === 'crypto') return execCrypto(text)
  if (tool === 'advanced') return execAdvanced(text)
  if (tool === 'image') return execImage(text)
  if (tool === 'translate') return execTranslate(text)
  if (tool === 'json') return execJson(text)
  throw new Error('未知工具')
}

async function executeCurrent() {
  const state = currentState()

  if (!state.input) {
    state.output = ''
    state.preview = null
    state.dirty = false
    output.value = ''
    hidePreview()
    renderOutputState()
    updateReadouts()
    setMessage('neutral', '请输入内容后再执行')
    return
  }

  // AI 模式可能等待网络，先给即时反馈并锁住按钮，防重复提交
  if (currentTool === 'translate' && states.translate.aiMode) {
    setMessage('neutral', 'AI 翻译中…')
    runButton.disabled = true
  }

  try {
    const result = await dispatch(currentTool, state.input)
    state.output = result.output
    state.dirty = false
    output.value = state.output
    $('#input-format').textContent = result.inputFormat
    $('#output-format').textContent = result.outputFormat
    setMessage('success', result.message)
  } catch (error) {
    state.output = ''
    state.preview = null
    state.dirty = false
    output.value = ''
    hidePreview()
    const detail = error instanceof Error ? error.message : ''
    setMessage('error', /[一-鿿]/.test(detail) ? detail : '计算失败，请检查输入或参数')
  } finally {
    if (currentTool === 'translate' && states.translate.aiMode) runButton.disabled = false
  }

  renderPreview()
  renderJsonTree()
  renderOutputState()
  updateReadouts()
}

/* ============ 原生窗口 ============ */

function hasTauri() {
  return Boolean(window.__TAURI_INTERNALS__)
}

function paintShortcutControls() {
  shortcutEnabled.checked = shortcutCfg.enabled
  shortcutScheme.value = shortcutCfg.scheme
  shortcutScheme.disabled = !shortcutCfg.enabled
  keyboardHint.textContent = !shortcutCfg.enabled
    ? '快捷键已关闭'
    : (shortcutCfg.scheme === 'ctrlshift'
      ? 'Ctrl+Shift 1–8 切换工具 · Enter 执行'
      : 'Alt 1–8 切换工具 · Enter 执行')
}

async function applyShortcuts() {
  paintShortcutControls()
  localStorage.setItem(SHORTCUT_STORAGE_KEY, JSON.stringify(shortcutCfg))
  if (!hasTauri()) return
  try {
    const { invoke } = await import('@tauri-apps/api/core')
    const status = await invoke('set_shortcuts', { enabled: shortcutCfg.enabled, scheme: shortcutCfg.scheme })
    if (status) setMessage('neutral', status)
  } catch (error) {
    setMessage('error', `快捷键设置失败：${error}`)
  }
}

async function bindNativeShortcuts() {
  if (!hasTauri()) return
  try {
    const [{ listen }, { invoke }] = await Promise.all([
      import('@tauri-apps/api/event'),
      import('@tauri-apps/api/core'),
    ])
    await listen('tool-shortcut', (event) => {
      const index = Number(event.payload) - 1
      if (index >= 0 && index < toolOrder.length) switchTool(toolOrder[index])
    })
    const status = await invoke('set_shortcuts', { enabled: shortcutCfg.enabled, scheme: shortcutCfg.scheme })
    if (status) setMessage('neutral', status)
  } catch (error) {
    setMessage('error', `快捷键初始化失败：${error}`)
  }
}

async function getNativeWindow() {
  if (!hasTauri()) throw new Error('Tauri unavailable')
  if (!nativeWindowPromise) {
    nativeWindowPromise = import('@tauri-apps/api/window').then(({ getCurrentWindow }) => getCurrentWindow())
  }
  return nativeWindowPromise
}

function paintPinButton() {
  pinButton.classList.toggle('is-on', pinned)
  pinButton.setAttribute('aria-pressed', String(pinned))
  pinLabel.textContent = pinned ? '取消置顶' : '置顶'
  pinButton.title = pinned ? '取消窗口置顶（Alt+T）' : '将窗口置于最前（Alt+T）'
}

async function togglePin() {
  if (!hasTauri()) {
    setMessage('neutral', '浏览器预览无法使用原生置顶')
    return
  }
  const next = !pinned
  pinButton.disabled = true
  try {
    const windowHandle = await getNativeWindow()
    await windowHandle.setAlwaysOnTop(next)
    pinned = next
    try { localStorage.setItem(PIN_STORAGE_KEY, pinned ? '1' : '0') } catch { /* 忽略存储失败 */ }
    paintPinButton()
    setMessage('success', pinned ? '窗口已置顶' : '已取消窗口置顶')
  } catch {
    setMessage('error', '置顶失败，请检查窗口权限')
  } finally {
    pinButton.disabled = false
  }
}

async function runWindowAction(action) {
  if (!hasTauri()) {
    setMessage('neutral', '窗口控制需在 Tauri 程序中使用')
    return
  }
  try {
    const windowHandle = await getNativeWindow()
    if (action === 'minimize') await windowHandle.minimize()
    if (action === 'maximize') await windowHandle.toggleMaximize()
    if (action === 'close') await windowHandle.close()
  } catch {
    setMessage('error', '窗口操作失败，请检查权限')
  }
}

async function restorePin() {
  if (!hasTauri()) {
    pinButton.title = '原生置顶需在 Tauri 程序中运行'
    return
  }
  try {
    pinned = localStorage.getItem(PIN_STORAGE_KEY) === '1'
  } catch {
    pinned = false
  }
  if (pinned) {
    try {
      const windowHandle = await getNativeWindow()
      await windowHandle.setAlwaysOnTop(true)
      paintPinButton()
    } catch {
      pinned = false
      paintPinButton()
      setMessage('error', '置顶恢复失败，请检查窗口权限')
    }
  }
}

/* ============ 剪贴板 ============ */

async function writeClipboard(text) {
  if (navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return
    } catch { /* 降级到 execCommand */ }
  }
  const proxy = document.createElement('textarea')
  proxy.className = 'clipboard-proxy'
  proxy.value = text
  proxy.setAttribute('readonly', '')
  document.body.append(proxy)
  proxy.select()
  const copied = document.execCommand('copy')
  proxy.remove()
  if (!copied) throw new Error('copy failed')
}

async function copyOutput() {
  const state = currentState()
  if (!state.output || state.dirty) return
  try {
    await writeClipboard(state.output)
    copyButton.textContent = '已复制'
    setMessage('success', '结果已复制')
    window.clearTimeout(copyFeedbackTimer)
    copyFeedbackTimer = window.setTimeout(() => { copyButton.textContent = '复制' }, 800)
  } catch {
    setMessage('error', '复制失败，请手动选择结果')
  }
}

/* ============ 事件 ============ */

nav.addEventListener('click', (event) => {
  const button = event.target.closest('[data-tool]')
  if (button) switchTool(button.dataset.tool)
})

input.addEventListener('input', () => {
  currentState().input = input.value
  markInputDirty()
})

clearButton.addEventListener('click', () => {
  const state = currentState()
  state.input = ''
  state.output = ''
  state.preview = null
  state.dirty = false
  input.value = ''
  output.value = ''
  hidePreview()
  renderJsonTree()
  renderOutputState()
  updateReadouts()
  setMessage('neutral', '已清空，粘贴内容即可继续')
  input.focus()
})

runButton.addEventListener('click', executeCurrent)
copyButton.addEventListener('click', copyOutput)
pinButton.addEventListener('click', togglePin)

jsonTreeBody.addEventListener('click', (event) => {
  const row = event.target.closest('.jt-row')
  if (!row) return
  const path = row.dataset.path
  const state = states.json
  state.selectedPath = path
  $$('.jt-row.is-selected').forEach((el) => el.classList.remove('is-selected'))
  row.classList.add('is-selected')
  jsonTreePath.textContent = path
  treeCopyPath.disabled = false
  treeCopyNode.disabled = state.treeValues.has(path) ? false : true
  if (row.dataset.container === '1') {
    const current = state.nodeState[path]
    const level = JSON_LEVEL_MAP[state.level] || '3'
    const collapsedByDefault = level === 'none' || (level !== 'all' && Number(row.style.getPropertyValue('--d')) >= Number(level))
    const isCollapsed = current === 'closed' || (current !== 'open' && collapsedByDefault)
    state.nodeState[path] = isCollapsed ? 'open' : 'closed'
    renderJsonTree()
  }
})

treeCopyPath.addEventListener('click', async () => {
  if (!states.json.selectedPath) return
  await writeClipboard(states.json.selectedPath)
  treeCopyPath.textContent = '已复制'
  window.setTimeout(() => { treeCopyPath.textContent = '复制路径' }, 800)
})

treeCopyNode.addEventListener('click', async () => {
  const path = states.json.selectedPath
  if (!path || !states.json.treeValues.has(path)) return
  const value = states.json.treeValues.get(path)
  const text = typeof value === 'string' ? value : JSON.stringify(value, null, 2)
  await writeClipboard(text)
  treeCopyNode.textContent = '已复制'
  window.setTimeout(() => { treeCopyNode.textContent = '复制节点' }, 800)
})

base64Options.addEventListener('click', (event) => {
  const button = event.target.closest('[data-mode]')
  if (!button || currentTool !== 'base64') return
  const state = states.base64
  if (state.mode === button.dataset.mode) return
  state.mode = button.dataset.mode
  state.output = ''
  state.preview = null
  state.dirty = false
  state.message = null
  renderTool('base64')
  input.focus()
})

urlSafe.addEventListener('change', () => {
  states.base64.urlSafe = urlSafe.checked
  renderBase64Options()
  $('#titlebar-context').textContent = tools.base64.context
  $('#tool-kicker').textContent = tools.base64.context
  markInputDirty()
})

autoPad.addEventListener('change', () => {
  states.base64.autoPad = autoPad.checked
  markInputDirty()
})

function applyParam(name, value, structural) {
  if (currentTool === 'advanced') states.advanced.params[name] = value
  else if (currentTool === 'crypto') {
    if (name === 'cryptoKey') states.crypto.key = value
    if (name === 'cryptoDecrypt') states.crypto.decrypt = value
  } else if (currentTool === 'json') {
    if (name === 'jsonMode') states.json.mode = value
    if (name === 'jsonIndent') states.json.indent = value
    if (name === 'jsonPath') states.json.path = value
    if (name === 'jsonRepair') states.json.repair = value
    if (name === 'jsonView') states.json.view = value
    if (name === 'jsonLevel') { states.json.level = value; states.json.nodeState = {} }
  } else return

  const viewOnly = currentTool === 'json' && ['jsonView', 'jsonLevel'].includes(name)
  if (!viewOnly) markInputDirty()
  if (structural || viewOnly) {
    renderDynamicOptions()
    renderJsonTree()
    updateRunLabel()
    runButton.title = `${runLabel.textContent}（Enter，Shift+Enter 换行）`
    renderMessage()
  }
}

dynamicOptions.addEventListener('input', (event) => {
  const element = event.target.closest('[data-param]')
  if (!element || element.type === 'checkbox' || element.tagName === 'SELECT') return
  applyParam(element.dataset.param, element.value, false)
})

dynamicOptions.addEventListener('change', (event) => {
  const element = event.target.closest('[data-param]')
  if (!element) return
  const value = element.type === 'checkbox' ? element.checked : element.value
  const structural = ['algorithm', 'signMode', 'decrypt', 'cryptoDecrypt', 'jsonMode'].includes(element.dataset.param)
  applyParam(element.dataset.param, value, structural)
})

dynamicOptions.addEventListener('click', (event) => {
  if (currentTool !== 'translate') return
  if (event.target.closest('#ai-save')) saveTranslateConfig()
  else if (event.target.closest('#ai-reset')) resetTranslateConfig()
})

document.addEventListener('click', (event) => {
  const button = event.target.closest('[data-window-action]')
  if (button) runWindowAction(button.dataset.windowAction)
})

function shortcutDigit(event) {
  if (/^[1-8]$/.test(event.key)) return Number(event.key)
  const match = /^(?:Digit|Numpad)([1-8])$/.exec(event.code || '')
  return match ? Number(match[1]) : 0
}

document.addEventListener('keydown', (event) => {
  const tag = event.target?.tagName
  const isButton = tag === 'BUTTON' || tag === 'SELECT' || tag === 'A'
  // Enter 执行（Shift+Enter 换行，Ctrl+Enter 兼容旧习惯）
  if ((event.key === 'Enter' || (event.ctrlKey && event.key === 'Enter')) && !event.shiftKey && !isButton) {
    event.preventDefault()
    executeCurrent()
    return
  }
  // Tauri 下 Alt/Ctrl+Shift+1~8 由 Rust 原生热键转发，避免 WebView2 吞键或重复触发
  if (!hasTauri() && shortcutCfg.enabled) {
    const schemeOk = shortcutCfg.scheme === 'ctrlshift'
      ? (event.ctrlKey && event.shiftKey && !event.altKey)
      : (event.altKey && !event.ctrlKey && !event.shiftKey)
    const digit = schemeOk ? shortcutDigit(event) : 0
    if (digit) {
      event.preventDefault()
      switchTool(toolOrder[digit - 1])
      return
    }
  }
  if (shortcutCfg.enabled && event.altKey && event.key.toLowerCase() === 't') {
    event.preventDefault()
    togglePin()
  }
})

shortcutEnabled.addEventListener('change', () => {
  shortcutCfg.enabled = shortcutEnabled.checked
  applyShortcuts()
})
shortcutScheme.addEventListener('change', () => {
  shortcutCfg.scheme = shortcutScheme.value === 'ctrlshift' ? 'ctrlshift' : 'alt'
  applyShortcuts()
})

paintPinButton()
paintShortcutControls()
bindNativeShortcuts()
renderTool('base64')
executeCurrent()
setMessage('neutral', '示例已就绪，粘贴文本即可重新编码')
restorePin()
