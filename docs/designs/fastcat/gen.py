#!/usr/bin/env python3
"""Fast CAT timer table mockups. Usage: python3 -I gen.py <montserrat-latin.woff2> <outdir>"""
import base64, sys, pathlib
font = base64.b64encode(pathlib.Path(sys.argv[1]).read_bytes()).decode()
out = pathlib.Path(sys.argv[2])

CSS = """
@font-face{font-family:M;src:url(data:font/woff2;base64,%s) format('woff2');font-weight:400 700}
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:M,sans-serif;background:#faf7f2;color:#181411;font-variant-numeric:tabular-nums;overflow:hidden}
.bar{height:64px;background:#fff;border-bottom:1px solid #cfc4ae;display:flex;align-items:center;padding:0 20px;gap:14px}
.back{font-size:15px;font-weight:600;color:#4f483e;border:1px solid #cfc4ae;border-radius:8px;height:44px;display:flex;align-items:center;padding:0 14px;background:#fff}
h1{font-size:19px;font-weight:700;line-height:1.2}
.sub{font-size:14px;color:#4f483e}
.chip{font-size:13px;font-weight:600;border-radius:999px;padding:4px 11px;white-space:nowrap}
.green{background:#dcfce7;color:#166534}.amber{background:#fef3c7;color:#92400e}.red{background:#fee2e2;color:#991b1b}.stone{background:#f1efe7;color:#3a3a36}
.seg{display:flex;background:#f1ede4;border:1px solid #cfc4ae;border-radius:10px;padding:4px;gap:4px}
.seg b,.seg span{font-size:15px;font-weight:600;padding:0 14px;height:40px;display:flex;align-items:center;border-radius:7px;color:#4f483e;white-space:nowrap}
.seg b{background:#fff;color:#181411}
.search{height:48px;background:#fff;border:1px solid #cfc4ae;border-radius:10px;display:flex;align-items:center;padding:0 16px;color:#4f483e;font-size:16px}
.row{background:#fff;border:1px solid #cfc4ae;border-radius:10px;display:flex;align-items:center;gap:14px;padding:0 14px;height:66px;margin-bottom:8px}
.row.sel{border:2px solid #a8472d;background:#fdf5ef}
.row.off{background:#faf7f2;border-style:dashed}
.arm{width:52px;font-size:24px;font-weight:700;text-align:center;flex:none}
.dog{font-size:17px;font-weight:700}.who{font-size:15px;color:#4f483e;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.grow{flex:1;min-width:0}
.edit{height:44px;padding:0 12px;border:1px solid #cfc4ae;border-radius:8px;display:flex;align-items:center;font-size:14px;font-weight:600;flex:none}
.res{text-align:right}.res .t{font-size:19px;font-weight:700}.res .s{font-size:14px;color:#4f483e}
.lab{font-size:12px;font-weight:700;color:#4f483e;letter-spacing:.06em;text-transform:uppercase;margin:12px 2px 8px}
.time{background:#fff;border:2px solid #a8472d;border-radius:12px;height:84px;display:flex;align-items:baseline;justify-content:center;font-size:58px;font-weight:700;line-height:80px}
.time i{font-style:normal;font-size:20px;color:#4f483e;margin-left:10px;font-weight:600}
.hint{font-size:14px;color:#4f483e;text-align:center;margin-top:6px}
.calc{display:flex;gap:10px;margin:10px 0}
.calc div{flex:1;background:#f1efe7;border-radius:10px;padding:8px 14px}
.calc .v{font-size:26px;font-weight:700}.calc .k{font-size:12px;color:#4f483e}
.pad{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.pad div{height:56px;background:#fff;border:1px solid #cfc4ae;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:24px;font-weight:600}
.pad div.sm{font-size:15px;color:#4f483e}
.save{height:60px;background:#a8472d;color:#fff;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:19px;font-weight:700;margin-top:10px}
.alt{display:flex;gap:8px;margin-top:8px}
.alt div{flex:1;height:48px;border:1px solid #cfc4ae;background:#fff;border-radius:10px;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:600}
.link{font-size:14px;font-weight:600;color:#a8472d;text-align:center;margin-top:12px;text-decoration:underline}
.toast{background:#181411;color:#faf7f2;border-radius:12px;padding:0 8px 0 16px;height:56px;display:flex;align-items:center;gap:12px;font-size:15px;font-weight:600}
.toast u{margin-left:auto;text-decoration:none;border:1px solid #4f483e;border-radius:8px;height:44px;display:flex;align-items:center;padding:0 18px}
""" % font

def chip(t, c): return f'<span class="chip {c}">{t}</span>'

def row(arm, dog, who, right, cls=""):
    return f'<div class="row {cls}"><div class="arm">{arm}</div><div class="grow"><div class="dog">{dog}</div><div class="who">{who}</div></div>{right}</div>'

def done(t, mph, pts): return f'<div class="res"><div class="t">{t} s</div><div class="s">{mph} mph · {pts} pts</div></div><div class="edit">Edit</div>' if t else ''

def waiting(narrow=False):
    return (row(14, "Biscuit", "Beagle · Dana Whitcomb", "" if narrow else chip('12" to under 18"','stone'), "sel")
     + row(9, "Juniper", "Whippet · Alice Martin", "" if narrow else chip('18" and up','stone'))
     + row(22, "Pickle", "All-American Dog · Casey Morgan", "" if narrow else chip('Under 12"','stone'))
     + row(31, "Moose", "Labrador Retriever · Dan Okafor", "" if narrow else chip('18" and up','stone'))
     + '<div class="lab" style="color:#92400e">Hold: do not release until checked</div>' + row(17, "Tango", "Border Collie · Eva Torres", chip("Pass unverified",'amber'), "off"))

def ran():
    return (row(5, "Ziggy", "Basenji · Carol Davis", done("9.09","22.50","33.75"))
          + row(27, "Hazel", "Vizsla · Alice Martin", done("7.42","27.57","27.57"))
          + row(11, "Otto", "Dachshund · Dan Okafor", chip("Not qualified",'red') + '<div class="edit">Edit</div>'))

def entry():
    keys = "".join(f"<div>{k}</div>" for k in "123456789") + '<div class="sm">Clear</div><div>0</div><div class="sm">Delete</div>'
    return f"""<div class="entryhead" style="display:flex;align-items:center;gap:14px;margin-bottom:12px">
<div style="font-size:40px;font-weight:700">14</div><div class="grow"><div style="font-size:22px;font-weight:700">Biscuit</div><div class="who">Beagle · Dana Whitcomb</div></div>{chip('12" to under 18"','stone')}</div>
<div class="time">8.14<i>sec</i></div>
<div class="hint">Type 814 for 8.14 seconds</div>
<div class="calc"><div><div class="v">25.13</div><div class="k">miles per hour</div></div><div><div class="v">37.70</div><div class="k">points (mph x 1.5)</div></div></div>
<div class="pad">{keys}</div>
<div class="save">Save 8.14 for #14 Biscuit</div>
<div class="alt"><div>Other result</div></div>
<div class="link">Timer missed? Enter two stopwatch times</div>"""

PHONE = '.res .s{display:none}.entryhead .who{white-space:normal}'

def page(body, w, h):
    return f'<!doctype html><meta charset="utf-8"><style>{CSS}{PHONE if w < 600 else ""}html,body{{width:{w}px;height:{h}px}}</style>{body}'

tablet = f"""<div class="bar"><div class="back">Show Desk</div><div class="grow"><h1>Timer table</h1><div class="sub">Heartland Fast CAT · Saturday, Test 1</div></div>
<div class="seg"><span>Block 1</span><b>Block 2 · 10:00</b><span>Block 3</span></div>{chip("Offline · 7 waiting to sync","amber")}</div>
<div style="display:flex;height:756px">
<div style="flex:1;padding:16px 20px;overflow:hidden">
<div style="display:flex;gap:12px;align-items:center;margin-bottom:6px"><div class="search" style="flex:1">Type an armband or dog name</div><div style="font-size:15px"><b style="font-size:20px">7</b> of 24 run</div></div>
<div class="lab">Waiting to run · 17</div>{waiting()}
<div class="lab">Run · newest first</div>{ran()}</div>
<div style="width:440px;background:#fff;border-left:1px solid #cfc4ae;padding:16px 20px">{entry()}</div></div>"""

def phonebar(title, sub, back="Back"):
    return f'<div class="bar" style="padding:0 12px;gap:10px"><div class="back">{back}</div><div class="grow"><h1 style="font-size:17px">{title}</h1><div class="sub">{sub}</div></div></div>'

phone_list = phonebar("Timer table","Test 1 · Block 2 · 8 run, 16 waiting") + f"""<div style="padding:12px 14px">
<div class="toast" style="margin-bottom:10px">Saved: 14 Biscuit, 8.14 s<u>Undo</u></div>
<div style="margin-bottom:10px">{chip("Offline · 8 waiting to sync","amber")}</div><div class="search">Type an armband or dog name</div>
<div class="lab">Waiting to run · 16</div>{waiting(True).split('<div class="row ',2)[0]}{''.join('<div class="row '+p for p in waiting(True).split('<div class="row ')[2:])}
<div class="lab">Run · newest first</div>{row(14,"Biscuit","Beagle",done("8.14","25.13","37.70"))}{ran()}</div>"""

top = entry().split('<div class="pad">')[0]
rest = '<div class="alt" style="margin-top:0"><div>Other result</div></div><div class="link" style="margin-top:8px">Timer missed? Enter two stopwatch times</div>'
def key(d, l=""): return f'<div style="height:50px;background:#fff;border-radius:6px;box-shadow:0 1px 0 #898c92;display:flex;flex-direction:column;align-items:center;justify-content:center;font-size:25px;line-height:25px">{d}<small style="font-size:10px;letter-spacing:2px;line-height:11px">{l}</small></div>'
native = "".join(key(d, l) for d, l in zip("123456789", ["", "ABC", "DEF", "GHI", "JKL", "MNO", "PQRS", "TUV", "WXYZ"])) + "<div></div>" + key("0") + '<div style="display:flex;align-items:center;justify-content:center;font-size:15px;color:#181411">delete</div>'
phone_entry = phonebar("Enter time","Test 1 · Block 2") + f'<div style="padding:12px 14px">{top}{rest}</div><div style="position:absolute;left:0;bottom:0;width:390px;background:#d1d4da"><div style="background:#faf7f2;padding:0 14px 10px;border-bottom:1px solid #cfc4ae"><div class="save" style="margin-top:0">Save 8.14 for #14 Biscuit</div></div><div style="display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:8px 6px 26px;font-family:system-ui,sans-serif">{native}</div></div>'

(out/"tablet.html").write_text(page(tablet,1180,820))
(out/"phone-list.html").write_text(page(phone_list,390,844))
(out/"phone-entry.html").write_text(page(phone_entry,390,844))
