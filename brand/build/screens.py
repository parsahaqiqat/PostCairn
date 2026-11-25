"""The redesigned PostCairn screens, built from ui/postcairn.css on tokens/theme.css, shown in a browser window.
    python screens.py -> screens/html/*.html, build/jobs/screens.json      then node capture.mjs build/jobs/screens.json
"""
from __future__ import annotations

import json
import re

from contours import contour_svg
from icons import ICONS
from logo import stone
from logo_files import symbol, symbol_box, word_shape
from outline import shape_d
from pc import ROOT, n, write

W, H = 1440, 900


def ic(name, cls="i"):
    return (f'<svg class="{cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" '
            f'stroke-linejoin="round" aria-hidden="true">{ICONS[name][1]}</svg>')


def sym(px, mode="color", small=False):
    vb = symbol_box(1024, small)
    return f'<svg viewBox="{" ".join(n(v) for v in vb)}" width="{px}" height="{px}" aria-hidden="true">{symbol(1024, mode, small)}</svg>'


_WORD = None


def wordmark(color):
    global _WORD
    if _WORD is None:
        g, wd = word_shape()
        _WORD = (shape_d(g), g.bounds)
    d, b = _WORD
    return f'<svg viewBox="{n(b[0] - 10)} {n(-290)} {n(b[2] - b[0] + 20)} 400" aria-label="PostCairn"><path d="{d}" fill="{color}" fill-rule="evenodd"/></svg>'


TINTS = ["#8E9296", "#565B63", "#7C8C88", "#8B7F75", "#6E7686", "#9A8E7E"]


def avatar(initial, seed, size=38):
    st = stone(50, 50, 46, 38, seed, m=9, jitter=.16, samples=6)
    return (f'<span class="av" style="width:{size}px;height:{size}px"><svg viewBox="0 0 100 100"><path d="{shape_d(st)}" fill="{TINTS[seed % len(TINTS)]}"/></svg>'
            f'<span>{initial}</span></span>')


def stone_mark(state, seed):
    """A step's stone on the trail: placed (solid), next (solid with the blaze), or still to come (dashed outline)."""
    st = shape_d(stone(20, 13, 18, 11, seed, m=9, jitter=.14, samples=6))
    if state == "todo":
        return f'<svg viewBox="0 0 40 26"><path d="{st}" fill="none" stroke="var(--pc-color-border-default)" stroke-width="1.6" stroke-dasharray="3 3"/></svg>'
    fill = "var(--color-stone)" if seed % 2 else "var(--color-stone-dark)"
    blaze = '<rect x="22" y="0" width="6" height="26" fill="var(--color-accent)" transform="rotate(-6 20 13)" clip-path="url(#c%d)"/>' % seed if state == "next" else ""
    return (f'<svg viewBox="0 0 40 26"><defs><clipPath id="c{seed}"><path d="{st}"/></clipPath></defs><path d="{st}" fill="{fill}"/>{blaze}</svg>')


# ---------------------------------------------------------------- frame

def browser(name, body, theme="light", title="Inbox", url="mail.example.ir", w=W, h=H, overlay=""):
    fav = sym(16, "dark" if theme == "dark" else "color", small=True)
    chrome_bg = "#DEE1E6" if theme == "light" else "#1F2023"
    tab_bg = "#FFFFFF" if theme == "light" else "#35363A"
    txt = "#202124" if theme == "light" else "#E8EAED"
    html = (f'<div class="win" style="width:{w}px;height:{h}px;display:grid;grid-template-rows:42px 40px minmax(0,1fr);border-radius:10px;overflow:hidden;'
            f'box-shadow:0 0 0 1px rgba(0,0,0,.2),0 30px 70px -30px rgba(0,0,0,.55);font-family:system-ui,Segoe UI,sans-serif">'
            f'<div style="background:{chrome_bg};display:flex;align-items:flex-end;padding:0 10px;gap:8px"><span style="display:flex;gap:7px;align-self:center;margin-right:8px">'
            f'<i style="width:12px;height:12px;border-radius:50%;background:#FF5F57"></i><i style="width:12px;height:12px;border-radius:50%;background:#FEBC2E"></i><i style="width:12px;height:12px;border-radius:50%;background:#28C840"></i></span>'
            f'<span style="display:flex;align-items:center;gap:8px;height:34px;padding:0 14px;background:{tab_bg};border-radius:9px 9px 0 0;color:{txt};font-size:12.5px;min-width:220px">{fav}<span>{title} — PostCairn</span></span></div>'
            f'<div style="background:{tab_bg};display:flex;align-items:center;padding:0 12px;border-bottom:1px solid rgba(0,0,0,.1)"><span style="flex:1;height:28px;border-radius:14px;background:{chrome_bg};display:flex;align-items:center;gap:8px;padding:0 14px;color:{txt};font-size:13px;opacity:.9">'
            f'<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5"/></svg>{url}</span></div>'
            f'<div style="position:relative;min-height:0;display:grid">{body}{overlay}</div></div>')
    return dict(name=name, theme=theme, w=w, h=h, html=html)


def rail(active="mail", theme="light"):
    items = [("mail", "Mail"), ("customers", "Contacts"), ("shield", "Administration")]
    links = "".join(f'<span class="it{" on" if k == active else ""}" title="{t}">{ic(k)}</span>' for k, t in items)
    return (f'<nav class="rail"><span class="mark">{sym(36, "dark")}</span>{links}<span class="grow"></span>'
            f'<span class="it{" on" if active == "settings" else ""}" title="Settings">{ic("settings")}</span><span class="it" title="Sign out">{ic("logout")}</span></nav>')


FOLDERS = [("inbox", "Inbox", "4"), ("drafts", "Drafts", "1"), ("send", "Sent", ""), ("archive", "Archive", ""), ("junk", "Junk", ""), ("delete", "Trash", "")]


def folders(active="Inbox", theme="light"):
    ink = "#16171B" if theme == "light" else "#F1F1F3"
    fl = "".join(f'<span class="fd{" on" if t == active else ""}">{ic(i)}<span>{t}</span>{f"<span class=n>{c}</span>" if c else ""}</span>' for i, t, c in FOLDERS)
    custom = "".join(f'<span class="fd{" on" if t == active else ""}">{ic("folder")}<span>{t}</span>{f"<span class=n>{c}</span>" if c else ""}</span>' for t, c in (("Releases", ""), ("Finance", "2")))
    return (f'<aside class="folders"><span class="wordmark">{wordmark(ink)}</span><span class="compose">{ic("compose")}Compose</span>{fl}'
            f'<span class="fd">{ic("star")}<span>Starred</span></span><span class="fd-label">Folders</span>{custom}'
            f'<span class="fd muted">{ic("folder-add")}<span>New folder</span></span>'
            f'<div class="me">{avatar("N", 4, 32)}<div><b>Nima Ahmadi</b><span>nima@example.ir</span></div></div></aside>')


MSGS = [
    ("ل", 1, "لیلا رضایی", "برنامه جلسه هفته آینده", "زمان جلسه هفته آینده مشخص شد. لطفاً اگر پیشنهادی برای دستور جلسه داری…", "10:42", True, True, True),
    ("S", 2, "Sara Karimi", "Re: DKIM key rotation", "Rotated the selector on mail2. Can you check the DNS page before…", "09:51", True, False, False),
    ("N", 3, "Nima Ahmadi", "Release notes for 2.4", "I've pulled together the release notes for next week. Could you…", "09:15", True, False, True),
    ("م", 5, "مهدی صالحی", "گزارش پشتیبان‌گیری", "پشتیبان‌گیری دیشب با موفقیت انجام شد و نسخه‌ی…", "Yesterday", True, True, False),
    ("B", 6, "Billing", "Invoice 1405-118 is ready", "Your invoice for November is attached as a PDF.", "Yesterday", False, False, True),
    ("G", 7, "GitHub", "Deploy succeeded on main", "postcairn-web deployed to production in 2 min 14 s.", "21 Nov", False, False, False),
    ("A", 8, "Arash Mohammadi", "Welcome aboard", "Glad to have you on the team. Here's what the first week looks like…", "20 Nov", False, False, False),
]


def msg_list(title="Inbox", count="4 unread", sel=0, rows=MSGS, empty=None):
    out = []
    for i, (ini, seed, who, subj, snip, when, unread, fa, att) in enumerate(rows):
        d = ' dir="rtl"' if fa else ' dir="ltr"'
        cls = "row" + (" unread" if unread else "") + (" sel" if i == sel else "")
        out.append(f'<div class="{cls}">{avatar(ini, seed)}<div class="r1"><span class="who"{d}>{who}</span><span class="when">{when}</span></div>'
                   f'<div class="subj"{d}>{subj}</div><div class="snip"{d}>{snip}</div>'
                   + (f'<div class="meta">{ic("attach", "i sm")}1 attachment</div>' if att else "") + "</div>")
    body = "".join(out) if not empty else empty
    return (f'<section class="list"><div class="list-head"><h1>{title}<small>{count}</small></h1><span class="btn icon" title="Sort">{ic("sort")}</span></div>'
            f'<div class="search">{ic("search")}<span>Search mail</span><kbd>/</kbd></div>'
            f'<div class="tabs"><span class="on">All</span><span>Unread</span><span>Attachments</span></div>{body}</section>')


def reader():
    return (f'<section class="reader"><div class="bar"><span class="btn">{ic("archive")}Archive</span><span class="btn">{ic("delete")}Trash</span>'
            f'<span class="btn">{ic("junk")}Junk</span><span class="sep"></span><span class="btn icon" title="Mark as unread">{ic("mail-open")}</span>'
            f'<span class="btn icon" title="Star">{ic("star")}</span><span class="btn">{ic("folder")}Move to…</span><span class="grow"></span>'
            f'<span class="muted" style="font-size:13px">1 of 7</span><span class="btn icon">{ic("chevron-left")}</span><span class="btn icon">{ic("chevron-right")}</span></div>'
            f'<div class="msg"><div style="display:flex;gap:8px;margin-bottom:10px"><span class="chip">{ic("inbox", "i sm")}Inbox</span></div>'
            f'<h2 dir="rtl">برنامه جلسه هفته آینده</h2>'
            f'<div class="from">{avatar("ل", 1, 42)}<div><b dir="rtl">لیلا رضایی</b><span class="addr">leila@example.ir · to you and Sara Karimi</span></div><span class="when">Today, 10:42</span></div>'
            f'<div class="body" dir="rtl"><p>سلام نیما،</p><p>زمان جلسه هفته آینده مشخص شد: سه‌شنبه ساعت ۱۰ در اتاق جلسات طبقه دوم. لطفاً اگر پیشنهادی برای دستور جلسه داری، تا چهارشنبه برایم بفرست.</p>'
            f'<p>گزارش ماه قبل را هم پیوست کردم. بخش پشتیبان‌گیری را سارا به‌روز کرده است.</p><p>ممنون،<br>لیلا</p></div>'
            f'<div class="att"><span class="ft">PDF</span><span><b>November report.pdf</b><small>1.2 MB</small></span><span class="btn icon">{ic("download")}</span></div>'
            f'<div style="display:flex;gap:8px"><span class="btn line">{ic("reply")}Reply</span><span class="btn line">{ic("reply-all")}Reply all</span><span class="btn line">{ic("forward")}Forward</span></div>'
            f'</div></section>')


def inbox(theme="light"):
    body = f'<div class="pc-app">{rail("mail", theme)}{folders("Inbox", theme)}{msg_list()}{reader()}</div>'
    return browser(f"inbox-{theme}", body, theme)


def compose():
    comp = (f'<div class="composer"><div class="ch"><span>Re: برنامه جلسه هفته آینده</span><span class="grow"></span><span class="btn icon" style="color:inherit">{ic("chevron-down")}</span><span class="btn icon" style="color:inherit">{ic("close")}</span></div>'
            f'<div class="ln"><label>To</label><span class="recip">{avatar("ل", 1, 22)}<span dir="rtl">لیلا رضایی</span>{ic("close", "i sm")}</span>'
            f'<span class="recip">{avatar("S", 2, 22)}Sara Karimi{ic("close", "i sm")}</span><span class="muted" style="margin-inline-start:auto;font-size:13px">Cc  Bcc</span></div>'
            f'<div class="ln"><label>Subject</label><span dir="rtl">پاسخ: برنامه جلسه هفته آینده</span></div>'
            f'<div class="fmt"><span class="seg"><span>Auto</span><span>{ic("ltr", "i sm")}LTR</span><span class="on">{ic("rtl", "i sm")}RTL</span></span>'
            f'<span class="seg"><span>{ic("align-left", "i sm")}</span><span class="on">{ic("align-right", "i sm")}</span></span>'
            f'<span class="btn line" style="height:36px">{ic("font", "i sm")}Vazirmatn{ic("chevron-down", "i sm")}</span></div>'
            f'<div class="text" dir="rtl"><p>سلام لیلا،</p><p>ممنون. سه‌شنبه برای من مناسب است. پیشنهاد می‌کنم بخش پشتیبان‌گیری را اول جلسه بگذاریم تا سارا بتواند زودتر برود.</p><p>نیما</p>'
            f'<p class="muted" style="font-size:13.5px;border-top:1px solid var(--pc-color-border-default);padding-top:10px">Nima Ahmadi · Infrastructure<br><span dir="rtl">نیما احمدی · زیرساخت</span></p></div>'
            f'<div class="cf"><span class="btn blaze lg">{ic("send")}Send</span><span class="btn line">Save draft</span><span class="btn icon" title="Attach">{ic("attach")}</span>'
            f'<span class="btn icon" title="Insert image">{ic("image")}</span><span class="btn icon" title="Templates">{ic("template")}</span><span style="flex:1"></span>'
            f'<span class="muted" style="font-size:12.5px">Draft saved 10:51</span><span class="btn icon" title="Discard draft">{ic("delete")}</span></div></div>')
    body = f'<div class="pc-app">{rail("mail")}{folders("Inbox")}{msg_list()}{reader()}</div>'
    return browser("compose", body, overlay=comp, title="Reply")


def empty_junk():
    empty = (f'<div style="flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;text-align:center;padding:30px">'
             f'{sym(92)}<h2 class="title" style="font-size:19px;margin:8px 0 0">Nothing in Junk</h2><p class="muted" style="margin:0;max-width:30ch">Messages the spam filter catches land here. Mail older than 30 days is removed.</p></div>')
    body = f'<div class="pc-app">{rail("mail")}{folders("Junk")}{msg_list("Junk", "Empty", empty=empty)}{reader()}</div>'
    toast = (f'<div class="toasts"><div class="toast"><span class="ok">{ic("success")}</span><span>Moved to Archive</span><span class="act">Undo</span>'
             f'<span class="btn icon" style="color:inherit">{ic("close", "i sm")}</span></div></div>')
    return browser("empty-junk", body, overlay=toast, title="Junk")


def settings():
    nav = [("sun", "Appearance", True), ("signature", "Writing", False), ("clock", "Automatic reply", False), ("filter", "Mail filters", False), ("sso", "Connected sign-ins", False)]
    navh = "".join(f'<span class="fd{" on" if on else ""}">{ic(i)}<span>{t}</span></span>' for i, t, on in nav)
    row = lambda t, s, c: (f'<div style="display:flex;gap:24px;align-items:center;padding:18px 0;border-bottom:1px solid var(--pc-color-border-default)">'
                           f'<div style="flex:1"><b style="font-size:15px">{t}</b><p class="help" style="margin-top:3px">{s}</p></div>{c}</div>')
    content = (f'<div class="page-head"><div><div class="crumb">Settings</div><h1>Appearance and writing</h1></div></div><div style="max-width:760px">'
               + row("Theme", "Follows your system unless you choose.", f'<span class="seg"><span>{ic("sun", "i sm")}Light</span><span>{ic("moon", "i sm")}Dark</span><span class="on">{ic("monitor", "i sm")}System</span></span>')
               + row("Writing direction", "New messages start this way. Each message can change it.", '<span class="seg"><span class="on">Auto</span><span>LTR</span><span>RTL</span></span>')
               + row("Message font", "What recipients see if their mail app has it.", f'<span class="field" style="width:230px;justify-content:space-between">Vazirmatn{ic("chevron-down", "i sm")}</span>')
               + f'<div style="padding:18px 0"><b style="font-size:15px">Signature</b><p class="help" style="margin:3px 0 10px">Added under new messages and replies.</p>'
               f'<div class="field" style="align-items:flex-start;padding:12px;min-height:96px;flex-direction:column;gap:2px"><span>Nima Ahmadi · Infrastructure</span><span dir="rtl" style="align-self:stretch">نیما احمدی · زیرساخت</span></div></div>'
               f'<div style="display:flex;gap:8px"><span class="btn ink lg">Save changes</span><span class="btn line lg">Cancel</span></div></div>')
    body = f'<div class="pc-app admin">{rail("settings")}<aside class="anav"><span class="wordmark">{wordmark("#16171B")}</span><span class="fd-label">Settings</span>{navh}</aside><main class="page">{content}</main></div>'
    return browser("settings", body, title="Settings")


def signin(theme="light"):
    dark = theme == "dark"
    panel = (f'<div style="position:relative;background:#2C3036;overflow:hidden;display:flex;flex-direction:column;justify-content:space-between;padding:48px">'
             f'<svg style="position:absolute;inset:0;width:100%;height:100%" viewBox="0 0 620 860" preserveAspectRatio="xMidYMid slice">{contour_svg(620, 860, "#FFFFFF", .13, 1.2)}</svg>'
             f'<div style="position:relative">{wordmark("#FFFFFF").replace("<svg ", "<svg width=210 ")}</div>'
             f'<div style="position:relative;display:flex;align-items:flex-end;gap:28px">{sym(170, "dark")}<p style="color:#E9EAEC;font:500 22px/1.45 var(--pc-font-family-display);margin:0 0 18px;max-width:17ch">Your mail, on your own server.</p></div></div>')
    sso = lambda t, s: f'<span class="btn line lg" style="justify-content:flex-start;gap:12px">{s}Continue with {t}</span>'
    ms = '<svg width="18" height="18" viewBox="0 0 18 18"><rect width="8" height="8" fill="#F25022"/><rect x="10" width="8" height="8" fill="#7FBA00"/><rect y="10" width="8" height="8" fill="#00A4EF"/><rect x="10" y="10" width="8" height="8" fill="#FFB900"/></svg>'
    form = (f'<div style="display:flex;align-items:center;justify-content:center;background:var(--pc-color-background-surface)"><div style="width:400px;display:flex;flex-direction:column;gap:16px">'
            f'<h1 class="title" style="font-size:30px;margin:0">Sign in</h1><p class="muted" style="margin:-6px 0 6px">Use your mailbox address and password.</p>'
            f'<div><label class="label">Mailbox address</label><span class="field focus">{ic("mail", "i sm")}<span dir="ltr">nima@example.ir</span></span></div>'
            f'<div><label class="label">Password</label><span class="field">{ic("lock", "i sm")}<span style="flex:1">••••••••••••••••</span>{ic("eye", "i sm")}</span></div>'
            f'<span class="btn blaze lg" style="width:100%;clip-path:polygon(0 0,calc(100% - 12px) 0,100% 12px,100% 100%,0 100%);border-radius:0 0 0 8px">Sign in{ic("arrow-right", "i sm")}</span>'
            f'<span class="btn line lg">{ic("passkey", "i sm")}Use a passkey</span>'
            f'<div style="display:flex;align-items:center;gap:12px;color:var(--pc-color-text-secondary);font-size:12.5px"><span style="flex:1;height:1px;background:var(--pc-color-border-default)"></span>or<span style="flex:1;height:1px;background:var(--pc-color-border-default)"></span></div>'
            f'{sso("Microsoft Entra", ms)}{sso("Work account", ic("sso", "i sm"))}'
            f'<div style="display:flex;justify-content:space-between;align-items:center;margin-top:18px;font-size:12.5px;color:var(--pc-color-text-secondary)">'
            f'<span style="display:flex;gap:8px;align-items:center"><svg width="14" height="14" viewBox="0 0 512 512">{chartaab()}</svg>A Chartaab product</span>'
            f'<span class="seg" style="transform:scale(.9);transform-origin:right"><span>{ic("sun", "i sm")}</span><span>{ic("moon", "i sm")}</span><span class="on">{ic("monitor", "i sm")}</span></span></div></div></div>')
    body = f'<div class="pc-app" style="grid-template-columns:620px minmax(0,1fr)">{panel}{form}</div>'
    return browser(f"signin-{theme}", body, theme, title="Sign in")


def chartaab():
    s = (ROOT.parent.parent / "Chartaab" / "brand" / "logo" / "chartaab-symbol-plain.svg").read_text(encoding="utf-8")
    return re.sub(r"<title>.*?</title>", "", s.split(">", 1)[1].rsplit("</svg>", 1)[0])


ADMIN_NAV = [("dashboard", "Overview"), ("globe", "Domains and DNS"), ("mailboxes", "Mailboxes"), ("storage", "Storage rules"), ("sso", "Single sign-on"),
             ("key", "API keys"), ("queue", "Delivery queue"), ("api", "API submissions"), ("policy", "Sending policies"), ("approvals", "Message templates"), ("audit", "Audit log")]


def admin(active, content, theme="light", overlay="", title="Administration"):
    ink = "#16171B" if theme == "light" else "#F1F1F3"
    nav = "".join(f'<span class="fd{" on" if t == active else ""}">{ic(i)}<span>{t}</span></span>' for i, t in ADMIN_NAV)
    body = (f'<div class="pc-app admin">{rail("shield", theme)}<aside class="anav"><span class="wordmark">{wordmark(ink)}</span><span class="fd-label">Administration</span>{nav}'
            f'<div class="me">{avatar("N", 4, 32)}<div><b>Nima Ahmadi</b><span>Installation owner</span></div></div></aside><main class="page">{content}</main></div>')
    return body, overlay, title


DNS_STEPS = [("done", "Server address", "A and AAAA records point mail.example.ir at this server.", "ok", "Matches"),
             ("done", "Domain ownership", "The TXT record proves example.ir is yours.", "ok", "Matches"),
             ("done", "Incoming mail", "MX sends mail for example.ir to mail.example.ir.", "ok", "Matches"),
             ("next", "SPF", "Says which servers may send as example.ir.", "wait", "Review"),
             ("todo", "DKIM", "Signs every message so receivers can trust it.", "bad", "Missing"),
             ("todo", "DMARC", "Tells receivers what to do when a check fails.", "bad", "Missing"),
             ("todo", "Reverse DNS", "Set by your hosting provider, not in your zone.", "plain", "Not checked")]


def dns(theme="light"):
    steps = "".join(f'<div class="step{" next" if s == "next" else ""}"><span class="stone">{stone_mark(s, i * 3 + 2)}</span><div><h3>{t}</h3><p>{d}</p></div><span class="badge {b}">{lbl}</span></div>'
                    for i, (s, t, d, b, lbl) in enumerate(DNS_STEPS))
    detail = (f'<div class="card" style="padding:20px 22px;display:flex;flex-direction:column;gap:14px">'
              f'<div style="display:flex;align-items:center;gap:10px"><span class="badge wait">Review</span><h2 class="title" style="font-size:19px;margin:0">Check your SPF policy</h2></div>'
              f'<p style="margin:0;font-size:14.5px;line-height:1.6">Your domain already has an SPF record. It also lets <b>mailer.example</b> send as example.ir. Keep it only if that service sends mail for you.</p>'
              f'<div><span class="label">Found in your zone</span><div class="rec">v=spf1 mx include:_spf.mailer.example ~all</div></div>'
              f'<div><span class="label">Suggested, if only this server sends</span><div class="rec">v=spf1 mx -all<span class="copy">{ic("copy", "i sm")}Copy</span></div>'
              f'<p class="help">Name <span class="mono">example.ir</span> · Type <span class="mono">TXT</span> · Keep one SPF record per name.</p></div>'
              f'<div style="display:flex;gap:8px"><span class="btn ink">I\'ve updated it, check again</span><span class="btn line">Keep the current record</span></div></div>')
    transport = "".join(f'<div style="display:flex;justify-content:space-between;align-items:center;padding:9px 0;border-bottom:1px solid var(--pc-color-border-default);font-size:13.5px"><span>{t}</span><span class="badge {b}">{l}</span></div>'
                        for t, b, l in (("Webmail HTTPS", "ok", "Available"), ("SMTP STARTTLS", "ok", "Available"), ("IMAP TLS", "ok", "Available"), ("Certificate", "wait", "Expires in 12 days")))
    content = (f'<div class="page-head"><div><div class="crumb">Domains and DNS {ic("chevron-right", "i sm")} example.ir</div><h1>DNS setup</h1></div>'
               f'<div class="actions"><span class="btn line">{ic("refresh")}Check DNS and TLS</span></div></div>'
               f'<p class="muted" style="margin:-10px 0 0">3 of 7 records match. Each one that matches adds a stone; the blaze marks the next step.</p>'
               f'<div style="display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);gap:28px;align-items:start">'
               f'<div class="trail">{steps}</div><div style="display:flex;flex-direction:column;gap:18px">{detail}'
               f'<div class="card" style="padding:16px 20px"><b style="font-size:15px">Mail transport</b>{transport}</div></div></div>')
    body, ov, t = admin("Domains and DNS", content, theme)
    return browser(f"dns-{theme}", body, theme, title="DNS setup")


def overview():
    k = 4
    cairn_steps = "".join(f'<div class="step{" next" if i == k else ""}" style="padding:8px 0"><span class="stone">{stone_mark("done" if i < k else ("next" if i == k else "todo"), i * 3 + 2)}</span>'
                          f'<div><h3 style="font-size:14px">{t}</h3></div><span class="badge {b}">{l}</span></div>'
                          for i, (t, b, l) in enumerate((("Mail store and database", "ok", "Ready"), ("Owner account", "ok", "Ready"), ("Domain example.ir", "ok", "Verified"),
                                                         ("Web and mail certificates", "ok", "Ready"), ("DNS records", "wait", "3 of 7"), ("Outbound port 25", "plain", "Not checked"), ("Backups", "bad", "Not set up"))))
    card = lambda t, big, sub, extra="": f'<div class="card" style="padding:18px 20px;display:flex;flex-direction:column;gap:6px"><span class="muted" style="font-size:13px;font-weight:600">{t}</span><b class="title" style="font-size:30px">{big}</b><span class="muted" style="font-size:13px">{sub}</span>{extra}</div>'
    content = (f'<div class="page-head"><div><div class="crumb">Administration</div><h1>Overview</h1></div></div>'
               f'<div style="display:grid;grid-template-columns:minmax(0,1.1fr) minmax(0,1fr);gap:24px;align-items:start">'
               f'<div class="card" style="padding:20px 22px"><div style="display:flex;justify-content:space-between;align-items:baseline"><b class="title" style="font-size:18px">Getting ready to send</b><span class="muted">4 of 7</span></div>'
               f'<p class="muted" style="margin:4px 0 8px;font-size:13.5px">Mail works on this server today. Finish DNS before people outside start writing to you.</p><div class="trail">{cairn_steps}</div>'
               f'<span class="btn ink" style="margin-top:10px">Continue DNS setup{ic("arrow-right", "i sm")}</span></div>'
               f'<div style="display:grid;gap:14px">{card("Delivery queue", "3", "deferred, retrying on their own", "<span class=btn line style=align-self:flex-start;margin-top:6px>Open the queue</span>")}'
               f'{card("Mail API, today", "128", "accepted · 2 failed")}{card("Mailboxes", "24", "on 2 domains · 61 GiB of 200 GiB used")}</div></div>')
    body, ov, t = admin("Overview", content)
    return browser("admin-overview", body, title="Overview")


def mailboxes():
    rows = [("ل", 1, "Leila Rezaei", "leila@example.ir", ("ok", "Active"), 1.2, 5, "Domain administrator"), ("N", 4, "Nima Ahmadi", "nima@example.ir", ("ok", "Active"), 3.9, 5, "Installation owner"),
            ("S", 2, "Sara Karimi", "sara@example.ir", ("wait", "Password change required"), .1, 5, "—"), ("م", 5, "Mehdi Salehi", "mehdi@example.ir", ("ok", "Active"), 2.6, 10, "Mail operator"),
            ("A", 8, "Arash Mohammadi", "arash@example.ir", ("bad", "Suspended"), .8, 5, "—"), ("B", 6, "Billing", "billing@example.ir", ("ok", "Active"), 4.7, 5, "—")]
    tr = "".join(f'<tr><td><span style="display:flex;gap:10px;align-items:center">{avatar(a, s, 30)}<span><b style="font-weight:600">{nm}</b><br><span class="muted" style="font-size:12.5px">{ad}</span></span></span></td>'
                 f'<td><span class="badge {st[0]}">{st[1]}</span></td><td><span style="display:flex;gap:10px;align-items:center"><span class="meter"><i style="width:{u / q * 100:.0f}%{";background:var(--color-status-wait-mark)" if u / q > .9 else ""}"></i></span>'
                 f'<span class="num muted" style="font-size:12.5px">{u:g} of {q} GiB</span></span></td><td class="muted">{role}</td><td style="text-align:end"><span class="btn icon">{ic("more")}</span></td></tr>'
                 for a, s, nm, ad, st, u, q, role in rows)
    menu = (f'<div class="menu" style="position:absolute;right:58px;top:388px;z-index:30"><span class="it">{ic("storage", "i sm")}Change storage limit</span><span class="it">{ic("lock", "i sm")}Reset password</span>'
            f'<span class="it">{ic("mail", "i sm")}Edit aliases</span><span class="it">{ic("shield", "i sm")}Manage roles</span><hr><span class="it danger">{ic("error", "i sm")}Suspend access…</span></div>')
    content = (f'<div class="page-head"><div><div class="crumb">Administration</div><h1>Mailboxes</h1></div><div class="actions"><span class="btn line">{ic("calendar")}Schedule a change</span><span class="btn ink">{ic("add")}Create mailbox</span></div></div>'
               f'<div style="display:flex;gap:10px"><span class="field" style="width:320px;min-height:40px">{ic("search", "i sm")}<span class="ph">Search mailboxes</span></span>'
               f'<span class="seg"><span class="on">All 24</span><span>Active 21</span><span>Suspended 1</span><span>Need attention 2</span></span></div>'
               f'<div class="card" style="overflow:hidden;position:relative"><table class="table"><thead><tr><th>Mailbox</th><th>Status</th><th>Storage</th><th>Role</th><th></th></tr></thead><tbody>{tr}</tbody></table></div>')
    body, ov, t = admin("Mailboxes", content)
    return browser("admin-mailboxes", body, overlay=menu, title="Mailboxes")


def apikey():
    content = (f'<div class="page-head"><div><div class="crumb">Administration</div><h1>API keys</h1></div><div class="actions"><span class="btn ink">{ic("add")}Issue a key</span></div></div>'
               f'<div class="card" style="height:300px"></div>')
    dlg = (f'<div class="scrim"><div class="dialog" style="width:540px"><div class="dialog-head"><h2>Store this key now</h2><span class="btn icon">{ic("close")}</span></div>'
           f'<div class="dialog-body"><p>This is the only time PostCairn shows the secret for <b>Invoices service</b>. Store it in your secret manager; if it is lost, rotate the key.</p>'
           f'<div class="rec" style="font-size:13px;padding:12px">pc_live_EXAMPLE-KEY-SHOWN-ONCE<span class="copy">{ic("copy", "i sm")}Copy</span></div>'
           f'<p class="help">Sends as notifications@example.ir · 12 a minute, 100 a day · expires 23 February 2027</p>'
           f'<label style="display:flex;gap:10px;align-items:center;margin-top:14px;font-weight:600"><span style="width:20px;height:20px;border-radius:5px;background:var(--pc-color-text-primary);color:var(--pc-color-background-surface);display:flex;align-items:center;justify-content:center">{ic("check", "i sm")}</span>I\'ve stored the key</label></div>'
           f'<div class="dialog-foot"><span class="btn ink lg">Done</span></div></div></div>')
    body, ov, t = admin("API keys", content)
    return browser("admin-apikey", body, overlay=dlg, title="API keys")


def queue():
    rows = [("6C1F-02A9", "notifications@example.ir", "hr@partner.example", ("wait", "Deferred"), "3", "in 12 min", "421 Try again later"),
            ("6C1E-FF30", "sara@example.ir", "ops@vendor.example", ("wait", "Deferred"), "5", "in 41 min", "Greylisted"),
            ("6C1E-8810", "billing@example.ir", "accounts@client.example", ("bad", "Failed"), "8", "—", "550 Mailbox unavailable"),
            ("6C1D-4B07", "nima@example.ir", "team@example.org", ("info", "Scheduled"), "0", "now", "")]
    tr = "".join(f'<tr><td class="mono">{q}</td><td>{f}</td><td>{t}</td><td><span class="badge {s[0]}">{s[1]}</span></td><td class="num">{a}</td><td>{nx}</td><td class="muted" style="font-size:12.5px">{why}</td></tr>' for q, f, t, s, a, nx, why in rows)
    content = (f'<div class="page-head"><div><div class="crumb">Administration</div><h1>Delivery queue</h1></div><div class="actions"><span class="btn line">{ic("pause")}Pause delivery</span></div></div>'
               f'<p class="muted" style="margin:-10px 0 0">4 messages waiting. Deferred messages retry on their own; you can retry or cancel one at a time.</p>'
               f'<div class="card" style="overflow:hidden"><table class="table"><thead><tr><th>Queue ID</th><th>From</th><th>To</th><th>Status</th><th>Tries</th><th>Next try</th><th>Last answer</th></tr></thead><tbody>{tr}</tbody></table></div>')
    body, ov, t = admin("Delivery queue", content)
    toast = f'<div class="toasts"><div class="toast"><span class="ok">{ic("success")}</span><span>Retrying 6C1F-02A9 now</span></div></div>'
    return browser("admin-queue", body, overlay=toast, title="Delivery queue")


def phone(content, theme="light"):
    return (f'<div style="width:390px;height:844px;border-radius:46px;padding:12px;background:#0D0E10;box-shadow:0 30px 60px -20px rgba(0,0,0,.45)">'
            f'<div style="width:100%;height:100%;border-radius:36px;overflow:hidden;position:relative;background:var(--pc-color-background-surface);display:flex;flex-direction:column">'
            f'<div style="height:44px;display:flex;align-items:center;justify-content:space-between;padding:0 26px;font:600 14px system-ui">9:41<span>●●●</span></div>{content}</div></div>')


def mobile():
    head = (f'<div style="display:flex;align-items:center;gap:10px;padding:6px 14px 10px">{ic("menu")}<span style="flex:1;display:flex">{wordmark("#16171B").replace("<svg ", "<svg height=20 ")}</span>'
            f'{avatar("N", 4, 30)}</div>')
    rows = "".join(f'<div class="row{" unread" if u else ""}" style="grid-template-columns:36px minmax(0,1fr);padding:10px 14px">{avatar(i, s, 36)}<div class="r1"><span class="who"{" dir=rtl" if fa else ""}>{w}</span><span class="when">{t}</span></div>'
                   f'<div class="subj"{" dir=rtl" if fa else ""}>{sj}</div><div class="snip"{" dir=rtl" if fa else ""}>{sn}</div></div>' for i, s, w, sj, sn, t, u, fa, a in MSGS[:6])
    lst = (f'{head}<div style="padding:0 14px 8px"><h1 class="title" style="font-size:26px;margin:0 0 8px">Inbox</h1><div class="search" style="margin:0">{ic("search")}<span>Search mail</span></div></div>'
           f'<div style="flex:1;overflow:hidden">{rows}</div><span class="compose" style="position:absolute;right:16px;bottom:30px;margin:0;box-shadow:0 10px 24px -8px rgba(0,0,0,.4)">{ic("compose")}Compose</span>')
    rd = (f'<div style="display:flex;align-items:center;gap:4px;padding:4px 8px 8px">{ic("arrow-left")}<span style="flex:1"></span>{ic("archive")}<span style="width:14px"></span>{ic("delete")}<span style="width:14px"></span>{ic("more")}</div>'
          f'<div style="padding:8px 18px;overflow:hidden"><h2 dir="rtl" style="font:700 20px/1.4 var(--pc-font-family-body);margin:0 0 14px">برنامه جلسه هفته آینده</h2>'
          f'<div class="from" style="margin-bottom:16px">{avatar("ل", 1, 38)}<div><b dir="rtl">لیلا رضایی</b><span class="addr">Today, 10:42</span></div></div>'
          f'<div class="body" dir="rtl"><p>سلام نیما،</p><p>زمان جلسه هفته آینده مشخص شد: سه‌شنبه ساعت ۱۰ در اتاق جلسات طبقه دوم. لطفاً اگر پیشنهادی برای دستور جلسه داری، تا چهارشنبه برایم بفرست.</p><p>ممنون،<br>لیلا</p></div>'
          f'<div class="att" style="width:100%"><span class="ft">PDF</span><span><b>November report.pdf</b><small>1.2 MB</small></span></div></div>'
          f'<div style="margin-top:auto;display:flex;gap:8px;padding:12px 14px 28px;border-top:1px solid var(--pc-color-border-default)"><span class="btn line" style="flex:1">{ic("reply")}Reply</span><span class="btn line" style="flex:1">{ic("forward")}Forward</span></div>')
    html = (f'<div style="display:flex;gap:40px;padding:20px;font-family:var(--pc-font-family-body);color:var(--pc-color-text-primary)">{phone(lst)}{phone(rd)}</div>')
    return dict(name="mobile", theme="light", w=900, h=884, html=html)


SCREENS = [inbox("light"), inbox("dark"), compose(), empty_junk(), settings(), signin("light"), signin("dark"), overview(), dns("light"), dns("dark"),
           mailboxes(), apikey(), queue(), mobile()]


def fonts_css(prefix="../../fonts-src/"):
    return (f"@font-face{{font-family:Vazirmatn;src:url('{prefix}Vazirmatn-Variable.ttf') format('truetype');font-weight:100 900}}"
            f"@font-face{{font-family:Alexandria;src:url('{prefix}Alexandria[wght].ttf') format('truetype');font-weight:100 900}}")


def page_html(s):
    bg = "#121316" if s["theme"] == "dark" else "#E9EAED"
    return (f'<!doctype html><html data-theme="{s["theme"]}"><head><meta charset="utf-8"><title>{s["name"]}</title>'
            f'<link rel="stylesheet" href="../../tokens/theme.css"><link rel="stylesheet" href="../../ui/postcairn.css">'
            f'<style>{fonts_css()}html,body{{margin:0;background:{bg}}}#frame{{padding:40px;display:inline-block}}</style></head>'
            f'<body><div id="frame">{s["html"]}</div><script>document.fonts.ready.then(()=>document.body.dataset.ready=1)</script></body></html>')


def main():
    jobs = []
    for s in SCREENS:
        write(f"screens/html/{s['name']}.html", page_html(s))
        jobs.append(dict(html=f"screens/html/{s['name']}.html", png=f"screens/{s['name']}.png", sel="#frame"))
    write("build/jobs/screens.json", json.dumps(jobs, indent=0))
    print(len(SCREENS), "screens")


if __name__ == "__main__":
    main()
