"""
OpenGame Player Agent Browser Capture & Pacing Telemetry
Plays all 10 games across 1920x1080 TV and 4 real 390x844 mobile controllers,
measuring dead wait seconds, active play seconds, mobile readability, and saving screenshots.
"""

import json
import os
import time
from playwright.sync_api import sync_playwright

BASE = "http://localhost:3000"
ROOT = os.path.dirname(os.path.abspath(__file__))
SHOTS = os.path.join(ROOT, "agent-shots")
os.makedirs(SHOTS, exist_ok=True)

ALL_GAMES = [
    "duelo-ocurrencias",
    "impostor-silicio",
    "dilemas-extremos",
    "bomba-palabras",
    "falso-sabio",
    "trivia-caotica",
    "telepatia-fiesta",
    "trazo-expres",
    "pacto-traicion",
    "subasta-caotica",
]


def run_capture():
    ux_metrics = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx_tv = browser.new_context(viewport={"width": 1920, "height": 1080})
        tv = ctx_tv.new_page()
        tv.goto(f"{BASE}/host", wait_until="load")
        tv.wait_for_function(
            "() => { const c = document.getElementById('lobbyRoomCode')?.textContent?.trim(); return c && c.length === 4 && c !== '----'; }"
        )
        code = tv.locator("#lobbyRoomCode").inner_text().strip()

        phones = []
        for name, av in [("Sofia", "crimson"), ("Mateo", "tangerine"), ("Diego", "mint"), ("Carla", "cobalt")]:
            ctx_m = browser.new_context(viewport={"width": 390, "height": 844})
            mp = ctx_m.new_page()
            mp.goto(f"{BASE}/play?room={code}&name={name}&avatar={av}&autojoin=1", wait_until="load")
            mp.wait_for_selector("#padScreen:not(.hidden)")
            phones.append((name, ctx_m, mp))

        tv.wait_for_timeout(350)
        # Switch to TEAMS for lobby screenshot (4P!)
        if tv.locator('.mode-btn[data-mode="TEAMS"]').count() > 0:
            tv.click('.mode-btn[data-mode="TEAMS"]')
            tv.wait_for_timeout(200)
        tv.screenshot(path=os.path.join(SHOTS, "lobby_4p_tv.png"))
        phones[0][2].screenshot(path=os.path.join(SHOTS, "lobby_4p_phone.png"))

        for gid in ALL_GAMES:
            tv.locator(f'.pack-tile[data-game="{gid}"]').click()
            tv.wait_for_timeout(150)
            tv.click("#startShowBtn")
            tv.wait_for_selector("#gameView:not(.hidden)")
            tv.wait_for_timeout(300)

            g_metric = {
                "phases": [],
                "totalNominalSeconds": 0,
                "passiveWaitSeconds": 0,
                "activeActionSeconds": 0,
                "phoneOverflows": [],
                "smallButtons": [],
                "excessiveWordCards": [],
            }

            for step in range(6):
                tv_state = tv.evaluate("""() => {
                  const timer = parseInt(document.getElementById('stageTimerNum')?.textContent?.trim() || '0', 10) || 0;
                  const txt = document.getElementById('gameStageSlot')?.innerText?.trim() || '';
                  const inLobby = !document.getElementById('lobbyView')?.classList.contains('hidden');
                  return { timer, firstLine: txt.split('\\n')[0] || '', inLobby };
                }""")
                if tv_state["inLobby"]:
                    break

                phone_audits = []
                interactive_phones = 0
                for pname, _, mp in phones:
                    audit = mp.evaluate("""() => {
                      const st = document.getElementById('padStage');
                      const inputs = st ? st.querySelectorAll('button, input, textarea, select').length : 0;
                      const overflowX = document.documentElement.scrollWidth > window.innerWidth + 1;
                      const stageScroll = st ? (st.scrollHeight > st.clientHeight + 8) : false;
                      const wordCount = (st?.innerText || '').trim().split(/\\s+/).filter(Boolean).length;
                      const tinyBtns = Array.from(st?.querySelectorAll('button') || []).filter(b => {
                        const r = b.getBoundingClientRect();
                        return r.width > 0 && r.height > 0 && r.height < 42;
                      }).map(b => Math.round(b.getBoundingClientRect().height));
                      return { inputs, overflowX, stageScroll, wordCount, tinyBtns, title: st?.querySelector('h2')?.innerText || '' };
                    }""")
                    if audit["inputs"] > 0:
                        interactive_phones += 1
                    if audit["overflowX"]:
                        g_metric["phoneOverflows"].append(f"step{step}:{pname}")
                    if audit["tinyBtns"]:
                        g_metric["smallButtons"].append(f"step{step}:{pname}({audit['tinyBtns']})")
                    if audit["wordCount"] > 45 and step > 0:
                        g_metric["excessiveWordCards"].append(f"step{step}:{pname}({audit['wordCount']}w)")
                    phone_audits.append((pname, audit))

                dur = tv_state["timer"]
                g_metric["totalNominalSeconds"] += dur
                if interactive_phones == 0:
                    g_metric["passiveWaitSeconds"] += dur
                else:
                    g_metric["activeActionSeconds"] += dur

                g_metric["phases"].append({
                    "step": step,
                    "firstLine": tv_state["firstLine"][:60],
                    "timer": dur,
                    "interactivePhones": interactive_phones,
                    "idlePhones": len(phones) - interactive_phones,
                    "phoneTitle": phone_audits[0][1]["title"][:40],
                })

                if step == 2 or (step == 1 and gid == "bomba-palabras"):
                    tv.screenshot(path=os.path.join(SHOTS, f"{gid}_active_tv.png"))
                    active_idx = next((i for i, (_, a) in enumerate(phone_audits) if a["inputs"] > 0), 0)
                    phones[active_idx][2].screenshot(path=os.path.join(SHOTS, f"{gid}_active_phone.png"))

                if tv.locator("#skipPhaseBtn:not(.hidden)").count() > 0:
                    tv.click("#skipPhaseBtn")
                    tv.wait_for_timeout(320)
                else:
                    break

            tot = g_metric["totalNominalSeconds"]
            g_metric["boredomDeadTimePct"] = round((g_metric["passiveWaitSeconds"] / tot) * 100) if tot > 0 else 0
            ux_metrics[gid] = g_metric

            tv.click("#backLobbyBtn")
            tv.wait_for_selector("#lobbyView:not(.hidden)")
            tv.wait_for_timeout(250)

        for _, ctx_m, _ in phones:
            ctx_m.close()
        ctx_tv.close()
        browser.close()

    out = os.path.join(ROOT, "agent-ux-metrics.json")
    with open(out, "w", encoding="utf-8") as f:
        json.dump(ux_metrics, f, indent=2, ensure_ascii=False)
    print(f"Saved {len(ux_metrics)} game UX/pacing captures to {out}")


if __name__ == "__main__":
    run_capture()
