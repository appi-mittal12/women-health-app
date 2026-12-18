"""Date calculators used by /api/calc. The phone app runs the same maths offline."""
import datetime as dt
D = dt.date.fromisoformat

def period_dates(last, cycle=28, length=5, count=6):
    start = D(last)
    out = []
    for i in range(1, count + 1):
        s = start + dt.timedelta(days=cycle * i)
        out.append({"start": s.isoformat(), "end": (s + dt.timedelta(days=length - 1)).isoformat()})
    return out

def ovulation(last, cycle=28):
    nxt = D(last) + dt.timedelta(days=cycle)
    ov = nxt - dt.timedelta(days=14)
    return {"ovulation": ov.isoformat(), "from": (ov - dt.timedelta(days=5)).isoformat(),
            "to": (ov + dt.timedelta(days=1)).isoformat()}

def due_date(lmp, cycle=28):
    return (D(lmp) + dt.timedelta(days=280 + (cycle - 28))).isoformat()
