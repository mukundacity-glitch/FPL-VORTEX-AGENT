import type { DecisionSnapshot, DecisionProjection, LineupPlan } from "./types.js";

/** Deterministic XI+c scorer. No bench/vice EV is fabricated without appearance scenarios. */
export class LineupOptimizer {
  public prepare(snapshot:DecisionSnapshot,projections:readonly DecisionProjection[],gameweek:number):(squadIds:readonly number[])=>LineupPlan {
    const players=new Map(snapshot.players.map(p=>[p.id,p]));
    const points=new Map(projections.map(p=>[p.playerId,p.gameweeks.find(g=>g.gameweek===gameweek)?.expectedPoints]));
    const score=(id:number)=>{const v=points.get(id);if(v===undefined||!Number.isFinite(v))throw new Error(`Missing forecast for player ${id} GW${gameweek}`);return v;};
    const order=(a:number,b:number)=>score(b)-score(a)||a-b;
    return (ids)=>{
      if(ids.length!==15||new Set(ids).size!==15||ids.some(id=>!players.has(id)))throw new Error("Expected 15 unique known players");
      const by=(pos:number)=>ids.filter(id=>players.get(id)!.position===pos).sort(order);
      const g=by(1),d=by(2),m=by(3),f=by(4);if(g.length!==2||d.length!==5||m.length!==5||f.length!==3)throw new Error("Invalid positional structure");
      let best:LineupPlan|undefined;
      for(let nd=3;nd<=5;nd++)for(let nm=2;nm<=5;nm++){
        const nf=10-nd-nm;if(nf<1||nf>3)continue;
        const starters=[g[0]!,...d.slice(0,nd),...m.slice(0,nm),...f.slice(0,nf)];
        const ranked=[...starters].sort(order);const cap=ranked[0]!,vice=ranked[1]!;
        const value=starters.reduce((sum,id)=>sum+score(id),0)+score(cap);
        const bench=[g[1]!,...ids.filter(id=>id!==g[1]&&!starters.includes(id)).sort(order)];
        if(!best||value>best.expectedPoints+1e-9)best={gameweek,starters,bench,captainId:cap,viceCaptainId:vice,expectedPoints:value};
      }
      if(!best)throw new Error("No legal lineup");return best;
    };
  }
  public optimize(snapshot:DecisionSnapshot,squadIds:readonly number[],projections:readonly DecisionProjection[],gameweek:number):LineupPlan{return this.prepare(snapshot,projections,gameweek)(squadIds);}
}
