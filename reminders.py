"""Daily SMS reminder job. Run every hour from a scheduler (cron, Render Cron Job).

Sends one short, generic SMS to users who opted in, at their chosen hour (India time),
only if they have not logged a meal today. The text never mentions health details.
"""
import json
import sqlite3
from datetime import datetime, timedelta, timezone

from app import DB_PATH, send_sms

IST = timezone(timedelta(hours=5, minutes=30))


def run(now=None):
    now = now or datetime.now(IST)
    today = now.strftime("%Y-%m-%d")
    con = sqlite3.connect(DB_PATH)
    con.row_factory = sqlite3.Row
    users = con.execute(
        "SELECT id,phone FROM users WHERE reminders=1 AND reminder_hour=? AND IFNULL(last_reminder,'')<>?",
        (now.hour, today),
    ).fetchall()
    sent = 0
    for u in users:
        logged = False
        for r in con.execute("SELECT body FROM docs WHERE user_id=? AND id LIKE 'm_%'", (u["id"],)):
            if json.loads(r["body"]).get("date") == today:
                logged = True
                break
        if logged:
            continue
        if send_sms(u["phone"], "Thali: a quick moment to log today's plate. Open Thali to add it."):
            con.execute("UPDATE users SET last_reminder=? WHERE id=?", (today, u["id"]))
            con.commit()
            sent += 1
    con.close()
    return sent


if __name__ == "__main__":
    print("reminders sent:", run())
