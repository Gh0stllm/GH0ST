package fyi.gh0st.wallet;

import android.view.View;
import android.widget.*;
import java.util.*;

/** Read-only address portfolio. Its discovery, paging and displayed account are independent of signing state. */
final class PortfolioScreen {
    private final WalletActivity a;
    private final String owner;
    private PortfolioData feed;
    private PortfolioData.Section section=PortfolioData.Section.TOKENS;
    private final Set<String> prior=new HashSet<>();
    private final LinkedHashMap<Integer,PortfolioData.Page> pages=new LinkedHashMap<>();
    private int next=1;
    private final static String SOURCES="Your public address is sent to Robinscanner to find transfers and to Robinhood RPC to read balances.";
    private PortfolioScreen(WalletActivity a,String address){this.a=a;owner=Payment.address(address);}
    static void open(WalletActivity a,String address){
        if(address==null||address.trim().isEmpty()){
            a.layout("portfolio","Robinhood portfolio");
            a.ui.hint(SOURCES);
            EditText field=a.field("Public Robinhood address","");
            a.btn("View portfolio",true,()->open(a,field.getText().toString().trim()));a.nav("Wallet");return;
        }
        PortfolioScreen screen=new PortfolioScreen(a,address);
        screen.load();
    }
    private void load(){
        final int page=next;
        PortfolioData.Page cached=pages.get(page);
        if(cached!=null){render(page,cached);return;}
        a.layout("portfolio","Robinhood portfolio");
        a.ui.line(a.page,"Account",owner);a.ui.hint(SOURCES);
        a.job("Looking up "+section.title.toLowerCase(Locale.ROOT)+"…",()->{
            if(feed==null)feed=new PortfolioData(owner);
            return feed.read(section,page,new HashSet<>(prior));
        },result->{
            prior.addAll(result.examined);pages.put(page,result);
            if(pages.size()>8)pages.remove(pages.keySet().iterator().next());
            render(page,result);
        },error->{
            a.layout("portfolio","Robinhood portfolio");a.ui.line(a.page,"Account",owner);
            a.ui.note("Couldn’t load "+section.title.toLowerCase(Locale.ROOT),error.getMessage()==null?"The network request failed.":error.getMessage());
            controls();a.btn("Retry page",true,this::load);a.btn("Refresh portfolio",false,()->open(a,owner));a.nav("Wallet");
        });
    }
    private void controls(){
        Spinner menu=new Spinner(a);
        PortfolioData.Section[] sections=PortfolioData.Section.values();
        String[] titles=new String[sections.length];for(int i=0;i<titles.length;i++)titles[i]=sections[i].title;
        ArrayAdapter<String> choices=new ArrayAdapter<>(a,android.R.layout.simple_spinner_dropdown_item,titles);
        menu.setAdapter(choices);menu.setSelection(section.ordinal());menu.setContentDescription("Portfolio category");menu.setMinimumHeight(a.ui.dp(48));a.page.addView(menu);
        menu.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener(){
            public void onNothingSelected(AdapterView<?> parent){}
            public void onItemSelected(AdapterView<?> parent,View view,int position,long id){
                if(sections[position]==section)return;
                section=sections[position];next=1;prior.clear();pages.clear();load();
            }
        });
    }
    private void render(int page,PortfolioData.Page result){
        a.layout("portfolio","Robinhood portfolio");
        a.ui.line(a.page,"Account",owner);
        a.ui.line(a.page,"Snapshot","Block "+feed.chain.block+"  ·  Page "+page);
        controls();
        if(section==PortfolioData.Section.DEFI)a.ui.hint(WalletNetwork.choose("Directly held Uniswap V3 positions and Morpho USDG vault shares. Shares may also appear under Tokens.","Directly held Uniswap V3 positions."));
        else if(section.history())a.ui.hint(section==PortfolioData.Section.TXS?
            "Explorer-indexed incoming and outgoing transactions. Internal ETH movements are outside this feed. Choose a token history for transfer events.":
            "Explorer-indexed token movements. Contract addresses identify the asset. Display names and amounts are reported by the index.");
        else a.ui.hint("Transfers reveal candidate assets. The wallet checks ownership or balances on Robinhood at the snapshot block. Older pages can reveal additional holdings.");
        if(!result.warning.isEmpty())a.ui.note("Partial discovery",result.warning);
        if(result.rows.isEmpty())a.ui.hint(result.unavailable>0?"No entries to display from the successful reads on this page.":"No matching entries on this page.");
        for(PortfolioData.Row row:result.rows){
            a.ui.heading(row.title);
            a.ui.line(a.page,section.history()?"Activity":"Holding",row.value);
            TextView detail=a.ui.type(row.detail,13,WalletUi.QUIET,false);detail.setTextIsSelectable(true);a.page.addView(detail);
        }
        if(result.unavailable>0)a.ui.hint(result.unavailable+" entries couldn’t be verified or decoded on this page.");
        if(pages.containsKey(page-1))a.btn("Previous page",false,()->{next=page-1;load();});
        if(result.more&&page*PortfolioData.PAGE_SIZE<10000)a.btn("Load next page",true,()->{next=page+1;load();});
        else if(result.more)a.ui.hint("The explorer’s 10,000-record window has been reached.");
        a.btn("Refresh portfolio",false,()->open(a,owner));a.btn("Look up another address",false,()->open(a,""));
        a.ui.hint(SOURCES);a.nav("Wallet");
    }
}
