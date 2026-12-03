"""
Expected results for the prop-rules parity test, from the reference Python simulator.

    python scripts/parity/run_prop_firms.py --prop-firms path/to/prop_firms.py

Reads scripts/parity/scenarios.json, generates the trade streams (seeded, so they are the
same every run), runs each scenario x stream through prop_firms.simulate() and writes
apps/web/test/fixtures/prop-parity.json. The fixture holds only synthetic trades and the
simulator's totals, so it can be committed; prop_firms.py itself is not part of this repo.

The TypeScript test (apps/web/test/propParity.test.ts) replays the same trades bar by bar
through FundedGym's engine and compares the totals.
"""
from __future__ import annotations

import argparse
import datetime as dt
import importlib.util
import json
import random
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def load_prop_firms(path: Path):
    spec = importlib.util.spec_from_file_location("prop_firms", path)
    mod = importlib.util.module_from_spec(spec)
    sys.modules["prop_firms"] = mod  # dataclasses resolve their module by name
    spec.loader.exec_module(mod)
    return mod


def make_streams(cfg: dict) -> list[list[dict]]:
    """Synthetic 1-contract NQ trades: whole ticks ($5), never exactly $0."""
    rng = random.Random(cfg["seed"])
    start = dt.date.fromisoformat(cfg["start"])
    streams = []
    for k in range(cfg["count"]):
        p_win = 0.40 + 0.02 * k  # from a losing stream to a clearly winning one
        trades = []
        day = start
        made = 0
        while made < cfg["days"]:
            if day.weekday() < 5:
                made += 1
                for _ in range(rng.choice([0, 1, 1, 2, 2, 3])):
                    if rng.random() < p_win:
                        base = rng.choices([875, 600, 400, 2000], [0.4, 0.3, 0.2, 0.1])[0]
                    else:
                        base = rng.choices([-500, -300, -1200], [0.6, 0.25, 0.15])[0]
                    pnl = base + 5 * rng.randint(-6, 6)
                    if pnl == 0:
                        pnl = 5
                    trades.append({"date": day.isoformat(), "pnl": pnl})
            day += dt.timedelta(days=1)
        streams.append(trades)
    return streams


def to_config(pf, s: dict):
    mode = {"intraday": pf.DrawdownMode.TRAILING_TRADE, "eod": pf.DrawdownMode.TRAILING_EOD, "static": pf.DrawdownMode.STATIC}[s["drawdown"]]
    ev, fu = s["eval"], s["funded"]
    modes = {m for m in (ev["dllMode"], fu["dllMode"]) if m != "none"}
    if len(modes) > 1:
        raise ValueError(f"{s['id']}: prop_firms.py has one DLL mode for both phases")
    dll_mode = modes.pop() if modes else "none"
    caps = s["payout"]["caps"]
    return pf.PropFirmConfig(
        name=s["id"],
        account_size=50_000.0,
        eval_fee=float(s["evalFee"]),
        venue="futures",
        activation_fee=float(s["activationFee"]),
        # A straight-to-funded plan has no evaluation phase at all.
        phase_targets=() if s.get("noEval") else (float(s["target"]),),
        phase_min_days=() if s.get("noEval") else (int(s["minDays"]),),
        dll_scale_pct=fu.get("dllScalePct"),
        dll_scale_after=fu.get("dllScaleAfter"),
        payout_min_cycle_profit=tuple(float(g) for g in s["payout"].get("minCycleProfit") or ()),
        eval_consistency_pct=ev["consistency"],
        eval_expiry_days=s["evalExpiryDays"],
        max_drawdown=float(s["maxDrawdown"]),
        drawdown_mode=mode,
        trail_stops_at=s["trailStopsAt"],
        daily_loss_limit=ev["dll"],
        funded_daily_loss_limit=fu["dll"] if fu["dll"] != ev["dll"] else None,
        daily_loss_is_lockout=dll_mode in ("lockout", "lockout-cut"),
        daily_loss_cuts_trade=dll_mode == "lockout-cut",
        funded_consistency_pct=fu["consistency"],
        profit_split=float(s["payout"]["split"]),
        payout_qualifying_days=int(s["payout"]["qualifyingDays"]),
        payout_min_day_profit=float(s["payout"]["minDayProfit"]),
        payout_min_amount=float(s["payout"]["minAmount"]),
        payout_caps=tuple(float(c) for c in caps) if len(caps) > 1 else (),
        payout_max_amount=float(caps[0]) if len(caps) == 1 else None,
        safety_net=float(s["payout"]["safetyNet"]),
        max_payouts=s["payout"]["maxPayouts"],
        payout_max_pct_of_profit=s["payout"].get("maxPctOfProfit"),
        # Topstep: a payout sets the MLL to the starting balance (prop_firms: lock at trail_stops_at).
        payout_locks_floor=bool(s["payout"].get("payoutLocksFloor")),
    )


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--prop-firms", required=True, type=Path)
    ap.add_argument("--out", type=Path, default=ROOT / "apps/web/test/fixtures/prop-parity.json")
    args = ap.parse_args()
    pf = load_prop_firms(args.prop_firms)
    import pandas as pd

    spec = json.loads((ROOT / "scripts/parity/scenarios.json").read_text())
    streams = make_streams(spec["streams"])
    expected: dict[str, list[dict]] = {}
    for s in spec["scenarios"]:
        cfg = to_config(pf, s)
        rows = []
        for trades in streams:
            df = pd.DataFrame(
                {
                    "date": [t["date"] for t in trades],
                    "pnl_dollars": [float(t["pnl"]) for t in trades],
                    "entry_time": range(len(trades)),
                }
            )
            r = pf.simulate(df, cfg)
            rows.append(
                {
                    "evals": r.evals_bought,
                    "passed": r.evals_passed,
                    "fundedFailed": r.accounts_blown,
                    "payouts": r.payouts_taken,
                    "fees": round(r.total_fees_paid, 2),
                    "paid": round(r.total_withdrawals, 2),
                    "failReasons": r.fail_reasons,
                }
            )
        expected[s["id"]] = rows
        print(f"{s['id']:24s} " + "  ".join(f"{x['evals']}/{x['passed']}/{x['payouts']}" for x in rows))
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps({"generatedBy": "scripts/parity/run_prop_firms.py", "streams": streams, "expected": expected}, indent=1))
    print(f"wrote {args.out}")


if __name__ == "__main__":
    main()
