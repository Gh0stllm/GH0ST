package fyi.gh0st.wallet;

/** Selected once during application startup. Each network has a dedicated Android process. */
final class WalletNetwork {
    static boolean ethereum;
    static int id(){return ethereum?1:4663;}
    static String hex(){return ethereum?"0x1":"0x1237";}
    static String choose(String robinhood,String mainnet){return ethereum?mainnet:robinhood;}
    static String storage(String key){return ethereum?"ethereum."+key:key;}
    static String label(String value){
        return ethereum?value.replace("Robinhood Chain","Ethereum mainnet").replace("Robinhood","Ethereum").replace("4663","1"):value;
    }
}
