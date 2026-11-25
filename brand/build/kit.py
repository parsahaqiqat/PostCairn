"""Manifests for the screens, the UI stylesheet and the fonts. python kit.py"""
from pc import Manifest
from screens import SCREENS

NAMES = {
    "inbox-light": ("Inbox", "A bilingual inbox: the Persian message open right to left, stone avatars, the blaze on unread mail."),
    "inbox-dark": ("Inbox, dark", "Dark mode with the elevation the right way round: canvas darkest, panels above it, dialogs lightest."),
    "compose": ("Replying in Persian", "Recipient chips, direction set to right to left, font, the signature in both scripts; Send is the one orange button."),
    "empty-junk": ("Empty folder and Undo", "An empty folder says what lands there; moving a message offers Undo."),
    "settings": ("Settings", "Account settings on their own page: appearance, writing, automatic reply, filters, connected sign-ins."),
    "signin-light": ("Sign in", "One step: address, password, passkey and single sign-on, on the trail-map panel."),
    "signin-dark": ("Sign in, dark", "The sign-in page in dark mode."),
    "admin-overview": ("Administration overview", "Readiness as a cairn: one stone per thing that is ready, the blaze on what to do next."),
    "dns-light": ("DNS setup", "The trail: a stone for each record that matches, the blaze on the next step, the record to fix and how."),
    "dns-dark": ("DNS setup, dark", "The trail in dark mode."),
    "admin-mailboxes": ("Mailboxes", "A Status column, storage meters, and one menu per row instead of five buttons."),
    "admin-apikey": ("A new API key", "Shown once, with Copy, the limits that apply, and a check that it was stored."),
    "admin-queue": ("Delivery queue", "Plain statuses, the last answer from the receiving server, and when the next try is."),
    "mobile": ("Phone", "The inbox and a Persian message at 390 px."),
}


def main():
    m = Manifest("kit")
    for s in SCREENS:
        t, d = NAMES[s["name"]]
        m.add("screens", f"screens/{s['name']}.png", s["name"], t, d, ["screen"])
    m.add("ui-kit", "ui/postcairn.css", "postcairn-css", "postcairn.css", "The components the screens are built from, on theme.css. Plain CSS: lift rules into app.css.", ["css"])
    m.add("ui-kit", "ui-inventory.md", "ui-inventory", "UI inventory and audit", "Every current screen and state, the status vocabulary, and 40 UX problems with file and line.", ["audit"])
    for f, name, desc in [("Vazirmatn-Variable.ttf", "Vazirmatn, variable", "The interface and mail: Persian and English in one face."),
                          ("Alexandria[wght].ttf", "Alexandria, variable", "Titles, as in Chartaab.")]:
        m.add("fonts", f"fonts-src/{f}", f.split("[")[0].lower(), name, desc + " SIL Open Font License.", ["font"])
    m.save()


if __name__ == "__main__":
    main()
