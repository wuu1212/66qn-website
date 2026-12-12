/*!
 * 66qn 统一缓存层 —— 阶段 2 / 批 2A（影子迁移）
 * ---------------------------------------------------------------
 * 用途：收拢 app.js 里分散的三类缓存
 *   - ImgCache（图片 URL 解析结果）
 *   - ListCache（列表请求 promise 复用，防并发重复请求）
 *   - Settings（server_settings 配置缓存）
 *
 * 设计约束：
 *   1. 只新增能力，不替换 app.js 现有缓存实现，可并行共存；
 *   2. 支持 TTL、前缀批量失效、in-flight 去重（并发同 key 只发一次请求）；
 *   3. 所有对外方法不抛异常，失败返回 fallback。
 *
 * 加载位置：config.js 之后、app.js 之前（普通 script，非 module）。
 */
(function (global) {
    'use strict';

    var VERSION = '20261212a';
    var _store = Object.create(null);      // key -> { v, exp, at }
    var _inflight = Object.create(null);   // key -> Promise
    var _stats = { hit: 0, miss: 0, set: 0, del: 0, dedupe: 0, error: 0 };

    function now() { return Date.now(); }

    function alive(entry) {
        if (!entry) return false;
        if (entry.exp && entry.exp <= now()) return false;
        return true;
    }

    /* ---------------- 基础 KV ---------------- */

    function set(key, value, ttlMs) {
        try {
            _store[key] = {
                v: value,
                exp: ttlMs && ttlMs > 0 ? now() + ttlMs : 0,
                at: now()
            };
            _stats.set++;
        } catch (e) { _stats.error++; }
        return value;
    }

    function get(key, fallback) {
        var entry = _store[key];
        if (!entry) { _stats.miss++; return fallback; }
        if (!alive(entry)) { delete _store[key]; _stats.miss++; return fallback; }
        _stats.hit++;
        return entry.v;
    }

    function has(key) {
        return alive(_store[key]);
    }

    function del(key) {
        if (key in _store) { delete _store[key]; _stats.del++; return true; }
        return false;
    }

    function clear() {
        var n = Object.keys(_store).length;
        _store = Object.create(null);
        _inflight = Object.create(null);
        _stats.del += n;
        return n;
    }

    // 前缀失效，例如 invalidate('list:members')
    function invalidate(prefix) {
        var n = 0;
        Object.keys(_store).forEach(function (k) {
            if (!prefix || k.indexOf(prefix) === 0) { delete _store[k]; n++; }
        });
        Object.keys(_inflight).forEach(function (k) {
            if (!prefix || k.indexOf(prefix) === 0) { delete _inflight[k]; }
        });
        _stats.del += n;
        return n;
    }

    function keys() {
        return Object.keys(_store).filter(function (k) { return alive(_store[k]); });
    }

    function size() {
        return keys().length;
    }

    /* ---------------- 异步装载（含 in-flight 去重） ---------------- */

    /**
     * 同步取值优先，未命中则执行 producer 并写入缓存。
     * 同一 key 并发调用只触发一次 producer（等价原 ListCache 的 promise 复用）。
     */
    function load(key, ttlMs, producer) {
        if (has(key)) return Promise.resolve(get(key));
        if (_inflight[key]) { _stats.dedupe++; return _inflight[key]; }
        var p = Promise.resolve()
            .then(function () { return producer ? producer() : null; })
            .then(function (value) {
                set(key, value, ttlMs);
                delete _inflight[key];
                return value;
            }, function (err) {
                _stats.error++;
                delete _inflight[key];
                return undefined;
            });
        _inflight[key] = p;
        return p;
    }

    /**
     * 强制刷新：忽略既有缓存重新装载。
     */
    function reload(key, ttlMs, producer) {
        del(key);
        delete _inflight[key];
        return load(key, ttlMs, producer);
    }

    /* ---------------- 图片 URL 缓存（等价原 ImgCache） ---------------- */

    var IMG_TTL = 30 * 60 * 1000;   // 30 分钟

    function setImg(url, resolved) {
        return set('img:' + url, resolved, IMG_TTL);
    }

    function getImg(url, fallback) {
        return get('img:' + url, fallback);
    }

    function loadImg(url, producer) {
        return load('img:' + url, IMG_TTL, producer);
    }

    /* ---------------- 列表请求缓存（等价原 ListCache） ---------------- */

    var LIST_TTL = 30 * 1000;       // 30 秒，列表类数据默认短缓存

    function loadList(namespace, ttlMs, producer) {
        return load('list:' + namespace, ttlMs || LIST_TTL, producer);
    }

    function invalidateList(namespace) {
        return invalidate('list:' + (namespace || ''));
    }

    /* ---------------- 配置缓存（等价原 Settings） ---------------- */

    var CONFIG_TTL = 5 * 60 * 1000; // 5 分钟

    function loadConfig(key, producer) {
        return load('cfg:' + key, CONFIG_TTL, producer);
    }

    function invalidateConfig(key) {
        return invalidate('cfg:' + (key || ''));
    }

    /* ---------------- 统计与自检 ---------------- */

    function stats() {
        return {
            hit: _stats.hit, miss: _stats.miss, set: _stats.set,
            del: _stats.del, dedupe: _stats.dedupe, error: _stats.error,
            size: size(), inflight: Object.keys(_inflight).length
        };
    }

    function resetStats() {
        _stats = { hit: 0, miss: 0, set: 0, del: 0, dedupe: 0, error: 0 };
    }

    global.QN_CACHE = {
        version: VERSION,
        set: set, get: get, has: has, del: del, clear: clear,
        invalidate: invalidate, keys: keys, size: size,
        load: load, reload: reload,
        setImg: setImg, getImg: getImg, loadImg: loadImg,
        loadList: loadList, invalidateList: invalidateList,
        loadConfig: loadConfig, invalidateConfig: invalidateConfig,
        stats: stats, resetStats: resetStats
    };
})(typeof window !== 'undefined' ? window : this);
