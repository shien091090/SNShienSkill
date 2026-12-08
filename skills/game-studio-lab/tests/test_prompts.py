"""每種任務的 prompt 都找得到檔、變數都有填上。"""
import re

import pytest

from lab.runner import render_prompt

CTX = {"project": "P", "stage": "explore", "round_dir": "explore-1", "round_no": 1, "prev_round": "無",
       "game": "game-a", "game_dir": "P/explore-1/game-a", "fix": "F", "report": "R", "out": "O",
       "roles": "art / rd", "bugs": "B", "feedback": "FB", "choice": "next",
       "release_dir": "P/release", "src_dir": "P/polish/game", "logs": "P/polish/logs", "tag": "T＋U", "pitch": "P", "name": "", "code": "c",
       "intro": "I", "visual_base": "無", "visual_dir": "P/visual", "base_dir": "P/deepen-1/game-a", "element": "title",
       "element_name": "開始畫面", "element_kind": "anim", "element_content": "C", "element_why": "W", "redo_note": "無",
       "slice_dir": "P/slice", "batch": 1, "items": "[]", "notes": "{}", "hud_dir": "P/slice/hud", "mode": "swap",
       "adjust_dir": "P/slice/adjust/1", "shots_dir": "P/slice/shots", "slice_note": "無"}

KINDS = [("design", s) for s in ("explore", "deepen", "polish")] + [
    (k, "explore") for k in ("art", "art-fix", "rd", "rd-fix", "audio", "audio-fix", "triage", "bugfix", "review")] + [
    (k, "release") for k in ("release-game", "release-info", "release-art")] + [
    ("design", "visual"), ("visual-art", "visual"), ("design", "slice")] + [
    (k, "slice") for k in ("bugfix", "slice-shots", "slice-mockup", "slice-elements", "slice-replace", "slice-hud", "slice-assets",
                           "slice-asset-art", "slice-rd", "slice-anims", "slice-anim-art", "slice-adjust")]


@pytest.mark.parametrize("kind,stage", KINDS)
def test_prompt_renders(kind, stage):
    text = render_prompt(kind, {**CTX, "stage": stage})
    left = re.findall(r"\$[a-z_]+", text)
    assert left == [], f"{kind} 還有沒填的變數: {left}"
    assert "game-studio-lab 共同守則" in text


def test_slice_bugfix_allows_art():
    """垂直切片修 bug 要能改 art.js(問題多半出在素材怎麼畫上畫面), 其他階段不行。"""
    assert "可以改 `art/art.js`" in render_prompt("bugfix", {**CTX, "stage": "slice"})
    assert "不要自己改" in render_prompt("bugfix", {**CTX, "stage": "polish"})
