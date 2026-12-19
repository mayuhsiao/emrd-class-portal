# -*- coding: utf-8 -*-
"""產生入口網站的素材：輪播照片、活動花絮、Logo 牆、影片與 js/portal-data.js。
（輪播開頭的 Logo 牆動畫另由 tools/logo_film/render.mjs 算圖）

用法（在專案根目錄）：python tools/build_portal.py
只補還沒有的圖（舊圖不重做，比較快）：python tools/build_portal.py hero gallery --new
新增照片：放進「素材」「EMRD相簿」或「EMRD_NEW_上課過程」資料夾後，把檔名關鍵字加到下方 HERO、GALLERY、RUN_ALBUM 或 CLASS_ALBUM。
原圖不會被更動；輸出都在 assets/portal 與 assets/video。
"""
import csv
import json
import os
import re
import shutil
import subprocess
import sys

import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from photo_grade import load, grade, crop_frac, extend_bottom, soft_focus  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, '素材')
ALBUM = os.path.join(ROOT, 'EMRD相簿')  # 從班上 LINE 相簿存下來的課堂照片
ALBUM_NEW = os.path.join(ROOT, 'EMRD_NEW_上課過程')  # 2026-12-19 加入的課堂合照
OUT = os.path.join(ROOT, 'assets', 'portal')
EVENT = '校友會 · 文山農場'

# 首頁輪播（16:9），依章節排列；film 是影片，其餘是照片。
# 裁切：cx, cy 中心、w 寬度比例；ox, oy 是緩慢推近時的焦點；ext 是畫面下方補長的比例。
# 文字壓在左下，所以人臉放在畫面上方六成；小朋友為主角的照片不放輪播。
# key 可加資料夾（例如 校友會/IMG_3270），避免不同資料夾有同名檔案。
FARM = '文山農場'
NTUST = '臺科大'


def line_album(name, n):
    """EMRD相簿 裡 LINE 相簿下載的照片：LINE_ALBUM_<相簿名稱>_261218_<編號>.jpg"""
    return f'EMRD相簿/LINE_ALBUM_{name}_261218_{n}'


def line_note(n):
    """EMRD_NEW_上課過程 裡的照片：LINE_NOTE_261219_<編號>.jpg（6 和 4 是同一個檔案，所以只用 1 到 5）"""
    return f'EMRD_NEW_上課過程/LINE_NOTE_261219_{n}'


TALK = '20261114技術長講座'
REPORT = '20261217期未報告'  # 相簿名稱原本就打成「期未」
RELAY = '全國 EMBA 校園馬拉松接力賽'  # 素材/路跑：2025 第 13 屆，在高雄大學
ROAD = '臺科大路跑'  # 素材/路跑：2024.03.16 和 2025.03.15 兩年
HERO = [
    dict(chapter='企業', film='logo-wall', title='EMRD 同學任職企業', meta='61 家企業 · 114–115 級', sec=14, ox=50, oy=30),

    # 校友會：原本 7 張，加上 素材/路跑 的 16 張（run-NN 就是花絮的 rNN；r01 是原本就有的 alumni-02）。
    # 兩場接力賽、路跑的照片輪流出現，同一場的彼此隔開。原本 7 張的 seed 固定成插入前的值，重新輸出時那些圖才不會變。
    dict(chapter='校友會', name='alumni-01', key='2026-10-20_0029', scene='outdoor', cx=.50, cy=.60, w=1.00, ox=50, oy=40, title='校友會大合照', meta=f'{FARM} · 2026.10.18', q=74, seed=1),
    dict(chapter='校友會', name='alumni-02', key='校友會/LINE_NOTE_251201_4', scene='outdoor', sky='grad', cx=.50, cy=.53, w=1.00, ox=50, oy=40, title='全國 EMBA 校園馬拉松接力賽', meta='第 13 屆 · 2025', seed=103),
    dict(chapter='校友會', name='run-02', key='路跑/合照&個人_086', scene='shade', cx=.50, cy=.52, w=1.00, ox=44, oy=36, title=RELAY, meta='第 13 屆 · 2025', seed=402),
    dict(chapter='校友會', name='run-03', key='路跑/合照&個人_099', scene='outdoor', sky='grad', cx=.50, cy=.55, w=1.00, ox=50, oy=48, title=RELAY, meta='第 13 屆 · 2025', seed=403),
    dict(chapter='校友會', name='alumni-03', key='校友會/IMG_0527', scene='outdoor', sky='grad', exposure=.14, cx=.53, cy=.69, w=.82, ext=.06, ox=52, oy=40, title='校慶繞場', meta='臺科大 114 年運動大會', seed=104),
    dict(chapter='校友會', name='run-04', key='路跑/IMG_7482', scene='outdoor', sky='grad', cx=.50, cy=.545, w=1.00, ox=50, oy=34, title=ROAD, meta='2025.03.15', seed=404),
    dict(chapter='校友會', name='run-05', key='路跑/LINE_NOTE_251201_2', scene='shade', cx=.50, cy=.50, w=1.00, ox=50, oy=42, title=RELAY, meta='第 13 屆 · 2025', seed=405),
    dict(chapter='校友會', name='run-06', key='路跑/S__12713990_0', scene='outdoor', sky='grad', cx=.50, cy=.56, w=1.00, ox=48, oy=38, title=ROAD, meta='2024.03.16', seed=406),
    dict(chapter='校友會', name='alumni-04', key='校友會/IMG_3270', scene='shade', cx=.50, cy=.62, w=1.00, ext=.06, ox=52, oy=32, title='校友會烤肉', meta='高階科技研發碩士校友會', seed=105),
    dict(chapter='校友會', name='run-07', key='路跑/合照&個人_103', scene='shade', cx=.50, cy=.50, w=1.00, ox=52, oy=36, title=RELAY, meta='第 13 屆 · 2025', seed=407),
    dict(chapter='校友會', name='run-08', key='路跑/IMG_7489', scene='outdoor', sky='grad', cx=.50, cy=.545, w=1.00, ox=48, oy=36, title=ROAD, meta='2025.03.15', seed=408),
    dict(chapter='校友會', name='run-09', key='路跑/LINE_NOTE_251201_3', scene='outdoor', sky='grad', cx=.50, cy=.52, w=1.00, ox=48, oy=46, title=RELAY, meta='第 13 屆 · 2025', seed=409),
    dict(chapter='校友會', name='run-10', key='路跑/IMG_4083', scene='outdoor', sky='grad', cx=.50, cy=.60, w=1.00, ox=50, oy=34, title=ROAD, meta='2024.03.16', seed=410),
    dict(chapter='校友會', name='alumni-05', key='校友會/DSC_8897', scene='indoor', warmth=4.5, exposure=.06, cx=.50, cy=.613, w=.92, ox=52, oy=30, title='校友晚宴', meta='2024.03.23', seed=106),
    dict(chapter='校友會', name='run-11', key='路跑/IMG_0076', scene='shade', cx=.48, cy=.50, w=.96, ox=46, oy=32, title=RELAY, meta='第 13 屆 · 2025', seed=411),
    dict(chapter='校友會', name='run-12', key='路跑/S__78553192_0', scene='outdoor', sky='grad', cx=.50, cy=.53, w=1.00, ox=50, oy=36, title=ROAD, meta='2025.03.15', seed=412),
    dict(chapter='校友會', name='run-13', key='路跑/合照&個人_037', scene='shade', cx=.50, cy=.58, w=1.00, ox=56, oy=40, title=RELAY, meta='第 13 屆 · 2025', seed=413),
    dict(chapter='校友會', name='alumni-06', key='校友會/IMG_0096', scene='indoor', cx=.50, cy=.578, w=1.00, ox=54, oy=34, title='EMRD 新生營', meta='高階科技研發碩士學位學程', seed=107),
    dict(chapter='校友會', name='run-14', key='路跑/LINE_ALBUM_2025315', scene='outdoor', sky='grad', cx=.50, cy=.58, w=1.00, ox=50, oy=34, title=ROAD, meta='2025.03.15', seed=414),
    dict(chapter='校友會', name='run-15', key='路跑/S__11542590', scene='outdoor', sky='grad', cx=.50, cy=.56, w=1.00, ox=50, oy=32, title=ROAD, meta='2024.03.16', seed=415),
    dict(chapter='校友會', name='run-16', key='路跑/合照&個人_050', scene='shade', cx=.50, cy=.56, w=1.00, ox=52, oy=40, title=RELAY, meta='第 13 屆 · 2025', seed=416),
    dict(chapter='校友會', name='run-17', key='路跑/S__80125985', scene='outdoor', sky='grad', cx=.50, cy=.60, w=1.00, ox=66, oy=42, title=ROAD, meta='2025.03.15', seed=417),
    dict(chapter='校友會', name='alumni-07', key='校友會/PXL_20230813_065844311', scene='indoor', cx=.475, cy=.76, w=.86, ext=.20, ox=48, oy=36, title='新生營', meta='2023.08.13', seed=108),

    dict(chapter='臺科大', film='hero-bg', title='臺科大形象動畫', meta='NTUST · EMRD', sec=15, ox=50, oy=50),

    # 課堂：原本的課堂照片，加上 EMRD相簿 27 張和 EMRD_NEW_上課過程 5 張（album-NN 就是花絮的 cNN）。合影、上課、期末報告輪流出現，
    # 同一場的相似照片彼此隔開。原本 10 張的 seed 固定成插入前的值，重新輸出時那些圖才不會變。
    dict(chapter='課堂', name='class-01', key='上課畫面/IMG_3582', scene='indoor', cx=.50, cy=.634, w=.97, ox=52, oy=40, title='課堂合影', meta=f'{NTUST} · 2026.10.17', seed=110),
    dict(chapter='課堂', name='class-02', key='上課畫面/彭文彥老師', scene='indoor', cx=.50, cy=.472, w=1.00, ox=30, oy=34, title='彭文彥老師', meta=f'{NTUST} · 2026.11.19', seed=111),
    dict(chapter='課堂', name='album-28', key=line_note(3), scene='indoor', cx=.50, cy=.545, w=1.00, ox=50, oy=40, title='課堂合影', meta=NTUST, seed=328),
    dict(chapter='課堂', name='class-09', key=line_album(REPORT, 13), scene='indoor', cx=.50, cy=.50, w=1.00, ox=34, oy=34, title='投資競賽期末報告', meta=f'{NTUST} · 2026.12.17', seed=112),
    dict(chapter='課堂', name='album-05', key=line_album('20260919-技術長講座(創業之路)', 1), scene='indoor', cx=.50, cy=.60, w=.94, ox=50, oy=44, title='技術長講座：創業之路', meta=f'{NTUST} · 2026.09.19', seed=305),
    dict(chapter='課堂', name='class-03', key='上課畫面/IMG_3083', scene='indoor', cx=.50, cy=.535, w=1.00, ox=30, oy=38, title='課堂講授', meta=f'{NTUST} · 2026.09.12', seed=113),
    dict(chapter='課堂', name='album-10', key=line_album(REPORT, 11), scene='indoor', cx=.50, cy=.50, w=1.00, ox=22, oy=42, title='期末報告', meta=f'{NTUST} · 2026.12.17', seed=310),
    dict(chapter='課堂', name='class-08', key=line_album(TALK, 3), scene='indoor', cx=.50, cy=.645, w=.94, ox=50, oy=42, title='技術長講座', meta=f'{NTUST} · 2026.11.14', seed=116),
    dict(chapter='課堂', name='album-04', key=line_album('管理一上課照片', 2), scene='indoor', cx=.50, cy=.58, w=1.00, ox=42, oy=40, title='管理一課堂', meta=NTUST, seed=304),
    dict(chapter='課堂', name='album-29', key=line_note(5), scene='indoor', cx=.50, cy=.615, w=.88, ox=50, oy=40, title='課堂合影', meta=NTUST, seed=329),
    dict(chapter='課堂', name='album-06', key=line_album(REPORT, 16), scene='indoor', cx=.50, cy=.50, w=1.00, ox=22, oy=44, title='期末報告', meta=f'{NTUST} · 2026.12.17', seed=306),
    dict(chapter='課堂', name='album-13', key=line_album('20260912 技術長講座', 2), scene='indoor', cx=.50, cy=.58, w=.94, ox=50, oy=42, title='技術長講座', meta=f'{NTUST} · 2026.09.12', seed=313),
    dict(chapter='課堂', name='class-05', key='上課畫面/IMG_3589', scene='indoor', cx=.50, cy=.625, w=1.00, ox=72, oy=42, title='財務管理課堂', meta=f'{NTUST} · 2026.10.17', seed=115),
    dict(chapter='課堂', name='album-20', key=line_album(REPORT, 20), scene='indoor', cx=.50, cy=.50, w=1.00, ox=35, oy=35, title='期末報告', meta=f'{NTUST} · 2026.12.17', seed=320),
    dict(chapter='課堂', name='album-09', key=line_album('20261107技術長講座', 2), scene='indoor', cx=.50, cy=.65, w=.94, ox=50, oy=46, title='技術長講座', meta=f'{NTUST} · 2026.11.07', seed=309),
    dict(chapter='課堂', name='album-07', key=line_album('專利課上課照片', 1), scene='indoor', cx=.50, cy=.50, w=1.00, ox=34, oy=30, title='專利課', meta=NTUST, seed=307),
    dict(chapter='課堂', name='album-30', key=line_note(2), scene='indoor', cx=.47, cy=.59, w=.94, ox=50, oy=40, title='課堂合影', meta=NTUST, seed=330),
    dict(chapter='課堂', name='album-08', key=line_album(REPORT, 10), scene='indoor', cx=.50, cy=.50, w=1.00, ox=30, oy=40, title='期末報告', meta=f'{NTUST} · 2026.12.17', seed=308),
    dict(chapter='課堂', name='class-04', key='上課畫面/IMG_3080', scene='indoor', cx=.535, cy=.629, w=.93, ox=54, oy=40, title='課堂合影', meta=f'{NTUST} · 2026.09.12', seed=114),
    dict(chapter='課堂', name='class-06', key='上課畫面/IMG_3082', scene='indoor', cx=.50, cy=.585, w=1.00, ox=42, oy=38, title='專注聽講', meta=f'{NTUST} · 2026.09.12', seed=117),
    dict(chapter='課堂', name='album-22', key=line_album(REPORT, 12), scene='indoor', cx=.50, cy=.50, w=1.00, ox=45, oy=40, title='期末報告', meta=f'{NTUST} · 2026.12.17', seed=322),
    dict(chapter='課堂', name='album-19', key=line_album(TALK, 1), scene='indoor', cx=.50, cy=.63, w=.94, ox=50, oy=44, title='技術長講座', meta=f'{NTUST} · 2026.11.14', seed=319),
    dict(chapter='課堂', name='album-15', key=line_album('管理一上課照片', 1), scene='indoor', cx=.50, cy=.50, w=1.00, ox=32, oy=40, title='管理一課堂', meta=NTUST, seed=315),
    dict(chapter='課堂', name='album-31', key=line_note(4), scene='indoor', cx=.503, cy=.63, w=.88, ox=50, oy=40, title='課堂合影', meta=NTUST, seed=331),
    dict(chapter='課堂', name='class-10', key=line_album(REPORT, 21), scene='indoor', cx=.50, cy=.50, w=1.00, ox=40, oy=38, title='期末報告', meta=f'{NTUST} · 2026.12.17', seed=119),
    dict(chapter='課堂', name='album-23', key=line_album('20260919-技術長講座(創業之路)', 2), scene='indoor', cx=.50, cy=.60, w=.94, ox=50, oy=42, title='技術長講座：創業之路', meta=f'{NTUST} · 2026.09.19', seed=323),
    dict(chapter='課堂', name='class-07', key='IMG_3131', scene='indoor', cx=.52, cy=.56, w=.98, ox=60, oy=42, title='課堂時光', meta=f'{NTUST} · 2026.09.17', seed=10),
    dict(chapter='課堂', name='album-18', key=line_album(REPORT, 6), scene='indoor', cx=.50, cy=.60, w=1.00, ox=32, oy=45, title='期末報告', meta=f'{NTUST} · 2026.12.17', seed=318),
    dict(chapter='課堂', name='album-17', key=line_album('20261107技術長講座', 1), scene='indoor', cx=.50, cy=.64, w=.94, ox=50, oy=45, title='技術長講座', meta=f'{NTUST} · 2026.11.07', seed=317),
    dict(chapter='課堂', name='album-11', key=line_album('專利課上課照片', 2), scene='indoor', cx=.50, cy=.45, w=1.00, ox=45, oy=32, title='專利課', meta=NTUST, seed=311),
    dict(chapter='課堂', name='album-32', key=line_note(1), scene='indoor', cx=.48, cy=.55, w=.94, ox=50, oy=40, title='課堂合影', meta=NTUST, seed=332),
    dict(chapter='課堂', name='album-14', key=line_album(REPORT, 2), scene='indoor', cx=.50, cy=.50, w=1.00, ox=35, oy=35, title='期末報告', meta=f'{NTUST} · 2026.12.17', seed=314),
    dict(chapter='課堂', name='album-21', key=line_album('20260912 技術長講座', 1), scene='indoor', cx=.50, cy=.60, w=.94, ox=50, oy=42, title='技術長講座', meta=f'{NTUST} · 2026.09.12', seed=321),
    dict(chapter='課堂', name='album-16', key=line_album(TALK, 4), scene='indoor', cx=.50, cy=.50, w=1.00, ox=60, oy=45, title='技術長講座', meta=f'{NTUST} · 2026.11.14', seed=316),
    dict(chapter='課堂', name='album-12', key=line_album(REPORT, 5), scene='indoor', cx=.50, cy=.45, w=1.00, ox=45, oy=35, title='期末報告', meta=f'{NTUST} · 2026.12.17', seed=312),
    dict(chapter='課堂', name='album-27', key=line_album(TALK, 2), scene='indoor', cx=.50, cy=.645, w=.94, ox=50, oy=42, title='技術長講座', meta=f'{NTUST} · 2026.11.14', seed=327),
    dict(chapter='課堂', name='album-24', key=line_album(REPORT, 15), scene='indoor', cx=.50, cy=.50, w=1.00, ox=38, oy=40, title='期末報告', meta=f'{NTUST} · 2026.12.17', seed=324),
    dict(chapter='課堂', name='album-25', key=line_album('20261107技術長講座', 3), scene='indoor', cx=.50, cy=.65, w=.94, ox=50, oy=46, title='技術長講座', meta=f'{NTUST} · 2026.11.07', seed=325),
    dict(chapter='課堂', name='album-26', key=line_album(REPORT, 17), scene='indoor', cx=.50, cy=.50, w=1.00, ox=38, oy=35, title='期末報告', meta=f'{NTUST} · 2026.12.17', seed=326),

    dict(chapter='文山農場', name='farm-01', key='2026-10-20_0020', scene='outdoor', cx=.50, cy=.42, w=1.00, ox=62, oy=55, title='文山農場林蔭道', meta=f'{FARM} · 2026.10.18', q=76, seed=2),
    dict(chapter='文山農場', name='farm-02', key='2026-10-20_0032', scene='outdoor', cx=.42, cy=.36, w=.84, ox=66, oy=38, title='相見歡', meta=f'{FARM} · 2026.10.18', seed=3),
    dict(chapter='文山農場', name='farm-03', key='AG5R7199', scene='outdoor', sky='grad', cx=.50, cy=.40, w=1.00, ox=58, oy=30, title='同行的夥伴', meta=f'{FARM} · 2026.10.18', seed=4),
    dict(chapter='文山農場', name='farm-04', key='2026-10-20_0024', scene='outdoor', cx=.36, cy=.40, w=.80, ox=62, oy=30, title='活動現場', meta=f'{FARM} · 2026.10.18', seed=5),
    dict(chapter='文山農場', name='farm-05', key='2026-10-20_0010', scene='shade', cx=.44, cy=.37, w=.90, ox=62, oy=36, title='笑聲不斷', meta=f'{FARM} · 2026.10.18', seed=6),
    dict(chapter='文山農場', name='farm-06', key='AG5R7277', scene='shade', cx=.52, cy=.40, w=1.00, ox=56, oy=32, title='涼亭下的相聚', meta=f'{FARM} · 2026.10.18', seed=7),
    dict(chapter='文山農場', name='farm-07', key='AG5R7215', scene='outdoor', sky='grad', cx=.44, cy=.57, w=.90, ox=62, oy=36, title='青山下的合影', meta=f'{FARM} · 2026.10.18', seed=8),
]
HERO_SEC = 5.5  # 每張照片停留秒數

# 投影幕上有學號、排行榜、講師履歷：網站是公開的，這些範圍做柔焦。
# [(柔焦範圍, 要保持清楚的人物輪廓), …]，座標為原圖寬高的比例。
SOFT_AREAS = {
    '上課畫面/彭文彥老師': [(
        [(.044, 0), (.197, 0), (.479, .230), (.482, .608), (.060, .774)],
        [(.2470, .327), (.2490, .299), (.2620, .281), (.2820, .2735), (.3020, .2715), (.3210, .279), (.3350, .296), (.3410, .314),
         (.3430, .331), (.3480, .343), (.3475, .362), (.3425, .366), (.3405, .381), (.3370, .401), (.3325, .424), (.3300, .435),
         (.3335, .444), (.3415, .459), (.3520, .468), (.3665, .486), (.3755, .513), (.3820, .537), (.3955, .559), (.4070, .588),
         (.4185, .606), (.4210, .631), (.4170, .652), (.4050, .670), (.3930, .673), (.3940, .699), (.3960, .860), (.3700, .920),
         (.2240, .920), (.2180, .900), (.2220, .825), (.2310, .775), (.2395, .740), (.2360, .696), (.2300, .667), (.2230, .617),
         (.2145, .601), (.2160, .550), (.2160, .509), (.2280, .478), (.2580, .446), (.2660, .425), (.2655, .408), (.2575, .389),
         (.2520, .362), (.2500, .345)],
    )],
    '上課畫面/IMG_3083': [([(.3140, .2670), (.6085, .2815), (.6080, .5745), (.3152, .5855)], None)],
    '上課畫面/IMG_3082': [([(.4132, .3495), (.6898, .3520), (.6873, .6238), (.4120, .6197)], None)],
    # 期末報告封面的組員名單；另一張前排筆電開著信箱
    line_album(REPORT, 11): [([(.500, .586), (.905, .603), (.905, .668), (.500, .656)], None)],
    line_album(REPORT, 2): [([(.508, .862), (.617, .862), (.617, 1.0), (.508, 1.0)], None)],
}

# 背景已虛化的草地合照：用淡藍漸層取代天空遮罩，避免山稜出現硬邊
SOFT_SKY = {'AG5R7199', 'AG5R7198', 'AG5R7203', 'AG5R7204', 'AG5R7215', 'AG5R7219', 'AG5R7222', 'AG5R7224', 'AG5R7265', 'AG5R7267'}

# 活動花絮（已排除重複：_0 複本、與合照幾乎相同的 0030、以及 8月_6365 企業圖卡）
# 前面的會先顯示，其餘按「看全部」展開。
GALLERY = [
    ('2026-10-20_0029', 'outdoor'), ('2026-10-20_0032', 'outdoor'), ('AG5R7199', 'outdoor'), ('2026-10-20_0020', 'outdoor'),
    ('2026-10-20_0010', 'shade'), ('IMG_3581', 'indoor'), ('2026-10-20_0012', 'shade'), ('AG5R7277', 'shade'),
    ('IMG_3131', 'indoor'), ('AG5R7215', 'outdoor'), ('2026-10-20_0024', 'outdoor'), ('2026-10-20_0014', 'shade'),
    ('AG5R7247', 'shade'), ('AG5R7198', 'outdoor'), ('AG5R7280', 'shade'), ('2026-10-20_0016', 'outdoor'),
    ('2026-10-20_0022', 'shade'), ('AG5R7276', 'shade'), ('IMG_3555', 'indoor'), ('IMG_3619', 'indoor'),
    ('IMG_3079', 'indoor'), ('IMG_3556', 'indoor'), ('2026-10-20_0013', 'shade'), ('2026-10-20_0015', 'outdoor'),
    ('2026-10-20_0017', 'shade'), ('2026-10-20_0025', 'outdoor'), ('2026-10-20_0026', 'outdoor'), ('2026-10-20_0028', 'outdoor'),
    ('AG5R7251', 'outdoor'), ('2026-10-20_0005', 'shade'), ('AG5R7219', 'outdoor'), ('AG5R7224', 'outdoor'),
    ('AG5R7229', 'shade'), ('AG5R7234', 'shade'), ('AG5R7243', 'shade'), ('AG5R7265', 'outdoor'),
    ('AG5R7253', 'outdoor'), ('2026-10-20_0034', 'outdoor'), ('AG5R7239', 'shade'), ('AG5R7260', 'shade'),
    ('AG5R7274', 'shade'), ('AG5R7203', 'outdoor'), ('AG5R7204', 'outdoor'), ('AG5R7222', 'outdoor'),
    ('AG5R7227', 'shade'), ('AG5R7236', 'shade'), ('AG5R7237', 'shade'), ('AG5R7244', 'shade'),
    ('AG5R7249', 'shade'), ('AG5R7256', 'shade'), ('AG5R7267', 'outdoor'), ('AG5R7283', 'shade'),
    ('AG5R7285', 'shade'), ('2026-10-20_0035', 'outdoor'),
]
GALLERY_FIRST = 18  # 一開始顯示幾張

# 路跑相簿（素材/路跑 資料夾，17 張全部放）：依序穿插在上面的花絮之間（每三張插一張），會出現在「校友會」分頁。
# 沒有拍攝日期的照片，年份看背板、服裝和其他照片判斷。
RUN_ALBUM = [
    ('LINE_NOTE_251201_4', 'outdoor', RELAY, '2025'),
    ('合照&個人_086', 'shade', RELAY, '2025'),
    ('合照&個人_099', 'outdoor', RELAY, '2025'),
    ('IMG_7482', 'outdoor', ROAD, '2025.03.15'),
    ('LINE_NOTE_251201_2', 'shade', RELAY, '2025'),
    ('S__12713990_0', 'outdoor', ROAD, '2024.03.16'),
    ('合照&個人_103', 'shade', RELAY, '2025'),
    ('IMG_7489', 'outdoor', ROAD, '2025.03.15'),
    ('LINE_NOTE_251201_3', 'outdoor', RELAY, '2025'),
    ('IMG_4083', 'outdoor', ROAD, '2024.03.16'),
    ('IMG_0076', 'shade', RELAY, '2025'),
    ('S__78553192_0', 'outdoor', ROAD, '2025.03.15'),
    ('合照&個人_037', 'shade', RELAY, '2025'),
    ('LINE_ALBUM_2025315', 'outdoor', ROAD, '2025.03.15'),
    ('S__11542590', 'outdoor', ROAD, '2024.03.16'),
    ('合照&個人_050', 'shade', RELAY, '2025'),
    ('S__80125985', 'outdoor', ROAD, '2025.03.15'),
]

# 課堂相簿（EMRD相簿 資料夾）：LINE 下載的照片沒有拍攝日期，標題與日期寫在這裡。
# 全部放進來，依序穿插在上面的花絮之間（每兩張插一張），前面幾張會出現在一開始的畫面。
# 第 17 張以後是和前面很像的連拍，排在後面、彼此隔開，才不會兩張幾乎一樣的擠在一起。
SPEAK = '技術長講座'
CLASS_ALBUM = [
    (line_album(REPORT, 13), '期末報告', '2026.12.17'),
    (line_album(TALK, 3), SPEAK, '2026.11.14'),
    (line_album(REPORT, 21), '期末報告', '2026.12.17'),
    (line_album('管理一上課照片', 2), '管理一', ''),
    (line_album('20260919-技術長講座(創業之路)', 1), f'{SPEAK}：創業之路', '2026.09.19'),
    (line_album(REPORT, 16), '期末報告', '2026.12.17'),
    (line_album('專利課上課照片', 1), '專利課', ''),
    (line_album(REPORT, 10), '期末報告', '2026.12.17'),
    (line_album('20261107技術長講座', 2), SPEAK, '2026.11.07'),
    (line_album(REPORT, 11), '期末報告', '2026.12.17'),
    (line_album('專利課上課照片', 2), '專利課', ''),
    (line_album(REPORT, 5), '期末報告', '2026.12.17'),
    (line_album('20260912 技術長講座', 2), SPEAK, '2026.09.12'),
    (line_album(REPORT, 2), '期末報告', '2026.12.17'),
    (line_album('管理一上課照片', 1), '管理一', ''),
    (line_album(TALK, 4), SPEAK, '2026.11.14'),
    (line_album('20261107技術長講座', 1), SPEAK, '2026.11.07'),
    (line_album(REPORT, 6), '期末報告', '2026.12.17'),
    (line_album(TALK, 1), SPEAK, '2026.11.14'),
    (line_album(REPORT, 20), '期末報告', '2026.12.17'),
    (line_album('20260912 技術長講座', 1), SPEAK, '2026.09.12'),
    (line_album(REPORT, 12), '期末報告', '2026.12.17'),
    (line_album('20260919-技術長講座(創業之路)', 2), f'{SPEAK}：創業之路', '2026.09.19'),
    (line_album(REPORT, 15), '期末報告', '2026.12.17'),
    (line_album('20261107技術長講座', 3), SPEAK, '2026.11.07'),
    (line_album(REPORT, 17), '期末報告', '2026.12.17'),
    (line_album(TALK, 2), SPEAK, '2026.11.14'),
    # EMRD_NEW_上課過程（2026-12-19 加入）：都是合照，沒有拍攝日期。檔名編號接在後面，顯示順序看 ALBUM_SLOT
    (line_note(3), '課堂合影', ''),
    (line_note(5), '課堂合影', ''),
    (line_note(2), '課堂合影', ''),
    (line_note(4), '課堂合影', ''),
    (line_note(1), '課堂合影', ''),
]
# 後來才加的照片要提前出現的位置：{第幾張: 排在相簿的第幾個}。編號不變，舊圖就不用重新輸出。
ALBUM_SLOT = {28: 2, 29: 6, 30: 11, 31: 16, 32: 21}

LOGO_FILE = {'CL Technology': 'cltech', 'JMEM TEK': 'jmem', 'Print2Finishing': 'print2', 'WT Microelectronics': 'wt'}


def walk_files(root):
    for d, _, fs in os.walk(root):
        for f in fs:
            yield os.path.join(d, f)


PHOTOS = [p for root in (SRC, ALBUM, ALBUM_NEW) for p in walk_files(root)
          if p.lower().endswith(('.jpg', '.jpeg', '.heic', '.png')) and 'LOGO' not in p.upper()]


def find_photo(key):
    """用檔名關鍵字找原圖（可寫成「資料夾/檔名」）；同一張有複本時取檔名最短的那份。"""
    folder, _, stem = key.rpartition('/')
    hits = [p for p in PHOTOS if stem in os.path.basename(p) and (not folder or os.path.basename(os.path.dirname(p)) == folder)]
    if not hits:
        raise SystemExit(f'找不到照片：{key}')
    return min(hits, key=lambda p: (len(os.path.basename(p)), p))


def shot_date(im):
    ex = im.getexif()
    sub = ex.get_ifd(0x8769) if ex else {}
    raw = sub.get(36867) or sub.get(36868) or ex.get(306) or ''
    m = re.match(r'(\d{4}):(\d{2}):(\d{2})', str(raw))
    return f'{m.group(1)}.{m.group(2)}.{m.group(3)}' if m else ''


def ensure(path):
    os.makedirs(path, exist_ok=True)
    return path


def save_webp(arr, path, q):
    Image.fromarray(arr).save(path, 'WEBP', quality=q, method=6)


ONLY_NEW = '--new' in sys.argv  # 已經有的圖不重做


def hero_image(h, size=(2400, 1350)):
    im = load(find_photo(h['key']))
    if h['key'] in SOFT_AREAS:
        im = soft_focus(im, SOFT_AREAS[h['key']])
    if h.get('ext'):  # cy 一律以補長前的高度計算
        before = im.height
        im = extend_bottom(im, h['ext'])
        h = dict(h, cy=h['cy'] * before / im.height)
    return crop_frac(im, h['cx'], h['cy'], h['w'], 16 / 9).resize(size, Image.LANCZOS)


def build_hero():
    out, data = ensure(os.path.join(OUT, 'hero')), []
    for i, h in enumerate(HERO, 1):
        item = dict(chapter=h['chapter'], title=h['title'], meta=h['meta'], ox=h['ox'], oy=h['oy'])
        if 'film' in h:
            item.update(type='film', key=h['film'], src=f"assets/video/{h['film']}.mp4", sec=h['sec'])
            if h['film'] == 'logo-wall':  # 由 tools/logo_film/render.mjs 算圖；直式螢幕用另一支
                item.update(poster='assets/portal/logo-wall-poster.webp', srcM='assets/video/logo-wall-m.mp4',
                            posterM='assets/portal/logo-wall-poster-m.webp')
            else:
                item.update(poster='assets/portal/film-first.webp')
            data.append(item)
            continue
        name = h['name'] + '.webp'
        item.update(type='img', src=f'assets/portal/hero/{name}', sec=HERO_SEC)
        data.append(item)
        if ONLY_NEW and os.path.exists(os.path.join(out, name)):
            continue
        arr = grade(np.asarray(hero_image(h)), scene=h['scene'], sky=h.get('sky'), exposure=h.get('exposure', 0.0),
                    warmth=h.get('warmth', 0.0), seed=h.get('seed', 100 + i))
        save_webp(arr, os.path.join(out, name), h.get('q', 80))
        print('hero', name, h['key'], flush=True)
    keep = {h['name'] + '.webp' for h in HERO if 'name' in h}
    for f in os.listdir(out):  # 清掉已不在清單上的舊輪播圖
        if f not in keep:
            os.remove(os.path.join(out, f))
    return data


def gallery_shot(key, scene, name, seed, soft_sky=False):
    """調色後輸出放大圖（name.webp）與縮圖（name_t.webp）。"""
    out = ensure(os.path.join(OUT, 'gallery'))
    path = find_photo(key)
    full, thumb = f'{name}.webp', f'{name}_t.webp'
    if ONLY_NEW and os.path.exists(os.path.join(out, full)) and os.path.exists(os.path.join(out, thumb)):
        with Image.open(os.path.join(out, thumb)) as t:
            return path, dict(full=f'assets/portal/gallery/{full}', thumb=f'assets/portal/gallery/{thumb}', w=t.width, h=t.height)
    im = load(path)
    if key in SOFT_AREAS:
        im = soft_focus(im, SOFT_AREAS[key])
    im.thumbnail((2000, 2000), Image.LANCZOS)
    arr = grade(np.asarray(im), scene=scene, sky='grad' if soft_sky or key in SOFT_SKY else None, seed=seed)
    graded = Image.fromarray(arr)
    graded.save(os.path.join(out, full), 'WEBP', quality=82, method=6)
    small = graded.copy()
    small.thumbnail((760, 760), Image.LANCZOS)
    small.save(os.path.join(out, thumb), 'WEBP', quality=74, method=6)
    return path, dict(full=f'assets/portal/gallery/{full}', thumb=f'assets/portal/gallery/{thumb}', w=small.width, h=small.height)


def build_gallery():
    data = []
    for i, (key, scene) in enumerate(GALLERY, 1):
        path, item = gallery_shot(key, scene, f'g{i:02d}', 100 + i)
        date = shot_date(Image.open(path))
        kind = 'class' if scene == 'indoor' else 'event'
        item.update(kind=kind, cap=('課堂時光' if kind == 'class' else EVENT), date=date)
        data.append(item)
        print('gallery', item['full'], os.path.basename(path), date, flush=True)
    runs = []
    for i, (key, scene, cap, date) in enumerate(RUN_ALBUM, 1):
        path, item = gallery_shot(f'路跑/{key}', scene, f'r{i:02d}', 400 + i, soft_sky=scene == 'outdoor')
        item.update(kind='event', cap=cap, date=date)
        runs.append(item)
        print('run', item['full'], os.path.basename(path), cap, date, flush=True)
    mixed = []  # 每三張花絮後面插一張路跑
    for i, item in enumerate(data, 1):
        mixed.append(item)
        if i % 3 == 0 and runs:
            mixed.append(runs.pop(0))
    data = mixed + runs
    album = []
    for i, (key, cap, date) in enumerate(CLASS_ALBUM, 1):
        path, item = gallery_shot(key, 'indoor', f'c{i:02d}', 300 + i)
        item.update(kind='class', cap=cap, date=date)
        album.append(item)
        print('album', item['full'], os.path.basename(path), cap, date, flush=True)
    late = [(slot, album[n - 1]) for n, slot in sorted(ALBUM_SLOT.items(), key=lambda x: x[1])]
    album = [item for i, item in enumerate(album, 1) if i not in ALBUM_SLOT]
    for slot, item in late:
        album.insert(slot - 1, item)
    merged = []  # 每兩張花絮後面插一張課堂相簿
    for i, item in enumerate(data, 1):
        merged.append(item)
        if i % 2 == 0 and album:
            merged.append(album.pop(0))
    return merged + album


def build_logos():
    src_dir = os.path.dirname(next(p for p in walk_files(SRC) if p.endswith('adata.png')))
    csv_path = os.path.join(os.path.dirname(src_dir), 'logo_list.csv')
    out, data = ensure(os.path.join(OUT, 'logos')), []
    with open(csv_path, encoding='utf-8-sig', newline='') as f:
        rows = list(csv.DictReader(f))
    for r in rows:
        brand, company = r['品牌'].strip(), r['公司'].strip()
        stem = LOGO_FILE.get(brand) or re.sub(r'[^a-z0-9]', '', brand.lower())
        path = os.path.join(src_dir, stem + '.png')
        if not os.path.exists(path):  # 官方 Logo 待補：以文字顯示（與原本的 Logo 牆一致）
            data.append(dict(name=company, text=True))
            print('text-only', company, flush=True)
            continue
        im = Image.open(path).convert('RGBA')
        a = np.asarray(im)
        ink = (a[..., 3] > 16) & (a[..., :3].min(axis=2) < 243)  # 非透明且非白底
        ys, xs = np.where(ink)
        if xs.size:
            m = 2
            box = (max(xs.min() - m, 0), max(ys.min() - m, 0), min(xs.max() + m + 1, im.width), min(ys.max() + m + 1, im.height))
            im = im.crop(box)
        name = stem + '.png'
        im.save(os.path.join(out, name), optimize=True)
        # 面積一致：讓細長與方形的 Logo 視覺份量接近（以 3:2 磚塊的比例計算）
        ar = im.width / im.height
        tw, th, area = 150.0, 100.0, 3400.0
        w = (area * ar) ** 0.5
        h = w / ar
        scale = min(1.0, tw * .80 / w, th * .64 / h)
        data.append(dict(name=f'{brand} {company}' if brand != company else company, src=f'assets/portal/logos/{name}', w=round(w * scale / tw * 100, 1)))
    print('logos', len(data), flush=True)
    return data


def build_video():
    vid_dir = ensure(os.path.join(ROOT, 'assets', 'video'))
    src = os.path.join(SRC, 'hero-bg.mp4')
    shutil.copyfile(src, os.path.join(vid_dir, 'hero-bg.mp4'))
    stills = {'film-first.webp': '0', 'film-poster.webp': '13.1', 'film-traces.webp': '3.8', 'film-wafer.webp': '8.6'}
    ensure(OUT)
    for name, t in stills.items():
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-ss', t, '-i', src, '-frames:v', '1', '-q:v', '82',
                        os.path.join(OUT, name)], check=True)
    print('video + stills', flush=True)


def main():
    only = {a for a in sys.argv[1:] if not a.startswith('--')}  # 可只重跑部分：hero gallery logos video
    data_path = os.path.join(ROOT, 'js', 'portal-data.js')
    data = {}
    if os.path.exists(data_path):
        data = json.loads(open(data_path, encoding='utf-8').read().split('=', 1)[1].rstrip().rstrip(';'))
    if not only or 'video' in only:
        build_video()
    if not only or 'hero' in only:
        data['hero'] = build_hero()
        data.pop('heroFilmAfter', None)
    if not only or 'gallery' in only:
        data['gallery'] = build_gallery()
        data['galleryFirst'] = GALLERY_FIRST
    if not only or 'logos' in only:
        data['logos'] = build_logos()
    with open(data_path, 'w', encoding='utf-8', newline='\n') as f:
        f.write('/* 由 tools/build_portal.py 產生，請勿手動修改 */\nwindow.PORTAL = ' + json.dumps(data, ensure_ascii=False, indent=1) + ';\n')
    print('done:', {k: len(v) for k, v in data.items() if isinstance(v, list)})


if __name__ == '__main__':
    main()
