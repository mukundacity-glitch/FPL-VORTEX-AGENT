"""Independent out-of-selection GW16 score of an immutable pre-deadline V6 edition.

Usage: python score_v6_gw16.py PREDICTIONS.gz PRE_ARCHIVE.gz SETTLED_ARCHIVE.gz
No dependencies or network. No forecast is fitted, and this is NOT a release gate.
"""
import gzip
import hashlib
import json
import math
import sys
from statistics import mean
from datetime import datetime
from pathlib import Path

GW = 16
PINS = (
    'dcab3ad64361f2c07b217ad6dd687bf5d0b1086f68efd30390eef5d644999e80',
    '7d3a8082a5c36184d95fef8acd18a7da857ffd0e819565fa1fd615408f34a129',
    '174ba6017de5b4ced9302c0cbc97baaf8b9538d7199bd2767ef3ee33a971c2bc',
)
ORIGIN_COMMIT = '0e082971ad93f32b4b58216a2d8ce93fb1a29bb7'
ORIGIN_TIME = '2026-12-18T20:55:48Z'  # GitHub commit time verified separately
ACTUAL_COMMIT = 'b5d1c7f2ac6e08d7a887b93b8db164ee4880feaa'


def read(path, digest):
    raw = Path(path).read_bytes()
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError(f'Wrong immutable source hash: {path}')
    return json.loads(gzip.decompress(raw))


def index(rows, key):
    result = {row[key]: row for row in rows}
    if len(rows) != len(result):
        raise ValueError(f'Duplicate {key}')
    return result


def score(pairs):
    if not pairs:
        return None
    errors = [p - a for p, a in pairs]
    return dict(n=len(errors), mae=mean(map(abs, errors)), rmse=math.sqrt(mean(e*e for e in errors)), bias=mean(errors))


def probability(pairs):
    if any(not 0 <= p <= 1 for p, _ in pairs):
        raise ValueError('Invalid probability')
    return dict(n=len(pairs), probability_mean=mean(p for p, _ in pairs), observed_rate=mean(a for _, a in pairs),
                brier=mean((p-a)**2 for p, a in pairs), log_loss=-mean(math.log(max(1e-12, p if a else 1-p)) for p, a in pairs))


def evaluate(pred, pre, actual):
    assert pred['metadata']['gameweek'] == GW and pred['metadata']['version'] == '6.0.0'
    assert pred['metadata']['archive_sha256'] == PINS[1]
    assert pre['through_gameweek'] == GW-1 and actual['through_gameweek'] >= GW
    assert str(GW) not in pre['live']
    event = index(actual['bootstrap']['events'], 'id')[GW]
    assert event['finished'] and event['data_checked']
    assert datetime.fromisoformat(pre['source_snapshot_at']) <= datetime.fromisoformat(ORIGIN_TIME) < datetime.fromisoformat(event['deadline_time'])
    past_fixture = index([f for f in pre['fixtures'] if f['event'] == GW], 'id')
    settled = index([f for f in actual['fixtures'] if f['event'] == GW], 'id')
    assert past_fixture.keys() == settled.keys() and len(settled) == 10
    assert len({f[k] for f in settled.values() for k in ('team_h','team_a')}) == 20
    for fid, fx in settled.items():
        assert fx['finished'] and fx['team_h_score'] is not None and fx['team_a_score'] is not None
        assert all(fx[k] == past_fixture[fid][k] for k in ('team_h','team_a','event','kickoff_time'))
        assert not past_fixture[fid]['finished'] and past_fixture[fid]['team_h_score'] is None
    prior = index(pre['bootstrap']['elements'], 'id')
    final_roster = index(actual['bootstrap']['elements'], 'id')
    outcomes = index(actual['live'][str(GW)]['elements'], 'id')
    history = [index(pre['live'][str(w)]['elements'], 'id') for w in range(1,GW)]
    forecast = index(pred['players'], 'player_id')
    # Predictive eligibility comes only from the original edition. Missing actuals are disclosed, not zero-filled.
    groups = {k:{} for k in ('all_matched','regular_180_minutes')}
    binary = {'appearance':[], 'sixty':[]}
    unmatched = []
    for pid, p in forecast.items():
        if pid not in outcomes or pid not in prior or pid not in final_roster:
            unmatched.append(pid); continue
        assert prior[pid]['code'] == final_roster[pid]['code']
        if p['coverage'] != 'complete' or len(p['fixtures']) != 1:
            raise ValueError('This holdout requires complete single-fixture forecasts')
        fx = p['fixtures'][0]
        assert fx['fixture_id'] in settled and fx['team_id'] == prior[pid]['team'] == p['team_id']
        assert p['team_id'] in (settled[fx['fixture_id']]['team_h'], settled[fx['fixture_id']]['team_a'])
        assert not outcomes[pid]['explain'] or {row['fixture'] for row in outcomes[pid]['explain']} == {fx['fixture_id']}
        hist = [round_[pid]['stats'] for round_ in history if pid in round_]
        assert hist
        last = hist[-6:]
        obs = outcomes[pid]['stats']; pts = obs['total_points']; mins = obs['minutes']
        entries = {'v6_xpts':(p['xpts'],pts),
                   'last6_mean_points':(mean(h['total_points'] for h in last),pts),
                   'v6_xmins':(p['xmins'],mins), 'last6_mean_minutes':(mean(h['minutes'] for h in last),mins)}
        for name in ['all_matched']+(['regular_180_minutes'] if sum(h['minutes'] for h in hist)>=180 else []):
            for metric, pair in entries.items(): groups[name].setdefault(metric,[]).append(pair)
        binary['appearance'].append((fx['appearance_probability'], int(mins>0)))
        binary['sixty'].append((fx['sixty_probability'], int(mins>=60)))
    return dict(scope='one independent settled gameweek; not proof of general superiority or release readiness',
                origin_commit=ORIGIN_COMMIT, origin_time=ORIGIN_TIME, actual_commit=ACTUAL_COMMIT,
                deadline=event['deadline_time'], source_sha256=list(PINS), predicted=len(forecast),
                matched=len(binary['appearance']), unmatched=unmatched,
                actual_only=sorted(outcomes.keys()-forecast.keys()),
                metrics={g:{m:score(pairs) for m,pairs in values.items()} for g,values in groups.items()},
                probability={m:probability(pairs) for m,pairs in binary.items()})


if __name__ == '__main__':
    if len(sys.argv) != 4:
        raise SystemExit(__doc__)
    print(json.dumps(evaluate(*(read(p,h) for p,h in zip(sys.argv[1:],PINS))),indent=2,allow_nan=False))
