#!/usr/bin/env python3
"""Roll call, timer warning and fix list. Usage: python3 -I gen2.py <montserrat-latin.woff2> <outdir>"""
import runpy, sys, pathlib
g = runpy.run_path(str(pathlib.Path(__file__).with_name("gen.py")))
page, chip, row, out, entry, waiting, ran = (g[k] for k in ("page","chip","row","out","entry","waiting","ran"))

EXTRA = """<style>.big{height:64px;border-radius:12px;display:flex;align-items:center;justify-content:center;font-size:19px;font-weight:700;border:1px solid #cfc4ae;background:#fff;margin-top:10px}
.big.go{background:#a8472d;color:#fff;border:0}
.opts{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.opts div{height:56px;border:1px solid #cfc4ae;border-radius:10px;background:#fff;display:flex;align-items:center;justify-content:center;font-size:15px;font-weight:600;text-align:center}
.opts div.on{border:2px solid #a8472d;background:#fdf5ef}
.note{font-size:14px;color:#4f483e;margin-top:8px;text-align:center}
.warn{background:#fef3c7;color:#92400e;border:1px solid #92400e;border-radius:10px;padding:10px 14px;font-size:15px;font-weight:600;margin-bottom:10px;line-height:1.35}
.btn{height:44px;padding:0 16px;border:1px solid #cfc4ae;border-radius:8px;display:flex;align-items:center;font-size:15px;font-weight:600;background:#fff;flex:none}
.btn.go{background:#a8472d;color:#fff;border:0}</style>"""

def head(title, sub, right):
    return f'<div class="bar"><div class="back">Show Desk</div><div class="grow"><h1>{title}</h1><div class="sub">{sub}</div></div>{right}</div>'

def who(arm, dog, line):
    return f'<div class="entryhead" style="display:flex;align-items:center;gap:14px;margin-bottom:6px"><div style="font-size:40px;font-weight:700">{arm}</div><div class="grow"><div style="font-size:22px;font-weight:700">{dog}</div><div class="who">{line}</div></div></div>'

check = who(9,"Juniper","Whippet · Alice Martin · AKC HP612345") + """
<div class="lab">Height at the withers</div><div class="opts"><div>Under 12"</div><div>12" to under 18"</div><div class="on">18" and up</div></div>
<div class="note">Entered as 18" and up. Tap another if it measures differently.</div>
<div class="lab" style="margin-top:22px">Health check, for this run: not checked yet</div>
<div class="big go">Confirm fit to run: #9 Juniper</div>
<div class="big">Lame or unfit</div><div class="big">In season</div>
<div class="note">Either one asks you to confirm, then takes Juniper off the run list and asks the secretary to approve a full refund.</div>"""

def rc_rows(n=False):
    c = lambda t,col: chip(t,col)
    return (row(9,"Juniper","Whippet · Alice Martin", c("To check","stone"), "sel")
      + row(22,"Pickle","All-American Dog · Casey Morgan", c("Needs measuring","amber"))
      + row(31,"Moose","Labrador Retriever · Dan Okafor", c("To check","stone"))
      + row(17,"Tango","Border Collie · Eva Torres", c("To check","stone"))
      + '<div class="lab">Checked</div>'
      + row(14,"Biscuit","Beagle · Dana Whitcomb", c("Passed","green"))
      + row(5,"Ziggy","Basenji · Carol Davis", c("Passed","green"))
      + row(40,"Rosie","Boxer · Casey Morgan", c("In season","red")))

blocks = '<div class="seg"><span>Block 1</span><b>Block 2 · 10:00</b><span>Block 3</span></div>'
rc = EXTRA + head("Roll call","Heartland Fast CAT · Saturday, Test 1", blocks + chip("Saved","green")) + f"""<div style="display:flex;height:756px">
<div style="flex:1;padding:16px 20px;overflow:hidden"><div style="display:flex;gap:12px;align-items:center;margin-bottom:6px"><div class="search" style="flex:1">Type an armband or dog name</div><div style="font-size:15px"><b style="font-size:20px">11</b> of 24 checked</div></div>
<div class="lab">To check · 13</div>{rc_rows()}</div>
<div style="width:440px;background:#fff;border-left:1px solid #cfc4ae;padding:16px 20px">{check}</div></div>"""
(out/"rollcall.html").write_text(page(rc,1180,820))

phone = EXTRA + '<div class="bar" style="padding:0 12px;gap:10px"><div class="back">Back</div><div class="grow"><h1 style="font-size:17px">Roll call</h1><div class="sub">Test 1 · Block 2</div></div></div>' + f'<div style="padding:14px">{check}</div>'
(out/"rollcall-phone.html").write_text(page(phone,390,844))

tail = EXTRA + '<style>.pad div{height:48px}.time{height:76px;line-height:72px;font-size:50px}.save{height:56px}</style>'
warn_entry = entry()
for a,b in (('Save 8.14 for #14 Biscuit','Save 9.86 for #17 Tango and flag it'),('>14</div>','>17</div>'),('Biscuit</div>','Tango</div>'),('Beagle · Dana Whitcomb','Border Collie · Eva Torres'),(chip('12" to under 18"','stone'),chip('18" and up','stone')),
            ('<div class="time">8.14','<div class="warn">No roll call pass for Tango on this tablet. You can still save the time. The secretary will see it flagged.</div><div class="time">9.86'),
            ('25.13','20.74'),('37.70','20.74'),('mph x 1.5','mph x 1.0'),('Type 814 for 8.14 seconds','Type 986 for 9.86 seconds')):
    assert a in warn_entry, a
    warn_entry = warn_entry.replace(a,b)
lst = waiting().replace('row sel','row').replace('row off','row sel')
tw = tail + head("Timer table","Heartland Fast CAT · Saturday, Test 1", blocks + chip("Offline · 7 waiting to sync","amber")) + f"""<div style="display:flex;height:756px">
<div style="flex:1;padding:16px 20px;overflow:hidden"><div style="display:flex;gap:12px;align-items:center;margin-bottom:6px"><div class="search" style="flex:1">Type an armband or dog name</div><div style="font-size:15px"><b style="font-size:20px">7</b> of 24 run</div></div>
<div class="lab">Waiting to run · 17</div>{lst}<div class="lab">Run · newest first</div>{ran()}</div>
<div style="width:440px;background:#fff;border-left:1px solid #cfc4ae;padding:14px 20px">{warn_entry}</div></div>"""
(out/"timer-warning.html").write_text(page(tw,1180,820))

def fix(arm, dog, line, extra):
    return f'<div class="row" style="height:auto;padding:14px"><div class="arm">{arm}</div><div class="grow"><div class="dog">{dog}</div><div class="who">{line}</div><div class="who">{extra}</div></div><div class="btn">Record who checked it</div><div class="btn">Send with a note</div><div class="btn">Leave out</div></div>'
fl = EXTRA + head("Needs Attention","Heartland Fast CAT", chip("2 to fix before AKC results","amber")) + f"""<div style="padding:22px 40px">
<h1 style="margin-bottom:4px">Ran without a roll call pass</h1><div class="sub" style="margin-bottom:16px">Ask the inspection committee whether each dog was checked before it ran. If nobody checked it, send the run to AKC with a note saying so, or leave it out.</div>
{fix(17,"Tango","Border Collie · Eva Torres · Test 1, Block 2","Ran 9.86 s, saved at the timer table 10:24 AM")}
{fix(36,"Scout","Australian Shepherd · Dana Whitcomb · Test 1, Block 1","Ran 8.02 s, saved at the timer table 9:12 AM")}
<div class="lab" style="margin-top:28px">Refunds waiting for your approval · 1</div>
<div class="row" style="height:auto;padding:14px"><div class="arm">40</div><div class="grow"><div class="dog">Rosie</div><div class="who">Boxer · Casey Morgan · In season at roll call, did not run</div></div><div class="btn">Review refund</div></div></div>"""
(out/"fix-list.html").write_text(page(fl,1180,620))
