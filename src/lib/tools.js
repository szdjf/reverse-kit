// 纯计算层：不碰 DOM。所有函数在内存中完成，不联网、不写盘。
import CryptoJS from 'crypto-js'
import smCrypto from 'sm-crypto'
const { sm2, sm3, sm4 } = smCrypto

const encoder = new TextEncoder()
const decoder = new TextDecoder('utf-8', { fatal: true })
const OFFSET = 8 * 60 * 60 * 1000

/* ============ 通用 ============ */

export function byteLength(text) {
  return encoder.encode(text ?? '').length
}

export function formatBytes(n) {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

/* ============ Base64 编解码（FR-03） ============ */

function binaryToBase64(bin) {
  let out = ''
  const CHUNK = 0x8000
  for (let i = 0; i < bin.length; i += CHUNK) out += btoa(bin.slice(i, i + CHUNK))
  return out
}

export function b64Encode(text, { urlSafe = false, wrap = false } = {}) {
  const bytes = encoder.encode(text ?? '')
  let bin = ''
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i])
  let out = binaryToBase64(bin)
  if (urlSafe) out = out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  if (wrap) out = out.replace(/(.{76})/g, '$1\n').replace(/\n$/, '')
  return { text: out, paddingAdded: 0 }
}

// 按魔数识别常见图片格式，不信任扩展名或声明，返回 MIME 或 null。
export function sniffImageMime(bytes) {
  const at = (i) => bytes[i]
  if (at(0) === 0x89 && at(1) === 0x50 && at(2) === 0x4e && at(3) === 0x47) return 'image/png'
  if (at(0) === 0xff && at(1) === 0xd8 && at(2) === 0xff) return 'image/jpeg'
  if (at(0) === 0x47 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x38) return 'image/gif'
  if (at(0) === 0x52 && at(1) === 0x49 && at(2) === 0x46 && at(3) === 0x46 && at(8) === 0x57 && at(9) === 0x45 && at(10) === 0x42 && at(11) === 0x50) return 'image/webp'
  if (at(0) === 0x42 && at(1) === 0x4d) return 'image/bmp'
  if (at(0) === 0x00 && at(1) === 0x00 && at(2) === 0x01 && at(3) === 0x00) return 'image/x-icon'
  return null
}

export function b64Decode(input, { urlSafe = false, autoPad = true } = {}) {
  let s = String(input ?? '').trim().replace(/\s+/g, '')
  // 接口返回图片时常见 data:image/png;base64,... 前缀，解码前直接剥掉
  s = s.replace(/^data:[a-z0-9.+-]+\/[a-z0-9.+-]+;base64,/i, '')
  if (urlSafe) s = s.replace(/-/g, '+').replace(/_/g, '/')

  const body = s.replace(/=+$/, '')
  const existing = s.length - body.length
  const r = body.length % 4
  if (r === 1) throw new Error('长度不合法，补 = 也无法修复')

  const needed = r === 0 ? 0 : 4 - r
  const toAdd = autoPad ? Math.max(0, needed - existing) : 0
  const final = body + '='.repeat(existing + toAdd)

  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(final) || final.length % 4 !== 0) {
    throw new Error('不是合法的 Base64 字符串')
  }

  let bin
  try { bin = atob(final) } catch { throw new Error('不是合法的 Base64 字符串') }
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0))
  // 图片等二进制数据不是合法 UTF-8，这里不直接抛错，交给调用方判断是不是图片
  let text = ''
  let utf8 = true
  try { text = decoder.decode(bytes) } catch { utf8 = false }
  return { text, bytes, utf8, paddingAdded: toAdd }
}

/* ============ 时间戳（FR-02） ============ */

export function tsToBeijing(raw) {
  const s = String(raw ?? '').trim()
  if (!/^\d{10}$/.test(s) && !/^\d{13}$/.test(s)) {
    throw new Error('仅支持 10 位秒级或 13 位毫秒级时间戳')
  }
  const ms = s.length === 10 ? Number(s) * 1000 : Number(s)
  return formatBeijing(ms)
}

export function formatBeijing(ms) {
  const d = new Date(ms + OFFSET)
  const pad = (n) => String(n).padStart(2, '0')
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ` +
    `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`
}

export function beijingToTs(raw) {
  const s = String(raw ?? '').trim()
  const m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})[ T](\d{1,2}):(\d{1,2}):(\d{1,2})$/)
  if (!m) throw new Error('请输入 2026-05-28 12:02:53 格式的北京时间')
  const nums = m.slice(1).map(Number)
  const utc = Date.UTC(nums[0], nums[1] - 1, nums[2], nums[3], nums[4], nums[5])
  const d = new Date(utc)
  if (d.getUTCMonth() !== nums[1] - 1 || d.getUTCDate() !== nums[2] || d.getUTCHours() !== nums[3]) {
    throw new Error('日期时间不合法')
  }
  const ms = utc - OFFSET
  return { sec: Math.floor(ms / 1000), ms }
}

/* ============ curl 转 requests（FR-01） ============ */

function tokenizeCurl(input) {
  const tokens = []
  let cur = ''
  let quote = null
  let escape = false
  const s = String(input).replace(/\\\r?\n/g, ' ')
  for (let i = 0; i < s.length; i++) {
    const ch = s[i]
    if (escape) { cur += ch; escape = false; continue }
    if (ch === '\\' && quote !== "'") { escape = true; continue }
    if (quote) {
      if (ch === quote) quote = null
      else cur += ch
      continue
    }
    if (ch === '"' || ch === "'") { quote = ch; continue }
    if (/\s/.test(ch)) {
      if (cur) { tokens.push(cur); cur = '' }
      continue
    }
    cur += ch
  }
  if (cur) tokens.push(cur)
  return tokens
}

function pyStr(s) {
  return '"' + String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r') + '"'
}

function dictLines(obj, indent = '    ') {
  return Object.entries(obj).map(([k, v]) => `${indent}${pyStr(k)}: ${pyStr(v)},`).join('\n')
}

export function curlToRequests(input) {
  const tokens = tokenizeCurl(input)
  const warnings = []
  let method = null
  let url = ''
  const headers = {}
  const cookies = {}
  let body = null
  let bodyRaw = false
  let proxy = ''
  let insecure = false
  const form = {}

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    const next = () => tokens[++i] || ''
    if (t === 'curl') continue
    if (t === '-X' || t === '--request') method = next().toUpperCase()
    else if (t.startsWith('--request=')) method = t.slice(10).toUpperCase()
    else if (t === '-H' || t === '--header') {
      const h = next()
      const idx = h.indexOf(':')
      if (idx > 0) {
        const k = h.slice(0, idx).trim()
        const v = h.slice(idx + 1).trim()
        if (k.toLowerCase() === 'cookie') {
          v.split(';').forEach((pair) => {
            const p = pair.trim()
            const eq = p.indexOf('=')
            if (eq > 0) cookies[p.slice(0, eq).trim()] = p.slice(eq + 1).trim()
          })
        } else headers[k] = v
      }
    } else if (t.startsWith('--header=')) {
      const h = t.slice(9); const idx = h.indexOf(':')
      if (idx > 0) headers[h.slice(0, idx).trim()] = h.slice(idx + 1).trim()
    } else if (t === '-b' || t === '--cookie') {
      next().split(';').forEach((pair) => {
        const p = pair.trim(); const eq = p.indexOf('=')
        if (eq > 0) cookies[p.slice(0, eq).trim()] = p.slice(eq + 1).trim()
      })
    } else if (t === '-A' || t === '--user-agent') headers['User-Agent'] = next()
    else if (t === '-e' || t === '--referer') headers['Referer'] = next()
    else if (t === '-d' || t === '--data' || t === '--data-raw' || t === '--data-binary') body = next()
    else if (t === '--data-urlencode') {
      const d = next(); const eq = d.indexOf('=')
      if (eq > 0) form[d.slice(0, eq)] = d.slice(eq + 1); else bodyRaw = true
    } else if (t === '-F' || t === '--form') {
      const f = next(); const eq = f.indexOf('=')
      if (eq > 0 && !f.slice(eq + 1).startsWith('@')) form[f.slice(0, eq)] = f.slice(eq + 1)
      else warnings.push(`未处理 multipart 字段: ${f}`)
    } else if (t === '-x' || t === '--proxy') proxy = next()
    else if (t === '-k' || t === '--insecure') insecure = true
    else if (t === '--compressed') headers['Accept-Encoding'] = 'gzip, deflate, br'
    else if (t === '-u' || t === '--user') warnings.push('-u/--user 需手动补 auth 参数')
    else if (t === '-L' || t === '--location' || t === '-v' || t === '--verbose' || t === '-s' || t === '--silent') { /* 无需映射 */ }
    else if (t.startsWith('-')) warnings.push(`未识别参数: ${t}`)
    else if (!url) url = t
    else warnings.push(`未识别位置参数: ${t}`)
  }

  let finalUrl = url
  const params = {}
  try {
    const u = new URL(url)
    u.searchParams.forEach((v, k) => { params[k] = v })
    u.search = ''
    finalUrl = u.toString()
  } catch { /* 保留原样 */ }

  const verb = method || (body !== null || Object.keys(form).length ? 'POST' : 'GET')
  const ctype = Object.entries(headers).find(([k]) => k.toLowerCase() === 'content-type')?.[1] || ''
  const isJson = /json/i.test(ctype)
  const isForm = /x-www-form-urlencoded/i.test(ctype) || Object.keys(form).length > 0

  const kw = []
  if (Object.keys(headers).length) kw.push('headers=headers')
  if (Object.keys(cookies).length) kw.push('cookies=cookies')
  if (Object.keys(params).length) kw.push('params=params')
  if (body !== null || Object.keys(form).length) {
    if (isJson) kw.push('json=payload')
    else kw.push('data=payload')
  }
  if (proxy) kw.push('proxies=proxies')
  if (insecure) kw.push('verify=False')

  const lines = ['import requests', '']
  const addDict = (name, obj) => {
    if (!obj || !Object.keys(obj).length) return
    lines.push(`${name} = {`, dictLines(obj), '}', '')
  }
  addDict('headers', headers)
  addDict('cookies', cookies)
  addDict('params', params)

  let payloadExpr = null
  if (body !== null) {
    if (isJson) payloadExpr = body
    else if (isForm) {
      const data = {}
      String(body).split('&').forEach((pair) => {
        const eq = pair.indexOf('=')
        if (eq > 0) data[decodeURIComponent(pair.slice(0, eq))] = decodeURIComponent(pair.slice(eq + 1).replace(/\+/g, ' '))
      })
      addDict('payload', data)
    } else {
      lines.push(`payload = ${pyStr(body)}`, '')
      payloadExpr = body
    }
  } else if (Object.keys(form).length) addDict('payload', form)
  if (proxy) { lines.push(`proxies = {`, `    "http": ${pyStr(proxy)},`, `    "https": ${pyStr(proxy)},`, '}', '') }

  lines.push(`response = requests.${verb.toLowerCase()}(${pyStr(finalUrl)}${kw.length ? ', ' + kw.join(', ') : ''})`, '', 'print(response.text)')

  const code = warnings.length
    ? warnings.map((w) => `# 未识别: ${w}`).join('\n') + '\n\n' + lines.join('\n')
    : lines.join('\n')
  return { code, warnings }
}

/* ============ 加解密（FR-04 / FR-04B） ============ */

const hashers = {
  MD5: CryptoJS.algo.MD5, SHA1: CryptoJS.algo.SHA1, SHA224: CryptoJS.algo.SHA224,
  SHA256: CryptoJS.algo.SHA256, SHA384: CryptoJS.algo.SHA384, SHA512: CryptoJS.algo.SHA512,
  RIPEMD160: CryptoJS.algo.RIPEMD160
}
const hashFns = {
  MD5: CryptoJS.MD5, SHA1: CryptoJS.SHA1, SHA224: CryptoJS.SHA224,
  SHA256: CryptoJS.SHA256, SHA384: CryptoJS.SHA384, SHA512: CryptoJS.SHA512,
  RIPEMD160: CryptoJS.RIPEMD160
}
const hmacFns = {
  HmacMD5: CryptoJS.HmacMD5, HmacSHA1: CryptoJS.HmacSHA1, HmacSHA224: CryptoJS.HmacSHA224,
  HmacSHA256: CryptoJS.HmacSHA256, HmacSHA384: CryptoJS.HmacSHA384, HmacSHA512: CryptoJS.HmacSHA512
}
const ciphers = {
  AES: CryptoJS.AES, DES: CryptoJS.DES, TripleDES: CryptoJS.TripleDES,
  Blowfish: CryptoJS.Blowfish, Rabbit: CryptoJS.Rabbit, RC4: CryptoJS.RC4
}
const modes = {
  CBC: CryptoJS.mode.CBC, ECB: CryptoJS.mode.ECB, CFB: CryptoJS.mode.CFB,
  OFB: CryptoJS.mode.OFB, CTR: CryptoJS.mode.CTR
}
const paddings = {
  Pkcs7: CryptoJS.pad.Pkcs7, Iso97971: CryptoJS.pad.Iso97971,
  AnsiX923: CryptoJS.pad.AnsiX923, Iso10126: CryptoJS.pad.Iso10126,
  ZeroPadding: CryptoJS.pad.ZeroPadding, NoPadding: CryptoJS.pad.NoPadding
}
const encMap = {
  Utf8: CryptoJS.enc.Utf8, Hex: CryptoJS.enc.Hex,
  Base64: CryptoJS.enc.Base64, Latin1: CryptoJS.enc.Latin1
}

function parseFmt(str, fmt) {
  const s = String(str ?? '')
  if (fmt === 'Hex') {
    const clean = s.replace(/[\s:,-]/g, '')
    if (clean.length % 2) throw new Error('Hex 长度必须为偶数')
    if (!/^[0-9a-f]*$/i.test(clean)) throw new Error('Hex 只能包含 0-9 和 a-f')
    return CryptoJS.enc.Hex.parse(clean)
  }
  if (fmt === 'Base64' || fmt === 'Base64 URL Safe') {
    const b64 = fmt === 'Base64' ? s : s.replace(/-/g, '+').replace(/_/g, '/')
    return CryptoJS.enc.Base64.parse(b64)
  }
  if (fmt === 'Latin1') return CryptoJS.enc.Latin1.parse(s)
  return CryptoJS.enc.Utf8.parse(s)
}

function outFmt(word, fmt) {
  if (fmt === 'Hex') return word.toString(CryptoJS.enc.Hex)
  if (fmt === 'Base64') return word.toString(CryptoJS.enc.Base64)
  if (fmt === 'Base64 URL Safe') return word.toString(CryptoJS.enc.Base64).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  if (fmt === 'Latin1') return word.toString(CryptoJS.enc.Latin1)
  return word.toString(CryptoJS.enc.Utf8)
}

function toBytes(str, fmt) {
  if (fmt === 'Hex') {
    const clean = String(str).replace(/[\s:,-]/g, '')
    if (clean.length % 2) throw new Error('Hex 长度必须为偶数')
    if (!/^[0-9a-f]*$/i.test(clean)) throw new Error('Hex 只能包含 0-9 和 a-f')
    return Uint8Array.from(clean.match(/../g) || [], (h) => parseInt(h, 16))
  }
  if (fmt === 'Base64' || fmt === 'Base64 URL Safe') {
    const b64 = fmt === 'Base64' ? String(str) : String(str).replace(/-/g, '+').replace(/_/g, '/')
    const bin = atob(b64)
    return Uint8Array.from(bin, (c) => c.charCodeAt(0))
  }
  if (fmt === 'Latin1') return Uint8Array.from(String(str), (c) => c.charCodeAt(0) & 0xff)
  return encoder.encode(String(str))
}

function hex(bytes) { return Array.from(bytes).map((b) => b.toString(16).padStart(2, '0')).join('') }

export const ALGORITHMS = [
  // 常用编码
  { name: 'Base64', group: '常用', category: 'encoding', needsKey: false, reversible: false },
  { name: 'Base64 URL Safe', group: '常用', category: 'encoding', needsKey: false, reversible: false },
  { name: 'Hex', group: '常用', category: 'encoding', needsKey: false, reversible: false },
  { name: 'URL Encode', group: '常用', category: 'encoding', needsKey: false, reversible: false },
  { name: 'URL Decode', group: '常用', category: 'encoding', needsKey: false, reversible: false },
  // 摘要
  ...Object.keys(hashers).map((name) => ({ name, group: '摘要', category: 'digest', needsKey: false, reversible: false })),
  { name: 'SHA3-224', group: '摘要', category: 'digest', needsKey: false, reversible: false, sha3: 224 },
  { name: 'SHA3-256', group: '摘要', category: 'digest', needsKey: false, reversible: false, sha3: 256 },
  { name: 'SHA3-384', group: '摘要', category: 'digest', needsKey: false, reversible: false, sha3: 384 },
  { name: 'SHA3-512', group: '摘要', category: 'digest', needsKey: false, reversible: false, sha3: 512 },
  { name: 'SM3', group: '摘要', category: 'digest', needsKey: false, reversible: false },
  ...Object.keys(hmacFns).map((name) => ({ name, group: 'HMAC', category: 'hmac', needsKey: true, reversible: false })),
  // 对称
  ...Object.keys(ciphers).map((name) => ({
    name, group: '对称加密', category: 'symmetric', needsKey: true, reversible: true,
    modes: name === 'Rabbit' || name === 'RC4' ? null : ['CBC', 'ECB', 'CFB', 'OFB', 'CTR']
  })),
  { name: 'SM4', group: '对称加密', category: 'symmetric', needsKey: true, reversible: true, modes: ['CBC', 'ECB'] },
  // 非对称
  { name: 'SM2', group: '非对称', category: 'asymmetric', needsKey: true, reversible: true },
  // KDF
  { name: 'PBKDF2', group: '密钥派生', category: 'kdf', needsKey: false, reversible: false },
  { name: 'EvpKDF', group: '密钥派生', category: 'kdf', needsKey: false, reversible: false }
]

export function runAlgorithm(item, ctx) {
  const { text, inputFormat, outputFormat, password, keyFormat, mode, padding, decrypt, iv } = ctx
  const keyWord = password ? parseFmt(password, keyFormat || 'Utf8') : null

  if (item.category === 'encoding') {
    const bytes = toBytes(text, inputFormat)
    if (item.name === 'Base64' || item.name === 'Base64 URL Safe') {
      if (decrypt) {
        const b64 = item.name === 'Base64' ? text : String(text).replace(/-/g, '+').replace(/_/g, '/')
        const bin = atob(b64)
        return decoder.decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
      }
      let out = b64Encode(decoder.decode(bytes)).text
      return item.name === 'Base64 URL Safe' ? out.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '') : out
    }
    if (item.name === 'Hex') return decrypt ? decoder.decode(bytes) : hex(bytes)
    if (item.name === 'URL Encode') return decrypt ? decodeURIComponent(text) : encodeURIComponent(text)
    if (item.name === 'URL Decode') return decrypt ? encodeURIComponent(text) : decodeURIComponent(text)
  }

  if (item.category === 'digest') {
    if (decrypt) throw new Error('摘要算法为单向哈希，不可解密')
    if (item.name === 'SM3') return sm3(text)
    if (item.sha3) return CryptoJS.SHA3(text, { outputLength: item.sha3 }).toString()
    return hashFns[item.name](parseFmt(text, inputFormat)).toString(CryptoJS.enc.Hex)
  }

  if (item.category === 'hmac') {
    if (decrypt) throw new Error('HMAC 为单向校验值，不可解密')
    return hmacFns[item.name](parseFmt(text, inputFormat), keyWord).toString(CryptoJS.enc.Hex)
  }

  if (item.category === 'symmetric') {
    if (!password) throw new Error('需提供密钥')
    const decryptFmt = inputFormat === 'Utf8' ? 'Base64' : inputFormat
    const word = parseFmt(text, decrypt ? decryptFmt : inputFormat)
    // CryptoJS 的 decrypt 只接受 Base64 字符串或 CipherParams，直接传 WordArray 会静默得到空结果
    const cipherInput = decrypt
      ? (decryptFmt === 'Base64' ? String(text) : CryptoJS.enc.Base64.stringify(parseFmt(text, decryptFmt)))
      : null
    if (item.name === 'SM4') {
      if (decrypt) return sm4.decrypt(String(text), password, { mode: mode === 'ECB' ? 'ecb' : 'cbc', iv: iv || undefined, output: 'hex' })
      return sm4.encrypt(text, password, { mode: mode === 'ECB' ? 'ecb' : 'cbc', iv: iv || undefined, output: 'hex' })
    }
    const opts = { mode: modes[mode || 'CBC'], padding: paddings[padding || 'Pkcs7'] }
    if (opts.mode !== modes.ECB) opts.iv = parseFmt(iv || '', keyFormat || 'Utf8')
    if (item.name === 'RC4' || item.name === 'Rabbit') {
      return decrypt
        ? ciphers[item.name].decrypt(cipherInput, keyWord).toString(CryptoJS.enc.Utf8)
        : CryptoJS.enc.Base64.stringify(ciphers[item.name].encrypt(word, keyWord).ciphertext)
    }
    return decrypt
      ? ciphers[item.name].decrypt(cipherInput, keyWord, opts).toString(CryptoJS.enc.Utf8)
      : CryptoJS.enc.Base64.stringify(ciphers[item.name].encrypt(word, keyWord, opts).ciphertext)
  }

  if (item.category === 'asymmetric') {
    const uid = ctx.userId || '1234567812345678'
    const cm = ctx.cipherMode === 'C1C2C3' ? 0 : 1
    if (ctx.signMode) {
      return decrypt
        ? String(sm2.doVerifySignature(text, password, ctx.publicKey || '', { hash: true, userId: uid }))
        : sm2.doSignature(text, password, { hash: true, publicKey: ctx.publicKey || '', userId: uid })
    }
    const pub = normalizePub(ctx.publicKey || '')
    if (decrypt) return sm2.doDecrypt(String(text), password, cm, uid)
    return sm2.doEncrypt(text, pub, cm, uid)
  }

  if (item.category === 'kdf') {
    const bits = Number(ctx.keyLength || 32) * 8
    const salt = parseFmt(ctx.salt || '', ctx.saltFormat || 'Utf8')
    const opts = { keySize: bits / 32, iterations: Number(ctx.iterations || 10000), hasher: hashers[ctx.hash || 'SHA256'] }
    const word = item.name === 'PBKDF2' ? CryptoJS.PBKDF2(password || '', salt, opts) : CryptoJS.EvpKDF(password || '', salt, opts)
    return word.toString(CryptoJS.enc.Hex)
  }

  throw new Error(`${item.name} 暂不支持`)
}

function normalizePub(key) {
  const k = String(key).replace(/[\s:,-]/g, '')
  if (/^[0-9a-fA-F]{128}$/.test(k)) return '04' + k
  return k
}

export function runAll(ctx) {
  const out = {}
  for (const item of ALGORITHMS) {
    if (item.name === 'URL Decode') continue
    if (ctx.decrypt && !item.reversible) continue
    try { out[item.name] = runAlgorithm(item, ctx) }
    catch (e) { out[item.name] = e.message || '计算失败' }
  }
  return out
}

/* ---------------- JSON 工具 ---------------- */

// 解析 Python 字面量（单引号字符串、True/False/None、尾逗号、# 注释、元组），
// 用于 print(dict) / repr 出来的准 JSON 数据。返回 JS 值，再交给 JSON.stringify 输出。
function parsePythonLiteral(input) {
  const s = String(input)
  const n = s.length
  let i = 0

  function skipSpace() {
    while (i < n) {
      const c = s[i]
      if (/\s/.test(c)) { i++; continue }
      if (c === '#') { while (i < n && s[i] !== '\n') i++; continue }
      break
    }
  }

  function readString(delim) {
    i += delim.length
    let out = ''
    while (i < n) {
      if (s.startsWith(delim, i)) { i += delim.length; return out }
      const c = s[i]
      if (c === '\\') {
        i++
        if (i >= n) throw new Error('字符串转义未结束')
        const e = s[i++]
        if (e === 'n') out += '\n'
        else if (e === 't') out += '\t'
        else if (e === 'r') out += '\r'
        else if (e === 'b') out += '\b'
        else if (e === 'f') out += '\f'
        else if (e === '\\' || e === "'" || e === '"') out += e
        else if (e === 'u') {
          const hex = s.slice(i, i + 4)
          if (!/^[0-9a-fA-F]{4}$/.test(hex)) throw new Error('\\u 转义无效')
          out += String.fromCharCode(parseInt(hex, 16))
          i += 4
        } else if (e === 'x') {
          const hex = s.slice(i, i + 2)
          if (!/^[0-9a-fA-F]{2}$/.test(hex)) throw new Error('\\x 转义无效')
          out += String.fromCharCode(parseInt(hex, 16))
          i += 2
        } else out += e
      } else {
        out += c
        i++
      }
    }
    throw new Error('字符串未闭合')
  }

  function readValue() {
    skipSpace()
    if (i >= n) throw new Error('输入意外结束')
    const c = s[i]

    if (c === "'" || c === '"') {
      const triple = s.slice(i, i + 3) === c.repeat(3) ? c.repeat(3) : c
      return readString(triple)
    }
    if (c === '[' || c === '(') {
      const close = c === '[' ? ']' : ')'
      i++
      const arr = []
      skipSpace()
      while (i < n && s[i] !== close) {
        arr.push(readValue())
        skipSpace()
        if (s[i] === ',') { i++; skipSpace(); continue }
        break
      }
      if (s[i] !== close) throw new Error('括号未闭合')
      i++
      return arr
    }
    if (c === '{') {
      i++
      const obj = {}
      skipSpace()
      while (i < n && s[i] !== '}') {
        const key = readValue()
        skipSpace()
        if (s[i] !== ':') throw new Error('字典缺少 ":"')
        i++
        obj[typeof key === 'string' ? key : String(key)] = readValue()
        skipSpace()
        if (s[i] === ',') { i++; skipSpace(); continue }
        break
      }
      if (s[i] !== '}') throw new Error('大括号未闭合')
      i++
      return obj
    }

    const rest = s.slice(i)
    for (const [kw, val] of [['True', true], ['False', false], ['None', null]]) {
      if (rest.startsWith(kw) && !/[\w]/.test(rest[kw.length] || '')) {
        i += kw.length
        return val
      }
    }
    const num = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(rest)
    if (num && num[0] !== '-' && num[0] !== '+') {
      i += num[0].length
      return Number(num[0])
    }
    throw new Error(`无法识别的字面量：${rest.slice(0, 12)}`)
  }

  const value = readValue()
  skipSpace()
  if (i !== n) throw new Error('末尾有多余内容')
  return value
}

// 容错解析：JSONP 剥壳、从混杂文本提取 JSON、补缺失括号/引号/冒号/逗号、
// 删多余逗号与噪声字符、多段 JSON 合成数组。几乎只要还能看出结构就能转出来。
function parseLooseJson(input) {
  const s = String(input || '').replace(/^\uFEFF/, '')
  const n = s.length
  let i = 0
  const repairs = new Set()
  const note = (msg) => repairs.add(msg)

  function skipTrivia() {
    while (i < n) {
      const c = s[i]
      if (/\s/.test(c)) { i++; continue }
      if (c === '#' || (c === '/' && s[i + 1] === '/')) {
        while (i < n && s[i] !== '\n') i++
        note('移除注释')
        continue
      }
      if (c === '/' && s[i + 1] === '*') {
        i += 2
        while (i < n && !(s[i] === '*' && s[i + 1] === '/')) i++
        i = Math.min(n, i + 2)
        note('移除注释')
        continue
      }
      break
    }
  }

  function readString(delim) {
    i += delim.length
    let out = ''
    while (i < n) {
      if (s.startsWith(delim, i)) { i += delim.length; return out }
      const c = s[i]
      if (c === '\\') {
        i++
        if (i >= n) break
        const e = s[i++]
        if (e === 'n') out += '\n'
        else if (e === 't') out += '\t'
        else if (e === 'r') out += '\r'
        else if (e === 'b') out += '\b'
        else if (e === 'f') out += '\f'
        else if (e === '\\' || e === "'" || e === '"') out += e
        else if (e === 'u') {
          const hex = s.slice(i, i + 4)
          if (/^[0-9a-fA-F]{4}$/.test(hex)) { out += String.fromCharCode(parseInt(hex, 16)); i += 4 }
          else out += 'u' + e
        } else if (e === 'x') {
          const hex = s.slice(i, i + 2)
          if (/^[0-9a-fA-F]{2}$/.test(hex)) { out += String.fromCharCode(parseInt(hex, 16)); i += 2 }
          else out += 'x' + e
        } else out += e
      } else { out += c; i++ }
    }
    note('补全未闭合的引号')
    return out
  }

  function readBareWord() {
    const start = i
    while (i < n && !/[\s:,;}\]\)=]/.test(s[i])) i++
    return s.slice(start, i)
  }

  function readValue() {
    skipTrivia()
    if (i >= n) return undefined
    const c = s[i]
    if (c === '{' || c === '[') return readContainer(c)
    if (c === '"' || c === "'") {
      const delim = s.slice(i, i + 3) === c.repeat(3) ? c.repeat(3) : c
      return readString(delim)
    }
    const rest = s.slice(i)
    for (const [kw, val] of [
      ['true', true], ['True', true], ['false', false], ['False', false],
      ['null', null], ['None', null], ['undefined', null], ['NaN', null], ['Infinity', null],
    ]) {
      if (rest.startsWith(kw) && !/[\w]/.test(rest[kw.length] || '')) {
        i += kw.length
        if (kw !== 'true' && kw !== 'false' && kw !== 'null') note(`${kw} 转为 JSON 值`)
        return val
      }
    }
    const num = /^[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/.exec(rest)
    if (num && num[0] !== '-' && num[0] !== '+') {
      i += num[0].length
      return Number(num[0])
    }
    const word = readBareWord()
    if (word) { note('裸标识符按字符串处理'); return word }
    i++
    note('忽略多余字符')
    return undefined
  }

  function readContainer(open) {
    const close = open === '{' ? '}' : ']'
    const isObj = open === '{'
    const out = isObj ? {} : []
    i++
    skipTrivia()
    while (i < n) {
      skipTrivia()
      if (s[i] === close) { i++; return out }
      if (s[i] === ',') { i++; note('删除多余逗号'); continue }
      if (isObj) {
        let key
        if (s[i] === '"' || s[i] === "'") {
          const delim = s.slice(i, i + 3) === s[i].repeat(3) ? s[i].repeat(3) : s[i]
          key = readString(delim)
        } else {
          key = readBareWord()
          if (!key) { i++; note('忽略多余字符'); continue }
          note('裸键名补引号')
        }
        skipTrivia()
        if (s[i] === ':') i++
        else if (s[i] === '=') { i++; note('= 改为 :') }
        else note('补全缺失的冒号')
        out[key] = readValue()
      } else {
        const val = readValue()
        if (val !== undefined) out.push(val)
      }
      skipTrivia()
      if (s[i] === ',') {
        i++
        skipTrivia()
        if (s[i] === close) note('删除多余逗号')
        continue
      }
      if (s[i] === close) { i++; return out }
      if (i < n) note('补全缺失的逗号')
    }
    note(`补全缺失的 ${close}`)
    return out
  }

  const results = []
  while (i < n) {
    // 跳过 JSONP 回调名、HTML/日志前缀、噪声字符，定位下一个容器起点
    while (i < n && s[i] !== '{' && s[i] !== '[') i++
    if (i >= n) break
    if (i > 0) note('剥离外层包装并提取 JSON')
    results.push(readContainer(s[i]))
  }
  if (!results.length) throw new Error('未找到可解析的 JSON 结构')
  if (results.length > 1) note('多段 JSON 合并为数组')
  return { value: results.length === 1 ? results[0] : results, repairs: [...repairs] }
}

// 依次尝试：严格 JSON → Python 字典 → 容错修复；全失败才报标准 JSON 的行号列号
function jsonParseWithPosition(text, repair = true) {
  try {
    return { value: JSON.parse(text), mode: 'strict', repairs: [] }
  } catch (error) {
    if (repair) {
      try {
        return { value: parsePythonLiteral(text), mode: 'python', repairs: ['已兼容 Python 字典语法'] }
      } catch { /* 继续尝试容错修复 */ }
      try {
        const loose = parseLooseJson(text)
        return { value: loose.value, mode: 'repair', repairs: loose.repairs }
      } catch { /* 回落到标准 JSON 报错，便于定位真正的语法错漏 */ }
    }
    const match = /position (\d+)/.exec(error.message)
    if (!match) throw new Error('JSON 解析失败：' + error.message)
    const pos = Number(match[1])
    const before = String(text).slice(0, pos)
    const line = before.split('\n').length
    const col = pos - before.lastIndexOf('\n')
    throw new Error(`JSON 解析失败：第 ${line} 行第 ${col} 列附近有语法错误（字符位置 ${pos}）`)
  }
}

// 路径取值：支持 data.list[0].token、data['list'][0] 写法，$ 前缀可选
function jsonGetPath(root, path) {
  const raw = String(path || '').trim().replace(/^\$[.]?/, '')
  if (!raw) throw new Error('请输入取值路径，如 data.list[0].token')

  const normalized = raw
    .replace(/\[\s*'([^']*)'\s*\]/g, '.$1')
    .replace(/\[\s*"([^"]*)"\s*\]/g, '.$1')
    .replace(/\[\s*(\d+)\s*\]/g, '.$1')
  const parts = normalized.split('.').filter(Boolean)

  let cursor = root
  const walked = []
  for (const part of parts) {
    walked.push(part)
    if (cursor === null || typeof cursor !== 'object') {
      throw new Error(`取值失败：${walked.join('.')} 之前已不是对象或数组`)
    }
    if (Array.isArray(cursor) && !/^\d+$/.test(part)) {
      throw new Error(`取值失败：${walked.slice(0, -1).join('.')} 是数组，需用 [数字] 索引`)
    }
    if (!(part in cursor)) {
      throw new Error(`取值失败：路径 ${walked.join('.')} 不存在`)
    }
    cursor = cursor[part]
  }
  if (cursor === undefined) throw new Error('取值失败：路径指向 undefined')
  return cursor
}

function jsonDescribe(value) {
  if (value === null) return 'null'
  if (Array.isArray(value)) return `数组（${value.length} 个元素）`
  if (typeof value === 'object') return `对象（${Object.keys(value).length} 个键）`
  return typeof value === 'string' ? `字符串（${value.length} 字符）` : `${typeof value}：${value}`
}

// 统一入口：format / minify / escape / unescape / extract
export function jsonProcess(text, { action = 'format', indent = 2, path = '', repair = true } = {}) {
  if (action === 'escape') {
    return { text: JSON.stringify(text), meta: { message: '已转义为 JSON 字符串字面量' } }
  }

  if (action === 'unescape') {
    let value
    try { value = JSON.parse(text) }
    catch { throw new Error('不是合法的 JSON 字符串字面量，请确认输入是带引号的完整字符串') }
    if (typeof value !== 'string') throw new Error('解析结果不是文本，想格式化 JSON 请用「格式化」模式')
    return { text: value, meta: { message: '去转义完成' } }
  }

  // format / minify / extract 支持标准 JSON、Python 字典，以及容错修复
  const parsed = jsonParseWithPosition(text, repair)
  const value = parsed.value
  const compat = parsed.repairs.length
    ? ` · ${parsed.repairs.slice(0, 4).join('、')}${parsed.repairs.length > 4 ? ` 等 ${parsed.repairs.length} 处修复` : ''}`
    : ''

  if (action === 'minify') {
    const out = JSON.stringify(value)
    return { text: out, meta: { message: `压缩完成 · ${out.length} 字符${compat}` } }
  }

  if (action === 'extract') {
    const result = jsonGetPath(value, path)
    // 字符串直接裸输出（方便复制 token），其余按缩进格式化
    const display = typeof result === 'string' ? result : JSON.stringify(result, null, Number(indent) || 2)
    return { text: display, meta: { message: `已提取 ${path.trim()} · ${jsonDescribe(result)}${compat}` } }
  }

  const gap = indent === 'tab' ? '\t' : Number(indent) || 2
  const out = JSON.stringify(value, null, gap)
  return { text: out, meta: { message: `格式化完成 · ${out.split('\n').length} 行${compat}` } }
}

/* ---------------- JSON 树形视图 ---------------- */

function treeEscape(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function treeChildPath(parent, key, isArray) {
  if (isArray) return `${parent}[${key}]`
  return /^[A-Za-z_$][\w$]*$/.test(key) ? `${parent}.${key}` : `${parent}[${JSON.stringify(key)}]`
}

// 生成可折叠 JSON 树的 HTML。levelLimit: 'all' | 'none' | '2' | '3' | '5'
// nodeState: { [path]: 'open' | 'closed' }，用户手动点过的节点覆盖层级默认。
export function buildJsonTreeHtml(root, { levelLimit = '3', nodeState = {} } = {}) {
  const values = new Map()
  const lines = []

  function isCollapsed(path, depth) {
    if (nodeState[path] === 'closed') return true
    if (nodeState[path] === 'open') return false
    if (levelLimit === 'none') return true
    if (levelLimit === 'all') return false
    return depth >= Number(levelLimit || 3)
  }

  function renderNode(value, path, depth, key, isArray) {
    values.set(path, value)
    const container = value !== null && typeof value === 'object'
    const indent = `style="--d:${depth}"`
    const attr = `data-path="${treeEscape(path)}"`
    const keyHtml = key === undefined
      ? ''
      : isArray
        ? ''
        : `<span class="jt-key">"${treeEscape(key)}"</span><span class="jt-colon">:</span>`

    if (!container) {
      let cls = 'jt-null'
      let text = 'null'
      if (typeof value === 'string') { cls = 'jt-str'; text = `"${value}"` }
      else if (typeof value === 'number') { cls = 'jt-num'; text = String(value) }
      else if (typeof value === 'boolean') { cls = 'jt-bool'; text = String(value) }
      lines.push(`<div class="jt-row jt-leaf" ${attr} ${indent}><span class="jt-spacer"></span>${keyHtml}<span class="jt-val ${cls}">${treeEscape(text)}</span></div>`)
      return
    }

    const isObj = !Array.isArray(value)
    const open = isObj ? '{' : '['
    const close = isObj ? '}' : ']'
    const entries = isObj ? Object.entries(value) : value.map((item, idx) => [idx, item])
    const count = entries.length
    const collapsed = isCollapsed(path, depth)
    const btn = `<button class="jt-btn" type="button" tabindex="-1" aria-label="展开或收起">${collapsed ? '+' : '−'}</button>`
    const badge = `<span class="jt-count">${count} items</span>`
    lines.push(`<div class="jt-row jt-container${collapsed ? ' is-collapsed' : ''}" ${attr} data-container="1" ${indent}>${btn}${keyHtml}<span class="jt-brace">${open}</span>${badge}${collapsed ? `<span class="jt-tail">… ${close}</span>` : ''}</div>`)
    if (collapsed) return

    for (const [childKey, childValue] of entries) {
      renderNode(childValue, treeChildPath(path, childKey, !isObj), depth + 1, childKey, !isObj)
    }
    lines.push(`<div class="jt-row jt-close" ${indent}><span class="jt-spacer"></span><span class="jt-brace">${close}</span></div>`)
  }

  renderNode(root, '$', 0, undefined, false)
  return { html: lines.join(''), values }
}
