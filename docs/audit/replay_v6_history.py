"""Retrospective V6 player component benchmark; not a production edition.
Run with the reviewed V6 package on PYTHONPATH and archive from the research ref.
The original rolling experiment needs a private V4.6 notebook and different team inputs.
This independent replay uses prior-only observed team goals and canonical V6 FDR,
so it is not a claim to reproduce the original comparison exactly.
"""
from collections import defaultdict
from datetime import datetime
import gzip, hashlib, json, math, sys
from pathlib import Path
from statistics import mean
from vortex_math import metrics
from score_v6_gw16 import score, index

SOURCE='7d3a8082a5c36184d95fef8acd18a7da857ffd0e819565fa1fd615408f34a129'


def benchmark(raw):
    if hashlib.sha256(raw).hexdigest()!=SOURCE or metrics.VERSION!='6.0.0':
        raise ValueError('Wrong research archive or engine')
    a=json.loads(gzip.decompress(raw)); assert a['through_gameweek']==15
    roster=index(a['bootstrap']['elements'],'id')
    events=index(a['bootstrap']['events'],'id'); teams=index(a['bootstrap']['teams'],'id')
    live={w:index(a['live'][str(w)]['elements'],'id') for w in range(1,16)}
    fixture_groups={w:[f for f in a['fixtures'] if f['event']==w] for w in range(1,16)}
    for w,games in fixture_groups.items():
        assert events[w]['finished'] and events[w]['data_checked']
        assert len(games)==10 and len({f[k] for f in games for k in ('team_h','team_a')})==20
        assert all(f['finished'] and type(f['team_h_score']) is int and type(f['team_a_score']) is int for f in games)
    totals=defaultdict(list); rows=[]
    for w in range(2,16):
        origin=datetime.fromisoformat(events[w]['deadline_time']); prior=[f for g in range(1,w) for f in fixture_groups[g]]
        assert all(datetime.fromisoformat(f['kickoff_time'])<origin for f in prior)
        assert all(datetime.fromisoformat(f['kickoff_time'])>=origin for f in fixture_groups[w])
        # Six-match shrinkage to league venue average estimated only from prior results.
        lg_h=mean(f['team_h_score'] for f in prior); lg_a=mean(f['team_a_score'] for f in prior)
        stats=defaultdict(list)
        for f in prior:
            for side,other,tag in (('h','a','home'),('a','h','away')):
                club=f['team_'+side]; stats[club,tag,'for'].append(f['team_'+side+'_score']); stats[club,tag,'against'].append(f['team_'+other+'_score'])
        def shrunk(club,venue,key,base):
            v=stats[club,venue,key]; return (sum(v)+6*base)/(len(v)+6)
        ctx={}
        for f in fixture_groups[w]:
            h,b=f['team_h'],f['team_a']; lh=shrunk(h,'home','for',lg_h)*shrunk(b,'away','against',lg_h)/max(lg_h,.01); la=shrunk(b,'away','for',lg_a)*shrunk(h,'home','against',lg_a)/max(lg_a,.01)
            odds=metrics.fdr_fixture(max(lh,.01),max(la,.01))
            for side,club,home in [('home',h,True),('away',b,False)]:
                ctx[club]=dict(gameweek=w,team_id=club,fixture_id=f['id'],home=home,attack_fdr=odds['attack_fdr_'+side],clean_sheet_probability=odds[side+'_clean_sheet_probability'])
        eligible=set().union(*(r.keys() for g,r in live.items() if g<w)); fold=defaultdict(list); unmatched=0; gaps=0
        for pid in sorted(eligible):
            if pid not in roster: gaps+=1; continue
            p=roster[pid]; hist=[metrics.observation(live[g][pid],g) for g in range(1,w) if pid in live[g]]
            if not hist or hist[0]['gameweek']+len(hist)!=w or [r['gameweek'] for r in hist]!=list(range(hist[0]['gameweek'],w)):
                gaps+=1; continue
            # End-of-GW15 position/club is a retrospective limitation. Suppress players where prior
            # fixture attribution conflicts with that club; do not inspect target outcomes to choose it.
            observed_fids={x['fixture'] for g in range(1,w) if pid in live[g] for x in live[g][pid]['explain'] if any(s['identifier']=='minutes' and s['value']>0 for s in x['stats'])}
            if any(p['team'] not in (f['team_h'],f['team_a']) for f in prior if f['id'] in observed_fids): gaps+=1; continue
            # Injury data not archived for all origins; explicitly neutral, never current injury field.
            pred=metrics.calculate(player=dict(p,status='a',chance_of_playing_next_round=None),history=hist,team_fixture=ctx[p['team']],gameweek=w)
            if pid not in live[w]: unmatched+=1; continue
            truth=live[w][pid]['stats']; regular=sum(r['minutes'] for r in hist)>=180
            estimates={'v6_xpts':(pred['xpts'],truth['total_points']),'last6_mean_points':(mean(r['total_points'] for r in hist[-6:]),truth['total_points']), 'v6_xmins':(pred['xmins'],truth['minutes']),'last6_mean_minutes':(mean(r['minutes'] for r in hist[-6:]),truth['minutes'])}
            for cohort in ['all']+(['regular_180'] if regular else []):
                for k,pair in estimates.items(): fold[cohort,k].append(pair); totals[cohort,k].append(pair)
        rows.append(dict(gw=w,eligible=len(eligible),missing_prior_or_identity=gaps,missing_actual=unmatched,matched=len(fold['all','v6_xpts']),metrics={f'{c}.{k}':score(v) for (c,k),v in fold.items()}))
    return dict(scope='retrospective, population and fixture slate from GW15 archive; not same test as original V3/V4.6/V6 comparison; no injury snapshots',archive_sha256=SOURCE,engine=metrics.VERSION,issuance='prior-only results and history; end roster is retrospective',folds=rows,summary={f'{c}.{k}':score(v) for (c,k),v in totals.items()})

if __name__=='__main__':
    print(json.dumps(benchmark(Path(sys.argv[1]).read_bytes()),indent=2,allow_nan=False))
