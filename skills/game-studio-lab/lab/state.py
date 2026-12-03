from typing import Annotated, TypedDict

STAGES = ("explore", "deepen", "polish")
STAGE_NAMES = {"explore": "探索", "deepen": "深掘", "polish": "打磨", "slice": "垂直切片"}
NEXT_STAGE = {"explore": "deepen", "deepen": "polish"}

# 每款在接合腳本不過時, 最多叫幾次錯誤判定
MAX_TRIAGE = 2


def merge_results(old: dict | None, new: dict | None) -> dict:
    """各款製作結果以款名合併; 設計節點開新一輪時送 {"__reset__": True} 清空。"""
    if not new:
        return old or {}
    if new.get("__reset__"):
        return {}
    return {**(old or {}), **new}


class LabState(TypedDict, total=False):
    project: str
    repo: str
    idea_file: str
    stage: str
    rounds: dict
    round_dir: str
    games: list
    results: Annotated[dict, merge_results]
    choice: str
    feedback: str
    target: str
    warnings: list
    release_warnings: list  # 發布定版時的提醒(例: 檔案超過網站上限)
    visual_base: str        # 視覺設計定的打磨底版(例 deepen-2/game-b)
    # 垂直切片(docs/2026-12-03-vertical-slice-stage-design.md)
    slice_batch: int        # 素材 / 動態清單的批次; 加內容一次 +1
    slice_flow: str         # main: 第一次換美術; content: 加內容
    slice_step: str         # 試玩停點在哪一段: assets(換素材後)/ anim(換動態後)/ content(加內容後)
    slice_rd_mode: str      # RD 這次做什麼: swap / anim / content
    slice_pending: dict     # 換元素中的 {代號: 意見}
    slice_edit_n: int       # 換元素合成第幾次(輸出檔名用)
    slice_adjust_n: int     # 試玩後重產素材第幾次


class GameState(TypedDict, total=False):
    project: str
    stage: str
    round_dir: str
    game: str
    entry: str       # build: 美術 / RD 從頭做; check: 只重跑接合腳本(建置失敗後重試)
    fixes: dict      # 錯誤判定的退回對象與修改方向, 例 {"rd": "..."}
    check: dict
    retries: int
    results: Annotated[dict, merge_results]


class GameOutput(TypedDict):
    """子圖只把 results 交回主圖; 其他欄位若也交回, 多款同時寫 project / stage 會衝突。"""
    results: Annotated[dict, merge_results]
