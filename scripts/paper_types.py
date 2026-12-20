#!/usr/bin/env python3
"""论文类型体系（v2，2026-12 启用）。

单标签：一篇论文只取一个主类型，冲突时按 PRIORITY 顺序取靠前者。
"""

PAPER_TYPES = ["资源型", "实验型", "综述", "软件与算法", "Benchmark", "临床试验"]
FALLBACK_TYPE = "其他"
ALL_TYPES = PAPER_TYPES + [FALLBACK_TYPE]

# 冲突时的优先级（从高到低），LLM 提示词、规则分类、前端展示共用
PRIORITY = ["临床试验", "综述", "软件与算法", "Benchmark", "资源型", "实验型", FALLBACK_TYPE]

TYPE_DEFINITIONS = {
    "资源型": "新建或整合数据库、图谱、菌株/基因组集合、样本库、队列等资源",
    "实验型": "以实验、机制或样本分析为主的原创研究（含病例报告）",
    "综述": "所有综述，包括系统综述与 Meta 分析",
    "软件与算法": "提出新工具、算法、流程、模型，或把已有工具用于新场景",
    "Benchmark": "对多个工具或数据集做系统比较评测",
    "临床试验": "随机对照试验或其他临床干预试验",
}

TYPE_RULES_TEXT = "\n".join(f"- {t}：{TYPE_DEFINITIONS[t]}" for t in PAPER_TYPES)

TYPE_PRIORITY_TEXT = " > ".join(PRIORITY)

BATCH_CLASSIFY_SYSTEM_PROMPT = f"""你是宏基因组/微生物组文献分类助手。请为每篇论文只选一个主类型。

类型定义：
{TYPE_RULES_TEXT}

冲突处理：一篇论文同时符合多个类型时，按以下优先级取唯一主类型：
{TYPE_PRIORITY_TEXT}。
无法判断时取"{FALLBACK_TYPE}"。

只依据给定的标题和摘要判断，不得推测摘要之外的信息。
输入是一个 JSON 数组，每项为 {{"id": 整数, "title": "标题", "abstract": "摘要"}}。
只返回 1 个合法 JSON 对象，格式：
{{"results": [{{"id": 1, "type": "实验型"}}]}}
不要输出解释、markdown 或代码块。"""


def normalize_type(value) -> str:
    """把模型/规则返回的类型整理成合法值，非法返回空串。"""
    v = str(value or "").strip()
    if v in ALL_TYPES:
        return v
    low = v.lower()
    for t in ALL_TYPES:
        if t.lower() == low:
            return t
    return ""
