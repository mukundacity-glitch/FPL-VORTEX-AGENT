"""Export the verified historical V6 candidate, without a new model or release activation.
Requires PYTHONPATH pointing to MY-FPL-DATA's pinned research checkout.
Usage: export_v6_research.py /path/to/MY-FPL-DATA > research-edition.json
"""
from datetime import datetime
from pathlib import Path
import gzip, json, subprocess, sys
from vortex_math import metrics

ENGINE='441af34f959830d9317bbeaf5141b14411fed2eb'
ARCHIVE='7d3a8082a5c36184d95fef8acd18a7da857ffd0e819565fa1fd615408f34a129'
FORECAST='986586e3bdc2e53d83fa9451ef5e78fac065ee816f487d48d5431bbb762d2ada'
root=Path(sys.argv[1]).resolve()
if subprocess.check_output(['git','-C',str(root),'rev-parse','HEAD'],text=True).strip()!=ENGINE or metrics.VERSION!='6.0.0':raise ValueError('Wrong V6 source commit')
if not Path(metrics.__file__).resolve().is_relative_to(root):raise ValueError('Imported engine is not the pinned checkout')
archive=root/'independent_data/archive/latest.json.gz'; source=root/'exports/metrics_current/current-predictions.json.gz'
as_of=datetime.fromisoformat('2026-12-18T15:55:00Z')
bank=metrics.open_bank(archive,source,archive_sha256=ARCHIVE,forecast_sha256=FORECAST,season='2026-27',gameweek=16,now=as_of)
roster=json.load(gzip.open(archive))['bootstrap']['elements']; players=[]; projections=[]
for p in roster:
    rows=[bank.player(p['id'],w) for w in range(16,21)]
    if any(r['coverage']=='pending' or r['xpts'] is None for r in rows):raise ValueError('Pending forecast: do not invent xPts')
    players.append(dict(id=p['id'],teamId=p['team'],position=p['element_type'],price=p['now_cost']/10))
    projections.append(dict(playerId=p['id'],gameweeks=[dict(gameweek=r['gameweek'],expectedPoints=r['xpts'],coverage=r['coverage']) for r in rows]))
print(json.dumps(dict(scope='historical_v6_research_only',engineCommit=ENGINE,archiveSha256=ARCHIVE,forecastSha256=FORECAST,season='2026-27',asOf=as_of.isoformat(),startGameweek=16,throughGameweek=20,players=players,projections=projections),sort_keys=True,allow_nan=False))
