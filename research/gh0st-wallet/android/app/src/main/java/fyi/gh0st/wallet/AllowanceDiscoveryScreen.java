package fyi.gh0st.wallet;

import android.content.Context;
import android.content.SharedPreferences;
import android.widget.EditText;
import org.json.JSONObject;

final class AllowanceDiscoveryScreen {
    private final WalletActivity a;
    private final TradeScreen trades;
    private final AllowanceDiscovery search=new AllowanceDiscovery();
    private final SharedPreferences prefs;
    private final String owner,creationHash;
    private AllowanceDiscovery.State state;
    private boolean bySpender;
    private int offset;

    private AllowanceDiscoveryScreen(WalletActivity a,TradeScreen trades,String owner,String creation){
        this.a=a;this.trades=trades;this.owner=Payment.address(owner);creationHash=creation;
        prefs=a.getSharedPreferences(WalletNetwork.storage("gh0st_approval_history_4663"),Context.MODE_PRIVATE);
    }
    static void open(WalletActivity a,TradeScreen trades,String owner,String creation){
        new AllowanceDiscoveryScreen(a,trades,owner,creation).scan(null);
    }
    private void scan(Long target){
        a.job("Finding Robinhood approval events…",()->{
            String saved=prefs.getString(owner,"");
            AllowanceDiscovery.State previous;
            try{previous=AllowanceDiscovery.State.decode(owner,saved);}catch(Exception invalid){previous=new AllowanceDiscovery.State(owner);}
            AllowanceDiscovery.State next=search.scan(previous,target,creationHash);
            Payment.check(prefs.edit().putString(owner,next.encode()).commit(),"Could not save the scan. Try again.");
            return next;
        },next->{state=next;offset=0;page();});
    }
    private void page(){
        a.job("Checking current spending limits…",()->search.verify(state,bySpender,offset),this::show);
    }
    private void show(AllowanceDiscovery.Page p){
        a.layout("allowance-discovery","Discovered approvals");
        a.ui.line(a.page,"Wallet",owner);
        a.ui.line(a.page,"Token and spender pairs",String.valueOf(state.pairs.size()));
        a.ui.line(a.page,"Limits checked at block",String.valueOf(p.block));
        if(state.reset)a.ui.hint("A previously scanned block changed. Cached pairs were cleared and the search restarted.");
        if(!state.notice.isEmpty())a.ui.hint(state.notice);
        if(state.pairs.isEmpty())a.ui.hint("No ERC-20 grants found in the checked history.");
        else{
            a.btn(bySpender?"Group by token":"Group by spender",false,()->{bySpender=!bySpender;offset=0;page();});
            String previous="";
            for(AllowanceDiscovery.Grant grant:p.rows){
                AllowanceDiscovery.Pair pair=grant.pair;
                String group=bySpender?pair.spender:pair.token;
                if(!previous.equals(group)){
                    a.ui.line(a.page,bySpender?"Spender":"Token",group);previous=group;
                }
                a.ui.line(a.page,bySpender?"Token":"Spender",bySpender?pair.token:pair.spender);
                if(grant.limit==null)a.ui.hint("This contract’s current ERC-20 limit could not be verified.");
                else{
                    a.ui.line(a.page,"Remaining allowance",grant.allowance());
                    a.ui.line(a.page,"Spendable from current balance",grant.amount(grant.limit.min(grant.balance)));
                }
                a.btn("Inspect spending limit",false,()->trades.loadAllowance(owner,pair.token,pair.spender));
            }
            if(offset>0)a.btn("Previous pairs",false,()->{offset=Math.max(0,offset-AllowanceDiscovery.VISIBLE);page();});
            if(offset+p.rows.size()<state.pairs.size())a.btn("More pairs",false,()->{offset+=AllowanceDiscovery.VISIBLE;page();});
        }
        a.ui.heading("History coverage");
        a.ui.hint(state.coverage());
        if(state.indexTip>=0){
            String ix=state.indexEnd?"All returned address-index pages checked":state.indexPage>10000/AllowanceDiscovery.INDEX_PAGE?
                "Explorer page limit reached":"Address-index pages checked: "+(state.indexPage-1);
            a.ui.hint(ix+" through block "+state.indexTip+". Direct indexed approval calls are checked against Robinhood receipts.");
        }
        a.btn(state.complete()&&state.indexEnd?"Refresh approvals":"Continue discovery",true,()->scan(null));
        if(!state.complete()){
            EditText end=a.field("Search an older block","");
            a.btn("Scan back from this block",false,()->{
                String n=end.getText().toString().trim();
                Payment.check(n.matches("0|[1-9][0-9]{0,14}"),"Enter a Robinhood block number.");
                scan(Long.parseLong(n));
            });
        }
        a.nav("Explore");
    }
}
