"""Immutable research fixture/player metric DTO from the actual pinned V6 bank.
No locally reconstructed model, missing-field substitutions, or production release.
Usage: PYTHONPATH=<pinned hub> python export_v6_metric_contract.py <pinned hub>
"""
from datetime import datetime
from pathlib import Path
import gzip,json,subprocess,sys
from vortex_math import metrics
ENGINE='441af34f959830d9317bbeaf5141b14411fed2eb'
ARCHIVE='7d3a8082a5c36184d95fef8acd18a7da857ffd0e819565fa1fd615408f34a129'
FORECAST='986586e3bdc2e53d83fa9451ef5e78fac065ee816f487d48d5431bbb762d2ada'
root=Path(sys.argv[1]).resolve();assert subprocess.check_output(['git','-C',str(root),'rev-parse','HEAD'],text=True).strip()==ENGINE and metrics.VERSION=='6.0.0' and Path(metrics.__file__).resolve().is_relative_to(root)
archive=root/'independent_data/archive/latest.json.gz'; source=root/'exports/metrics_current/current-predictions.json.gz';asof=datetime.fromisoformat('2026-12-18T15:55:00Z')
bank=metrics.open_bank(archive,source,archive_sha256=ARCHIVE,forecast_sha256=FORECAST,season='2026-27',gameweek=16,now=asof)
a=json.load(gzip.open(archive));weeks=list(range(16,21));people=a['bootstrap']['elements'];player_rows=[];teams=[]
fixture_keys=('fixture_id','xpts','xmins','expected_goals','expected_assists','appearance_probability','sixty_probability','clean_sheet_probability','appearance_points','goal_points','assist_points','clean_sheet_points','save_points','bonus_points','defcon_points','discipline_points','adjustments_in_xpts')
team_keys=('team_id','fixture_id','gameweek','home','projected_goals','attack_fdr','defence_fdr','overall_fdr','clean_sheet_probability')
for p in people:
    for w in weeks:
        row=bank.player(p['id'],w)
        if row['coverage']=='pending':raise ValueError('Research fixture coverage is pending; no numeric substitution')
        player_rows.append(dict(player_id=p['id'],team_id=p['team'],gameweek=w,coverage=row['coverage'],xpts=row['xpts'],xmins=row['xmins'],expected_goals=row['expected_goals'],expected_assists=row['expected_assists'],fixtures=[{k:f[k] for k in fixture_keys} for f in row['fixtures']]))
for t in a['bootstrap']['teams']:
    for w in weeks:
        for f in bank.team(t['id'],w):
            row={k:f[k] for k in team_keys};row['odds']={k:f['odds'][k] for k in ('home_win_probability','draw_probability','away_win_probability')};teams.append(row)
fixtures=[dict(id=f['id'],gameweek=f['event'],home_team=f['team_h'],away_team=f['team_a']) for f in a['fixtures'] if f['event'] in weeks]
print(json.dumps(dict(scope='historical_v6_research_metrics',engineCommit=ENGINE,archiveSha256=ARCHIVE,forecastSha256=FORECAST,asOf=asof.isoformat(),season='2026-27',weeks=weeks,players=[dict(id=p['id'],team=p['team'],position=p['element_type'],price=p['now_cost']/10) for p in people],fixtures=fixtures,playerWeeks=player_rows,teamFixtures=teams),sort_keys=True,allow_nan=False))
