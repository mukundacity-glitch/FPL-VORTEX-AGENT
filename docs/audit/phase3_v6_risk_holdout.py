"""Independent GW16 scoring of V6 marginal-risk research candidates.
Inputs: immutable provisional forecast, the actual predeadline history archive,
and the separately settled archive. Uses MY-FPL-DATA's pinned candidate code.
This is a retrospective candidate replay, not a prospectively issued joint risk model.
"""
from collections import defaultdict, Counter
from datetime import datetime
import gzip, hashlib, json, math, sys
from pathlib import Path
from statistics import mean
from random import Random
from vortex_math import metrics
from vortex_math._core.points_risk import _historical_weights, _condition
from score_v6_gw16 import read, PINS, ORIGIN_TIME, ORIGIN_COMMIT, ACTUAL_COMMIT

ENGINE='441af34f959830d9317bbeaf5141b14411fed2eb'
GW=16


def binary(pairs):
    if not pairs:return None
    if any(not 0<=p<=1 or y not in (0,1) for p,y in pairs):raise ValueError('Invalid binary probability')
    buckets=defaultdict(list)
    for p,y in pairs:buckets[min(9,int(p*10))].append((p,y))
    bins=[dict(range=[i/10,(i+1)/10],n=len(b),p=mean(x for x,_ in b),observed=mean(y for _,y in b)) for i,b in sorted(buckets.items())]
    return dict(n=len(pairs),forecast_mean=mean(p for p,_ in pairs),observed=mean(y for _,y in pairs),brier=mean((p-y)**2 for p,y in pairs),log_loss=-mean(math.log(max(1e-12,p if y else 1-p)) for p,y in pairs),ece=sum(b['n']*abs(b['p']-b['observed']) for b in bins)/len(pairs),bins=bins)


def pmf_score(pmf,actual):
    if not pmf or any(type(k)!=int or not math.isfinite(v) or v<0 for k,v in pmf.items()) or abs(sum(pmf.values())-1)>1e-8:raise ValueError('Bad PMF')
    cdf=0; errors=[]
    for x in range(min(min(pmf),actual),max(max(pmf),actual)):
        cdf+=pmf.get(x,0);errors.append((cdf-int(actual<=x))**2)
    def q(level):
        acc=0
        for x,p in sorted(pmf.items()):
            acc+=p
            if acc>=level:return x
        return max(pmf)
    return sum(errors),-math.log(max(1e-12,pmf.get(actual,0))),int(q(.1)<=actual<=q(.9)),sum(k*v for k,v in pmf.items())-actual


def pmf_summary(rows):
    if not rows:return None
    return dict(n=len(rows),crps=mean(r[0] for r in rows),log_loss=mean(r[1] for r in rows),inclusive_80_interval_coverage=mean(r[2] for r in rows),mean_bias=mean(r[3] for r in rows))


def idx(rows,key):
    result={r[key]:r for r in rows}
    if len(result)!=len(rows):raise ValueError('Duplicate identity: '+key)
    return result


def main(pred,pre,actual):
    if metrics.VERSION!='6.0.0' or pre['through_gameweek']!=15 or str(GW) in pre['live'] or actual['through_gameweek']<GW:raise ValueError('Wrong cutoff/engine')
    deadline=idx(actual['bootstrap']['events'],'id')[GW]['deadline_time'];assert datetime.fromisoformat(pre['source_snapshot_at'])<=datetime.fromisoformat(ORIGIN_TIME)<datetime.fromisoformat(deadline)
    assert pred['metadata']['archive_sha256']==PINS[1] and pred['metadata']['gameweek']==GW
    fixture_pre=idx([f for f in pre['fixtures'] if f['event']==GW],'id');fixture_settled=idx([f for f in actual['fixtures'] if f['event']==GW],'id');assert len(fixture_pre)==len(fixture_settled)==10 and fixture_pre.keys()==fixture_settled.keys()
    assert idx(actual['bootstrap']['events'],'id')[GW]['data_checked'] is True
    for fid,f in fixture_settled.items():
        assert f['finished'] and not fixture_pre[fid]['finished'] and fixture_pre[fid]['team_h_score'] is None
        assert all(f[k]==fixture_pre[fid][k] for k in ('team_h','team_a','kickoff_time','event'))
    # Prior source was captured before the original V6 forecast; never fit on GW16.
    history=defaultdict(list)
    for w in range(1,GW):
        assert idx(pre['bootstrap']['events'],'id')[w]['data_checked']
        fs=[f for f in pre['fixtures'] if f['event']==w]
        assert len(fs)==10 and len({f[k] for f in fs for k in ('team_h','team_a')})==20 and all(f['finished'] and datetime.fromisoformat(f['kickoff_time'])<datetime.fromisoformat(pre['source_snapshot_at']) for f in fs)
        for pid,p in idx(pre['live'][str(w)]['elements'],'id').items():
            s=p['stats'];assert type(s['starts'])==int and 0<=s['starts']<=1 and type(s['minutes'])==int and 0<=s['minutes']<=90 and type(s['total_points'])==int
            history[pid].append((w,s))
    cohort={pid:rows for pid,rows in history.items() if any(s['minutes']>0 for _,s in rows)}
    prior=[s for rows in cohort.values() for _,s in rows];prior_prob=mean(s['starts'] for s in prior)
    predictions=idx(pred['players'],'player_id');actuals=idx(actual['live'][str(GW)]['elements'],'id');pre_roster=idx(pre['bootstrap']['elements'],'id');end_roster=idx(actual['bootstrap']['elements'],'id')
    for pid in predictions.keys()&actuals.keys():assert pre_roster[pid]['code']==end_roster[pid]['code']
    tails=metrics.candidate_haul_probabilities(cohort,GW,single_fixture_round=True)
    pmfs=metrics.candidate_points_distributions(cohort,GW,single_fixture_round=True)
    weights=_historical_weights(cohort,GW)
    # Read the hub's supported candidate; audit fixed-tail mean feasibility with its exact internal calculation,
    # not independently fitted consumer probabilities. Infeasible outputs stay unavailable.
    bins=defaultdict(list);dist=defaultdict(list);unavailable=[];missing=[];fixture_brier=defaultdict(list);coherence=Counter()
    for pid in sorted(predictions):
        if pid not in actuals:missing.append(pid);continue
        p=predictions[pid];s=actuals[pid]['stats'];assert p['coverage']=='complete' and len(p['fixtures'])==1
        row=p['fixtures'][0];fid=row['fixture_id'];assert fid in fixture_settled and p['team_id']==pre_roster[pid]['team'] and p['team_id'] in (fixture_settled[fid]['team_h'],fixture_settled[fid]['team_a'])
        assert not actuals[pid]['explain'] or {r['fixture'] for r in actuals[pid]['explain']}=={fid}
        app=row['appearance_probability'];sixty=row['sixty_probability'];xm=row['xmins'];coherence['archived_rows']+=1
        if not 0<=sixty<=app<=1:coherence['invalid_archived_event_order']+=1
        if not app+59*sixty-1e-8<=xm<=59*app+31*sixty+1e-8:coherence['archived_minutes_probability_infeasible']+=1
        bins['archived_appearance'].append((app,int(s['minutes']>0)));bins['archived_60plus'].append((sixty,int(s['minutes']>=60)))
        if pid not in cohort:continue
        h=cohort[pid]; observed=int(s['starts']>=1)
        cand=metrics.candidate_start_probability([(w,bool(x['starts'])) for w,x in h],target_gameweek=GW,prior_probability=prior_prob)
        # fixed previous empirical prior/half-life from hub research (not selected on target week)
        weights_start=[2**(-(GW-1-w)/4) for w,_ in h];old=(6*prior_prob+sum(a*x['starts'] for a,(_,x) in zip(weights_start,h)))/(6+sum(weights_start))
        coherence['start_candidate_rows']+=1
        if cand>app+1e-8:coherence['candidate_start_exceeds_archived_appearance']+=1
        bins['start_candidate'].append((cand,observed));bins['start_empirical'].append((old,observed));bins['start_pooled'].append((prior_prob,observed));fixture_brier[fid].append((cand-observed)**2-(old-observed)**2)
        for k in (10,15):
            actual=int(s['total_points']>=k);bins[f'haul_{k}_candidate'].append((tails[pid][f'haul_{k}_probability'],actual));bins[f'haul_{k}_prior_only'].append((mean(x['total_points']>=k for x in prior),actual))
        u=pmfs[pid]['pmf'];truth=s['total_points'];dist['unconditioned_all'].append(pmf_score(u,truth))
        t=tails[pid];masses={0:1-t['haul_10_probability'],10:t['haul_10_probability']-t['haul_15_probability'],15:t['haul_15_probability']}
        try:q=_condition(weights[pid],masses,p['xpts'])
        except ValueError as exc:unavailable.append(dict(player_id=pid,reason=str(exc),xpts=p['xpts']));continue
        assert abs(sum(k*v for k,v in q.items())-p['xpts'])<1e-8
        dist['conditioned_feasible'].append(pmf_score(q,truth));dist['unconditioned_same_subset'].append(pmf_score(u,truth));
    blocks=list(fixture_brier.values());rng=Random(20261224);boot=[]
    for _ in range(4000):
        sample=rng.choices(blocks,k=len(blocks));boot.append(sum(sum(x) for x in sample)/sum(len(x) for x in sample))
    boot.sort()
    eo=pre.get('eo',{});
    return dict(scope='one settled GW16 out-of-selection replay; candidate risk code evaluated retrospectively; no prospective joint calibration',engine_commit=ENGINE,archived_origin=ORIGIN_COMMIT,settled_commit=ACTUAL_COMMIT,deadline=deadline,source_sha256=PINS,all_forecast_players=len(predictions),prior_appeared_cohort=len(cohort),missing_actual=missing,binary={k:binary(v) for k,v in bins.items()},pmf={k:pmf_summary(v) for k,v in dist.items()},incompatible_canonical_mean_count=len(unavailable),incompatible_canonical_mean=unavailable,start_paired_brier_delta_fixture_bootstrap=dict(blocks=len(blocks),replicates=len(boot),lower=boot[100],upper=boot[3899],scope='illustrative within-GW, not across-season confidence'),rank_evidence=dict(available_eo_sample=eo.get('sample_size'),eo_gw=eo.get('gameweek'),rank_range=eo.get('rank_range'),label=eo.get('label'),rank_target_10k_calibration='unavailable: previous GW top-50 sample is not target-rank joint scenario data'),marginal_coherence=dict(coherence),production_activation=False)

if __name__=='__main__':
    if len(sys.argv)!=4:raise SystemExit('Provide pinned forecast, prior archive, settled archive')
    print(json.dumps(main(*(read(p,h) for p,h in zip(sys.argv[1:],PINS))),indent=2,allow_nan=False))
