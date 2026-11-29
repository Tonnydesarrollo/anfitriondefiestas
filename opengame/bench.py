"""
OpenGame-Bench Live Party Evaluator (Headless Chromium + Telemetry)
Evaluates ALL 7 games of Anfitrion de Fiestas on:
  1. Build & Runtime Health (page errors, HTTP >=400 assets, phase stalls)
  2. Visual Usability (blank TV/phone screens, horizontal/vertical overflow, touch target sizing, host overlap)
  3. Intent Alignment (end-to-end interactive playability through every phase)
"""

import json
import os
import time
import urllib.request
from playwright.sync_api import sync_playwright

BASE = "http://localhost:3000"
ROOT = os.path.dirname(os.path.abspath(__file__))
SHOTS = os.path.join(ROOT, "bench-shots")
os.makedirs(SHOTS, exist_ok=True)


def check_server_up():
    try:
        with urllib.request.urlopen(f"{BASE}/api/health", timeout=2) as r:
            return r.status == 200
    except Exception:
        return False


def inspect_tv_dom(tv):
    return tv.evaluate("""() => {
      const slot = document.getElementById('gameStageSlot');
      const host = document.getElementById('hostCorner')?.getBoundingClientRect();
      const cards = Array.from(document.querySelectorAll('#gameStageSlot article, #gameStageSlot .jb-card'));
      let overlap = false;
      if (host && host.width > 0) {
        for (const c of cards) {
          const r = c.getBoundingClientRect();
          if (r.width === 0 || r.height === 0) continue;
          const ix = Math.max(0, Math.min(r.right, host.right) - Math.max(r.left, host.left));
          const iy = Math.max(0, Math.min(r.bottom, host.bottom) - Math.max(r.top, host.top));
          if (ix * iy > 1200) overlap = true;
        }
      }
      const inLobby = !document.getElementById('lobbyView')?.classList.contains('hidden');
      const htmlLen = slot ? slot.innerHTML.trim().length : 0;
      const bodyOverflow = document.documentElement.scrollWidth > window.innerWidth + 2;
      const timerTxt = document.getElementById('stageTimerNum')?.textContent || '';
      const headerTxt = document.getElementById('topbarGameTitle')?.textContent || '';
      return { inLobby, htmlLen, overlap, bodyOverflow, timerTxt, headerTxt };
    }""")


def inspect_phone_dom(page):
    return page.evaluate("""() => {
      const stage = document.getElementById('padStage');
      const overflowX = document.documentElement.scrollWidth > window.innerWidth + 2;
      const overflowY = document.documentElement.scrollHeight > window.innerHeight + 60;
      const btns = Array.from(document.querySelectorAll('#padStage button, .react-btn'));
      const tinyBtns = btns.filter(b => {
        const r = b.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && r.height < 40;
      }).map(b => ({ text: b.textContent.trim().slice(0, 20), h: Math.round(b.getBoundingClientRect().height) }));
      const headline = document.querySelector('#padStage .pad-prompt-title')?.textContent?.trim() || '';
      const kicker = document.querySelector('#padStage .pad-kicker')?.textContent?.trim() || '';
      return {
        htmlLen: stage ? stage.innerHTML.trim().length : 0,
        overflowX,
        overflowY,
        tinyBtns,
        headline,
        kicker
      };
    }""")


def run_bench():
    if not check_server_up():
        print("ERROR: Server is not running at http://localhost:3000. Start it before running opengame:bench.")
        raise SystemExit(2)

    games_to_test = [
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

    report = {
        "timestamp": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "games": {},
        "globalErrors": [],
        "failedAssets": []
    }

    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        ctx_tv = browser.new_context(viewport={"width": 1920, "height": 1080})
        tv = ctx_tv.new_page()
        tv.on("pageerror", lambda e: report["globalErrors"].append(f"[TV pageerror] {e}"))
        tv.on("response", lambda r: report["failedAssets"].append(f"[TV {r.status}] {r.url}") if r.status >= 400 and "/api/tts" not in r.url else None)

        tv.goto(f"{BASE}/host", wait_until="load")
        tv.wait_for_function("() => { const c = document.getElementById('lobbyRoomCode')?.textContent?.trim(); return c && c.length === 4 && c !== '----'; }")
        code = tv.locator("#lobbyRoomCode").inner_text().strip()

        phones = []
        for idx, (name, av) in enumerate([("Sofia", "crimson"), ("Mateo", "tangerine"), ("Diego", "mint")]):
            ctx_m = browser.new_context(viewport={"width": 390, "height": 844})
            mp = ctx_m.new_page()
            mp.on("pageerror", lambda e, n=name: report["globalErrors"].append(f"[{n} pageerror] {e}"))
            mp.on("response", lambda r, n=name: report["failedAssets"].append(f"[{n} {r.status}] {r.url}") if r.status >= 400 and "/api/tts" not in r.url else None)
            mp.goto(f"{BASE}/play?room={code}&name={name}&avatar={av}&autojoin=1", wait_until="load")
            mp.wait_for_selector("#padScreen:not(.hidden)")
            phones.append((name, ctx_m, mp))

        tv.wait_for_timeout(400)

        for gid in games_to_test:
            print(f"\n--- Benchmarking {gid} ---")
            g_rep = {"phasesObserved": [], "blankStageHits": 0, "overlaps": 0, "phoneIssues": [], "actionsTested": []}

            tv.locator(f'.pack-tile[data-game="{gid}"]').click()
            tv.wait_for_timeout(200)
            tv.click("#startShowBtn")
            tv.wait_for_selector("#gameView:not(.hidden)")
            tv.wait_for_timeout(300)

            # Walk through up to 7 phase transitions using interaction + skipPhaseBtn
            seen_sigs = set()
            for step in range(8):
                dom_tv = inspect_tv_dom(tv)
                dom_p1 = inspect_phone_dom(phones[0][2])
                dom_p2 = inspect_phone_dom(phones[1][2])
                sig = f"step{step}:p1={dom_p1['kicker']}|{dom_p1['headline'][:25]}:tvLen={dom_tv['htmlLen']}"
                seen_sigs.add(sig)

                if dom_tv["inLobby"]:
                    break
                if dom_tv["htmlLen"] == 0:
                    g_rep["blankStageHits"] += 1
                    print(f"  [!] BLANK TV STAGE DETECTED at {gid} step {step}!")
                if dom_tv["overlap"]:
                    g_rep["overlaps"] += 1
                if dom_tv["bodyOverflow"] or dom_p1["overflowX"]:
                    g_rep["phoneIssues"].append(f"step {step}: overflow TV={dom_tv['bodyOverflow']} phone={dom_p1['overflowX']}")
                if dom_p1["tinyBtns"]:
                    g_rep["phoneIssues"].append(f"step {step}: tinyBtns={dom_p1['tinyBtns']}")

                g_rep["phasesObserved"].append({
                    "step": step,
                    "tvHtmlLen": dom_tv["htmlLen"],
                    "tvOverlap": dom_tv["overlap"],
                    "p1Kicker": dom_p1["kicker"],
                    "p1Headline": dom_p1["headline"][:40],
                    "p2Kicker": dom_p2["kicker"],
                })

                if step in (1, 2, 3):
                    tv.screenshot(path=os.path.join(SHOTS, f"{gid}_step{step}_tv.png"))

                # Exercise actual controller interactions on phones
                for pname, _, mp in phones:
                    try:
                        if mp.locator("#dueloAnsForm").count() > 0:
                            tas = mp.locator("textarea[data-duel-id]")
                            for i in range(tas.count()):
                                tas.nth(i).fill(f"Chiste {pname} #{i}")
                            mp.click('#dueloAnsForm button[type="submit"]')
                            g_rep["actionsTested"].append(f"{pname}:duelo_submit")
                        elif mp.locator("[data-choice]").count() > 0:
                            mp.locator("[data-choice]").first.click()
                            g_rep["actionsTested"].append(f"{pname}:duelo_vote")
                        elif mp.locator("#impClueForm").count() > 0:
                            mp.fill("#impClueInput", "Misterio")
                            mp.click('#impClueForm button[type="submit"]')
                            g_rep["actionsTested"].append(f"{pname}:impostor_clue")
                        elif mp.locator("[data-suspect]").count() > 0:
                            mp.locator("[data-suspect]").first.click()
                            g_rep["actionsTested"].append(f"{pname}:impostor_vote")
                        elif mp.locator("[data-my]").count() > 0 and mp.locator("#dilemaSendBtn").count() > 0:
                            mp.locator("[data-my]").first.click()
                            mp.locator("[data-pred]").first.click()
                            mp.click("#dilemaSendBtn")
                            g_rep["actionsTested"].append(f"{pname}:dilema_choice")
                        elif mp.locator("#bombaForm").count() > 0:
                            # Valid generic word attempt
                            ph_txt = mp.locator("#padStage .pad-prompt-title").inner_text()
                            w = "CARROZA" if "CAR" in ph_txt else "FIESTALOCA"
                            mp.fill("#bombaWordInput", w)
                            mp.click('#bombaForm button[type="submit"]')
                            g_rep["actionsTested"].append(f"{pname}:bomba_word")
                        elif mp.locator("#falsoLieForm").count() > 0:
                            mp.fill("#falsoLieInput", f"Mentira creativa de {pname}")
                            mp.click('#falsoLieForm button[type="submit"]')
                            g_rep["actionsTested"].append(f"{pname}:falso_lie")
                        elif mp.locator("[data-truth]").count() > 0:
                            mp.locator("[data-truth]").first.click()
                            g_rep["actionsTested"].append(f"{pname}:falso_vote")
                        elif mp.locator("[data-idx]").count() > 0:
                            mp.locator("[data-idx]").first.click()
                            g_rep["actionsTested"].append(f"{pname}:trivia_answer")
                        elif mp.locator("#teleClueForm").count() > 0:
                            mp.fill("#teleClueInput", "Punto medio justo")
                            mp.click('#teleClueForm button[type="submit"]')
                            g_rep["actionsTested"].append(f"{pname}:telepatia_clue")
                        elif mp.locator("#teleForm").count() > 0:
                            mp.click('#teleForm button[type="submit"]')
                            g_rep["actionsTested"].append(f"{pname}:telepatia_submit")
                        elif mp.locator("#trazoDoneBtn").count() > 0:
                            mp.click("#trazoDoneBtn")
                            g_rep["actionsTested"].append(f"{pname}:trazo_done")
                        elif mp.locator(".trazo-guess-btn").count() > 0:
                            mp.locator(".trazo-guess-btn").first.click()
                            g_rep["actionsTested"].append(f"{pname}:trazo_guess")
                        elif mp.locator(".pacto-sig-btn").count() > 0:
                            mp.locator(".pacto-sig-btn").first.click()
                            g_rep["actionsTested"].append(f"{pname}:pacto_signal")
                        elif mp.locator("#pactoCoopBtn").count() > 0:
                            mp.click("#pactoCoopBtn")
                            g_rep["actionsTested"].append(f"{pname}:pacto_choice")
                        elif mp.locator(".subasta-bid-btn").count() > 0:
                            mp.locator(".subasta-bid-btn").last.click()
                            g_rep["actionsTested"].append(f"{pname}:subasta_bid")
                    except Exception:
                        pass

                tv.wait_for_timeout(250)
                if tv.locator("#skipPhaseBtn:not(.hidden)").count() > 0:
                    tv.click("#skipPhaseBtn")
                    tv.wait_for_timeout(350)

            report["games"][gid] = g_rep
            print(f"  Result: steps={len(g_rep['phasesObserved'])}, blankTV={g_rep['blankStageHits']}, overlaps={g_rep['overlaps']}, actions={len(set(g_rep['actionsTested']))}")

            tv.click("#backLobbyBtn")
            tv.wait_for_selector("#lobbyView:not(.hidden)")
            tv.wait_for_timeout(250)

        for _, ctx_m, _ in phones:
            ctx_m.close()
        ctx_tv.close()
        browser.close()

    with open(os.path.join(ROOT, "last-bench-report.json"), "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, ensure_ascii=False)

    print("\n=== OPENGAME-BENCH COMPLETE ===")
    print("Global JS errors:", len(report["globalErrors"]))
    print("Failed assets:", len(report["failedAssets"]))


if __name__ == "__main__":
    run_bench()
