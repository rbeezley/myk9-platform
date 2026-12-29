#!/usr/bin/env python3
"""Block pick at entry and results. Usage: python3 -I gen3.py <montserrat-latin.woff2> <outdir>"""
import runpy, pathlib
g = runpy.run_path(str(pathlib.Path(__file__).with_name("gen.py")))
page, chip, out = g["page"], g["chip"], g["out"]

EXTRA = """<style>.card{background:#fff;border:1px solid #cfc4ae;border-radius:12px;padding:12px 14px;margin-bottom:10px}
.opt{display:flex;align-items:center;justify-content:space-between;height:48px;border:1px solid #cfc4ae;border-radius:10px;padding:0 14px;margin-top:8px;font-size:16px;font-weight:600}
.opt span{font-size:14px;font-weight:600;color:#4f483e}.opt.on{border:2px solid #a8472d;background:#fdf5ef}.opt.full{border-style:dashed;background:#faf7f2}
.go{height:56px;background:#a8472d;color:#fff;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:18px;font-weight:700}
.off{height:56px;background:#f1efe7;color:#4f483e;border:1px solid #cfc4ae;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:17px;font-weight:700}
.h{font-size:17px;font-weight:700}.line{display:flex;justify-content:space-between;font-size:16px;padding:9px 0;border-bottom:1px solid #f1efe7}
.nums{display:flex;gap:10px;margin-top:10px}.nums div{flex:1;background:#f1efe7;border-radius:10px;padding:8px 12px}.nums b{display:block;font-size:22px}.nums small{font-size:13px;color:#4f483e}
.warn{background:#fef3c7;color:#92400e;border:1px solid #92400e;border-radius:10px;padding:12px 16px;font-weight:600;display:flex;justify-content:space-between;align-items:center;margin-bottom:12px}</style>"""

def phonebar(title, sub):
    return f'<div class="bar" style="padding:0 12px;gap:10px"><div class="back">Back</div><div class="grow"><h1 style="font-size:17px">{title}</h1><div class="sub">{sub}</div></div></div>'

def opt(name, right, cls=""):
    return f'<div class="opt {cls}">{name}<span>{right}</span></div>'

def test(n, a, b, c):
    return f'<div class="card"><div class="h">Saturday, Test {n} · $15</div><div class="sub">Pick one block. One run in this test.</div>{a}{b}{c}</div>'

entry = EXTRA + phonebar("Pick running blocks", "Biscuit · Heartland Fast CAT") + '<div style="padding:12px 14px">' + \
  '<div class="card" style="padding:10px 14px"><div class="h">Height at the withers</div>' + opt('12" to under 18"', "Change", "on") + '</div>' + \
  test(1, opt("Block 1 · 8:00", "12 spots left"), opt("Block 2 · 10:00", "Picked", "on"), opt("Block 3 · 1:00", "Full · join waitlist", "full")) + \
  test(2, opt("Block 1 · 8:00", "14 spots left"), opt("Block 2 · 10:00", "Picked", "on"), opt("Block 3 · 1:00", "6 spots left")) + \
  '<div class="go">Continue · 2 runs, $30</div><div class="sub" style="text-align:center;margin-top:8px">Dogs run when ready within their block. No set time for each dog.</div></div>'
(out/"entry-blocks.html").write_text(page(entry, 390, 844))

def run(label, t, mph, pts):
    return f'<div class="card"><div style="display:flex;justify-content:space-between;align-items:center"><div class="h">{label}</div>{chip("Qualified","green")}</div><div class="nums"><div><b>{t}</b><small>seconds</small></div><div><b>{mph}</b><small>mph</small></div><div><b>{pts}</b><small>points</small></div></div></div>'

mine = EXTRA + phonebar("Biscuit’s results", "Heartland Fast CAT · Feb 13, 2027") + '<div style="padding:12px 14px">' + \
  run("Test 1", "8.14", "25.13", "37.70") + run("Test 2", "8.02", "25.50", "38.25") + \
  '<div class="card"><div class="line" style="border:0;font-weight:700">Points this show<span>75.95</span></div><div class="sub">Handicap 1.5 (12" to under 18"). AKC keeps the official title record.</div></div></div>'
(out/"results-exhibitor.html").write_text(page(mine, 390, 844))

def line(k, v): return f'<div class="line">{k}<b>{v}</b></div>'
sec = EXTRA + f"""<div class="bar"><div class="back">Show Desk</div><div class="grow"><h1>Finish</h1><div class="sub">Heartland Fast CAT · Saturday, Test 1</div></div>{chip("Due to AKC by Sat Feb 20","amber")}{chip("All tablets synced","green")}</div>
<div style="padding:18px 32px"><div class="warn">2 runs have no roll call pass. Settle them before making the AKC file.<div class="back">Open Needs Attention</div></div>
<div style="display:flex;gap:16px"><div class="card" style="flex:1"><div class="h" style="margin-bottom:6px">Secretary’s Report counts</div>
{line("Entries","72")}{line("Qualified","66")}{line("Not qualified","3")}{line("Scratched or excused","2")}{line("Barred at roll call","1")}{line("AKC fee, 72 entries at $4.50","$324.00")}
<div class="sub" style="margin-top:8px">Rosie’s refund is still waiting, so that entry still counts in the fee. It comes off once the full refund is paid.</div></div>
<div class="card" style="flex:1"><div class="h">Send to AKC</div><div class="sub" style="margin:4px 0 14px">Two files, emailed to performanceresults@akc.org by the club.</div>
<div class="off">Results file (66 qualified dogs)</div><div class="sub" style="margin:6px 0 14px;text-align:center">Ready after the 2 runs are settled.</div>
<div class="back" style="justify-content:center;height:56px">Secretary’s Report counts, printable</div>
<div class="back" style="justify-content:center;height:56px;margin-top:10px">Mark as sent to AKC</div></div></div></div>"""
(out/"results-secretary.html").write_text(page(sec, 1180, 700))
