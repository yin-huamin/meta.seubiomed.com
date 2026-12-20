#!/usr/bin/env python3
"""存量论文类型重分类：旧类型 → v2 六类（LLM 批量）。

用法：
    python metaweb.py reclassify                 # 重分所有尚未在新体系下的论文
    python metaweb.py reclassify --limit 20      # 先试 20 篇
    python metaweb.py reclassify --dry-run       # 只看待处理数量
    python metaweb.py reclassify --force         # 全部重分（忽略缓存）

结果写入：
    data/type_reclass_state.json    uid -> 新类型（断点续跑缓存）
    data/daily/*.json               更新 article_type，旧值存 article_type_v1
    web/data.json                   同步更新
"""

import argparse
import json
import logging
import os
import sys
import time
import urllib.request
from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime
from pathlib import Path
from threading import Lock

BASE_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(BASE_DIR / "scripts"))

import common
from paper_types import ALL_TYPES, BATCH_CLASSIFY_SYSTEM_PROMPT, normalize_type

common.load_env()

WEB_DATA = BASE_DIR / "web" / "data.json"
DAILY_DIR = BASE_DIR / "data" / "daily"
STATE_FILE = BASE_DIR / "data" / "type_reclass_state.json"

LLM_API_URL = os.environ.get("LLM_API_URL", "")
LLM_API_KEY = os.environ.get("LLM_API_KEY", "")
LLM_MODEL = os.environ.get("TYPE_LLM_MODEL") or os.environ.get("LLM_MODEL", "")
LLM_TIMEOUT = int(os.environ.get("LLM_TIMEOUT", "120"))
LLM_MAX_TOKENS = int(os.environ.get("LLM_MAX_TOKENS", "4096"))
ABSTRACT_CHARS = int(os.environ.get("TYPE_ABSTRACT_CHARS", "900"))

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)
log = logging.getLogger(__name__)


def _read_json(path: Path, default=None):
    if not path.exists():
        return default
    with open(path, encoding="utf-8") as fh:
        return json.load(fh)


def _write_json(path: Path, data):
    tmp = path.with_suffix(path.suffix + ".tmp")
    with open(tmp, "w", encoding="utf-8") as fh:
        json.dump(data, fh, ensure_ascii=False, indent=2)
    tmp.replace(path)


def load_daily():
    daily = {}
    for f in sorted(DAILY_DIR.glob("*.json")):
        daily[f] = _read_json(f, []) or []
    return daily


def build_index(web_records, daily):
    """给每一条记录确定规范 uid，并收集标题、摘要、旧类型。"""
    canonical = {}   # 任意别名键 -> 规范 uid
    info = {}        # 规范 uid -> {"title", "abstract", "old_type"}

    def register(rec, prefer_abstract=False):
        uid = common.record_uid(rec)
        if not uid:
            return None
        target = next((canonical[k] for k in common.alias_keys(rec) if k in canonical), uid)
        for k in common.alias_keys(rec) | {uid}:
            canonical.setdefault(k, target)
        item = info.setdefault(target, {"title": "", "abstract": "", "old_type": ""})
        if not item["title"]:
            item["title"] = rec.get("title") or ""
        if not item["old_type"]:
            item["old_type"] = rec.get("article_type") or ""
        abstract = (rec.get("abstract") or "").strip()
        if abstract and (prefer_abstract or not item["abstract"]):
            item["abstract"] = abstract
        return target

    for rec in web_records:
        register(rec)
    for recs in daily.values():
        for rec in recs:
            register(rec, prefer_abstract=True)
    return canonical, info


def resolve_uid(rec, canonical):
    keys = list(common.alias_keys(rec)) + [common.record_uid(rec)]
    for k in keys:
        if k and k in canonical:
            return canonical[k]
    return common.record_uid(rec)


def call_batch(batch):
    """batch: [{"id": int, "title": str, "abstract": str}] -> {id: type}"""
    if not LLM_API_KEY:
        raise RuntimeError("未配置 LLM_API_KEY")

    payload = json.dumps({
        "model": LLM_MODEL,
        "messages": [
            {"role": "system", "content": BATCH_CLASSIFY_SYSTEM_PROMPT},
            {"role": "user", "content": json.dumps(batch, ensure_ascii=False)},
        ],
        "temperature": 0.1,
        "max_tokens": LLM_MAX_TOKENS,
    }).encode("utf-8")

    req = urllib.request.Request(
        LLM_API_URL,
        data=payload,
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {LLM_API_KEY}",
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=LLM_TIMEOUT) as resp:
        body = json.loads(resp.read())

    content = (body["choices"][0]["message"].get("content") or "").strip()
    if "```" in content:
        content = content.split("```")[1]
        if content.startswith("json"):
            content = content[4:]
    start, end = content.find("{"), content.rfind("}")
    if start != -1 and end > start:
        content = content[start:end + 1]
    data = json.loads(content, strict=False)

    results = data.get("results") if isinstance(data, dict) else data
    if not isinstance(results, list):
        raise ValueError("LLM 返回格式不对，缺少 results 数组")

    out = {}
    for item in results:
        try:
            idx = int(item.get("id"))
        except (TypeError, ValueError):
            continue
        t = normalize_type(item.get("type"))
        if t:
            out[idx] = t
    return out


def classify_pending(pending, info, state, workers, batch_size, max_retries=3):
    """并发分类，逐批写入 state。pending: [uid]"""
    lock = Lock()
    types = state.setdefault("types", {})
    batched = [pending[i:i + batch_size] for i in range(0, len(pending), batch_size)]
    total = len(pending)
    done = 0

    def work(ids):
        batch = []
        for i, uid in enumerate(ids):
            it = info[uid]
            batch.append({
                "id": i,
                "title": it.get("title") or "",
                "abstract": (it.get("abstract") or "")[:ABSTRACT_CHARS],
            })
        last_err = None
        for attempt in range(1, max_retries + 1):
            try:
                mapping = call_batch(batch)
                missing = set(range(len(ids))) - set(mapping)
                if missing:
                    log.warning("本批返回缺少 %d 条，稍后重试", len(missing))
                    raise ValueError(f"返回缺少 {len(missing)} 条")
                return {ids[i]: t for i, t in mapping.items()}
            except Exception as exc:  # noqa: BLE001
                last_err = exc
                log.warning("批次失败（第 %d/%d 次）：%s", attempt, max_retries, exc)
                time.sleep(min(3 * attempt, 10))
        log.error("批次最终失败，跳过 %d 条：%s", len(ids), last_err)
        return {}

    if workers <= 1:
        for ids in batched:
            result = work(ids)
            types.update(result)
            state["updated"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
            _write_json(STATE_FILE, state)
            done += len(ids)
            log.info("进度 %d/%d 篇（本批成功 %d）", done, total, len(result))
        return

    log.info("并发 %d 线程，共 %d 批、%d 篇", workers, len(batched), total)
    with ThreadPoolExecutor(max_workers=workers) as pool:
        futures = {pool.submit(work, ids): ids for ids in batched}
        for fut in as_completed(futures):
            ids = futures[fut]
            result = fut.result()
            with lock:
                types.update(result)
                state["updated"] = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
                _write_json(STATE_FILE, state)
                done += len(ids)
                log.info("进度 %d/%d 篇（本批成功 %d）", done, total, len(result))


def apply(web_records, daily, canonical, types):
    """把新类型写回 daily 与 web/data.json，旧值保留到 article_type_v1。"""
    changed = 0

    def update(rec):
        nonlocal changed
        uid = resolve_uid(rec, canonical)
        new_type = types.get(uid)
        if not new_type:
            return
        old_type = rec.get("article_type") or ""
        if old_type != new_type:
            if old_type and not rec.get("article_type_v1"):
                rec["article_type_v1"] = old_type
            rec["article_type"] = new_type
            changed += 1

    for recs in daily.values():
        for rec in recs:
            update(rec)
    for rec in web_records:
        update(rec)

    for path, recs in daily.items():
        _write_json(path, recs)
    _write_json(WEB_DATA, web_records)
    return changed


def run(dry_run=False, limit=None, force=False, workers=4, batch_size=20):
    web_records = _read_json(WEB_DATA, []) or []
    daily = load_daily()
    canonical, info = build_index(web_records, daily)

    state = _read_json(STATE_FILE, None)
    if not isinstance(state, dict):
        state = {}
    state.setdefault("version", 2)
    types = state.setdefault("types", {})

    pending = [uid for uid in info if force or uid not in types]
    log.info("共 %d 篇，已分类 %d 篇，待处理 %d 篇", len(info), len(info) - len(pending), len(pending))
    if limit:
        pending = pending[:limit]
        log.info("--limit 限制为 %d 篇", len(pending))
    if not pending or dry_run:
        return 0

    if not LLM_API_KEY or not LLM_MODEL:
        raise SystemExit("未配置 LLM_API_KEY / LLM_MODEL")

    classify_pending(pending, info, state, workers, batch_size)

    updated = apply(web_records, daily, canonical, types)
    log.info("已写回 %d 条记录（article_type + article_type_v1）", updated)

    from collections import Counter
    counter = Counter(types.get(uid) for uid in info)
    log.info("类型分布：%s", dict(counter))
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="论文类型重分类（LLM 批量）")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--limit", type=int, default=None)
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--workers", type=int, default=4)
    parser.add_argument("--batch-size", type=int, default=20)
    args = parser.parse_args()
    sys.exit(run(dry_run=args.dry_run, limit=args.limit, force=args.force,
                 workers=args.workers, batch_size=args.batch_size))
