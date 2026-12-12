/*!
 * 66qn 数据层统一入口 —— 阶段 2 / 批 2A（影子迁移）
 * ---------------------------------------------------------------
 * 设计约束：
 *   1. 只新增能力，不改变 app.js 既有 sb.from / sb.rpc 直连调用的行为；
 *   2. 客户端优先复用 app.js 已创建的实例，避免出现双 auth 会话；
 *   3. 所有方法保持 supabase-js 的 { data, error } 返回结构，便于后续逐页替换；
 *   4. 配置缺失时返回安全的空链，调用方 await 不会抛异常，页面降级而非白屏。
 *
 * 加载位置：config.js 之后、app.js 之前（普通 script，非 module）。
 */
(function (global) {
    'use strict';

    var CFG = global.APP_CONFIG || {};
    var REST_URL = String(CFG.SUPABASE_URL || '').replace(/\/+$/, '');
    var ANON_KEY = CFG.SUPABASE_ANON_KEY || '';

    var VERSION = '20261212a';
    var _client = null;
    var _stats = { table: 0, rpc: 0, rest: 0, error: 0 };

    /* ---------------- 基础设施 ---------------- */

    function isConfigured() {
        return !!(REST_URL && ANON_KEY && String(ANON_KEY).indexOf('粘贴') === -1);
    }

    function resolveClient() {
        // 优先复用 app.js 顶层实例（同为普通 script，处于同一全局词法作用域）。
        // 注意：app.js 未执行时 sb 处于 TDZ，typeof 也会抛错，故必须包 try。
        try {
            if (typeof sb !== 'undefined' && sb) {
                _client = sb;
                return _client;
            }
        } catch (e) { /* app.js 尚未初始化，走自建分支 */ }

        if (_client) return _client;
        if (!isConfigured()) throw new Error('[QN_API] Supabase 配置缺失（APP_CONFIG 不完整）');
        if (!global.supabase || typeof global.supabase.createClient !== 'function') {
            throw new Error('[QN_API] supabase-js SDK 未加载');
        }
        _client = global.supabase.createClient(REST_URL, ANON_KEY);
        return _client;
    }

    // 配置或 SDK 不可用时，返回安全的空链：任意链式调用都不报错，await 得 { data: null, error }
    function emptyChain(error) {
        var chain = {};
        var METHODS = [
            'select', 'insert', 'update', 'upsert', 'delete', 'eq', 'neq', 'gt', 'gte',
            'lt', 'lte', 'like', 'ilike', 'is', 'in', 'not', 'or', 'filter', 'match',
            'contains', 'containedBy', 'overlaps', 'textSearch', 'order', 'limit',
            'range', 'single', 'maybeSingle', 'abortSignal', 'returns', 'count'
        ];
        METHODS.forEach(function (m) {
            chain[m] = function () { return chain; };
        });
        chain.then = function (onFulfilled) {
            return Promise.resolve({ data: null, error: error, count: null }).then(onFulfilled);
        };
        chain.catch = function (onRejected) {
            return Promise.resolve({ data: null, error: error, count: null }).catch(onRejected);
        };
        return chain;
    }

    function unwrap(promise) {
        return Promise.resolve(promise).then(function (res) {
            if (res && res.error) _stats.error++;
            return res;
        }, function (err) {
            _stats.error++;
            return { data: null, error: err || new Error('[QN_API] 未知错误'), count: null };
        });
    }

    /* ---------------- 对外主 API ---------------- */

    // 等价 sb.from(name)，返回原生 PostgrestFilterBuilder，调用签名 100% 兼容
    function table(name) {
        _stats.table++;
        try {
            return resolveClient().from(name);
        } catch (e) {
            _stats.error++;
            return emptyChain(e);
        }
    }

    // 等价 sb.rpc(fn, args)，返回 Promise<{ data, error }>
    function rpc(fnName, args) {
        _stats.rpc++;
        try {
            return unwrap(resolveClient().rpc(fnName, args || {}));
        } catch (e) {
            _stats.error++;
            return Promise.resolve({ data: null, error: e, count: null });
        }
    }

    // 等价原 app.js 内 4 处裸 fetch 直连 {SUPABASE_URL}/rest/v1/...（如 open_api RPC）
    function rest(path, init) {
        _stats.rest++;
        var opts = init || {};
        var headers = {
            'apikey': ANON_KEY,
            'Authorization': 'Bearer ' + ANON_KEY,
            'Content-Type': 'application/json'
        };
        if (opts.headers) {
            Object.keys(opts.headers).forEach(function (k) { headers[k] = opts.headers[k]; });
        }
        var url = REST_URL + '/rest/v1/' + String(path == null ? '' : path).replace(/^\/+/, '');
        var finalOpts = {};
        Object.keys(opts).forEach(function (k) { finalOpts[k] = opts[k]; });
        finalOpts.headers = headers;
        return fetch(url, finalOpts);
    }

    function auth() {
        return resolveClient().auth;
    }

    function stats() {
        return { table: _stats.table, rpc: _stats.rpc, rest: _stats.rest, error: _stats.error };
    }

    function resetStats() {
        _stats.table = 0; _stats.rpc = 0; _stats.rest = 0; _stats.error = 0;
    }

    // 自检：控制台执行 QN_API.health() 可确认数据层是否就绪
    function health() {
        var h = {
            version: VERSION,
            configured: isConfigured(),
            sdkLoaded: !!(global.supabase && typeof global.supabase.createClient === 'function'),
            clientReady: false,
            sharedWithApp: false,
            stats: stats()
        };
        try {
            h.clientReady = !!resolveClient();
        } catch (e) {
            h.error = String((e && e.message) || e);
        }
        try {
            h.sharedWithApp = (typeof sb !== 'undefined' && !!sb && _client === sb);
        } catch (e) { /* TDZ，忽略 */ }
        return h;
    }

    // ---------- 只读查询（阶段 2B：统一数据入口，供 QN_CACHE.loadList 装载） ----------
    // 统一返回 Promise<数据数组>：成功给数组，失败抛错——由 QN_CACHE 捕获后不写缓存，下次访问自动重试。
    function pickRows(res) {
        if (!res) return [];
        if (res.error) throw res.error;
        if (res.data == null) return [];
        return Array.isArray(res.data) ? res.data : res.data;
    }

    // 首页玩法特色：仅取后台启用项，按 sort_order 升序，最多 limit 条
    function readFeatures(limit) {
        return unwrap(
            table('game_features')
                .select('*')
                .eq('enabled', true)
                .order('sort_order', { ascending: true })
                .limit(limit || 12)
        ).then(pickRows);
    }

    // 成员列表：来源为所有已注册用户，排除封禁账号
    function readMembers() {
        return unwrap(
            table('profiles')
                .select('id,username,game_id,avatar_url,role,bio,status,created_at')
                .neq('status', 'banned')
                .order('created_at', { ascending: true })
        ).then(pickRows);
    }

    // 公告列表：仅已发布，置顶优先，最多 limit 条，附带作者信息
    function readPublishedPosts(limit) {
        return unwrap(
            table('posts')
                .select('*, author:profiles!posts_user_id_fkey(username, avatar_url)')
                .eq('status', 'published')
                .order('is_pinned', { ascending: false })
                .order('created_at', { ascending: false })
                .limit(limit || 100)
        ).then(pickRows);
    }


    /* ---------------- 只读查询 · 阶段 2B-1（列表类 / 配置类 / 后台只读）---------------- */

    function readEnabledCommands() {
        return table('server_commands').select('*').eq('enabled', true)
            .order('created_at', { ascending: false }).then(pickRows);
    }

    function readEnabledEvents() {
        return table('events').select('*').eq('enabled', true)
            .order('created_at', { ascending: false }).then(pickRows);
    }

    function readApprovedRecords() {
        return table('game_records').select('*').eq('status', 'approved')
            .order('created_at', { ascending: false }).then(pickRows);
    }

    function readEnabledLaunchers() {
        return table('launchers').select('*').eq('enabled', true)
            .order('sort_order', { ascending: true })
            .order('created_at', { ascending: false }).then(pickRows);
    }

    function readEnabledMods() {
        return table('mods').select('*').eq('enabled', true)
            .order('sort_order', { ascending: true })
            .order('created_at', { ascending: false }).then(pickRows);
    }

    function readAllProfiles() {
        return table('profiles').select('*')
            .order('created_at', { ascending: false }).then(pickRows);
    }

    function readAllComments(limit) {
        return table('comments')
            .select('*, author:profiles!comments_user_id_fkey(username), post:posts(title)')
            .order('created_at', { ascending: false }).limit(limit || 200).then(pickRows);
    }

    function readAllReports(limit) {
        return table('reports')
            .select('*, reporter:profiles!reports_reporter_id_fkey(username)')
            .order('created_at', { ascending: false }).limit(limit || 200).then(pickRows);
    }

    /* 站点配置：单行 setting，未配置时返回 {}（不返回数组） */
    function readSiteSettings() {
        return table('server_settings').select('value').eq('key', 'site').limit(1).then(function (res) {
            if (res && res.error) throw res.error;
            var rows = (res && Array.isArray(res.data)) ? res.data : [];
            var row = rows[0];
            return (row && row.value) || {};
        });
    }

    function readAllEvents() {
        return table('events').select('*, signups:event_signups(count)')
            .order('created_at', { ascending: false }).then(pickRows);
    }

    function readApplications(limit) {
        return table('account_applications').select('*')
            .order('created_at', { ascending: false }).limit(limit || 300).then(pickRows);
    }

    function readAllMods() {
        return table('mods').select('*')
            .order('sort_order', { ascending: true })
            .order('created_at', { ascending: false }).then(pickRows);
    }

    function readAllLaunchers() {
        return table('launchers').select('*')
            .order('sort_order', { ascending: true })
            .order('created_at', { ascending: false }).then(pickRows);
    }

    function readAllRecords(limit) {
        return table('game_records').select('*, user:profiles!game_records_user_id_fkey(username)')
            .order('created_at', { ascending: false }).limit(limit || 200).then(pickRows);
    }

    global.QN_API = {
        version: VERSION,
        isConfigured: isConfigured,
        client: resolveClient,
        table: table,
        from: table,
        rpc: rpc,
        rest: rest,
        auth: auth,
        stats: stats,
        resetStats: resetStats,
        health: health,
        // 只读查询命名空间（阶段 2B：app.js 通过 QN_API.read.xxx 调用）
        read: {
            features: readFeatures,
            members: readMembers,
            publishedPosts: readPublishedPosts,
            enabledCommands: readEnabledCommands,
            enabledEvents: readEnabledEvents,
            approvedRecords: readApprovedRecords,
            enabledLaunchers: readEnabledLaunchers,
            enabledMods: readEnabledMods,
            allProfiles: readAllProfiles,
            allComments: readAllComments,
            allReports: readAllReports,
            siteSettings: readSiteSettings,
            allEvents: readAllEvents,
            applications: readApplications,
            allMods: readAllMods,
            allLaunchers: readAllLaunchers,
            allRecords: readAllRecords
        },
        listFeatures: readFeatures,
        listMembers: readMembers,
        listPublishedPosts: readPublishedPosts,
        listEnabledCommands: readEnabledCommands,
        listEnabledEvents: readEnabledEvents,
        listApprovedRecords: readApprovedRecords,
        listEnabledLaunchers: readEnabledLaunchers,
        listEnabledMods: readEnabledMods,
        listAllProfiles: readAllProfiles,
        listAllComments: readAllComments,
        listAllReports: readAllReports,
        getSiteSettings: readSiteSettings,
        listAllEvents: readAllEvents,
        listApplications: readApplications,
        listAllMods: readAllMods,
        listAllLaunchers: readAllLaunchers,
        listAllRecords: readAllRecords,
    };
})(typeof window !== 'undefined' ? window : this);
