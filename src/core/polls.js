/* 轮询注册表：同一 key 唯一实例，离页统一回收 */

const polls = new Map();

export function startPoll(key, fn, ms) {
  stopPoll(key);
  const token = Symbol(key);
  let running = false;

  const id = setInterval(async () => {
    const cur = polls.get(key);
    if (!cur || cur.token !== token) return;   // 已被替换或回收，自杀
    if (document.hidden) return;                // 后台标签页不请求
    if (running) return;                        // 上一次未结束则跳过
    running = true;
    try { await fn(); } catch (e) { /* 单次失败不打断轮询 */ } finally { running = false; }
  }, ms);

  polls.set(key, { id, token });

  // 回到前台立即补一次
  const onVisible = () => {
    if (!document.hidden && polls.get(key)?.token === token) { Promise.resolve(fn()).catch(() => {}); }
  };
  document.addEventListener('visibilitychange', onVisible);

  const rec = polls.get(key);
  rec.off = onVisible;
  return token;
}

export function stopPoll(key) {
  const p = polls.get(key);
  if (!p) return;
  clearInterval(p.id);
  if (p.off) document.removeEventListener('visibilitychange', p.off);
  polls.delete(key);
}

export function stopAllPolls() {
  for (const key of [...polls.keys()]) stopPoll(key);
}

export function hasPoll(key) {
  return polls.has(key);
}
