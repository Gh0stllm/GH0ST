package fyi.gh0st.wallet;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/** Robinhood Chain 4663. Exact contract provenance is recorded in reports/0.7.1. */
final class SwapTokens {
    static final String NATIVE="native:ETH";
    static final class Asset {
        final String ticker,name,address,origin;
        Asset(String ticker,String name,String address,String origin){
            this.ticker=ticker;this.name=name;this.address=address;this.origin=origin;
        }
        String label(){return name.equals(ticker)?ticker:ticker+" · "+name;}
    }
    static final List<Asset> ALL=WalletNetwork.ethereum?Collections.unmodifiableList(Arrays.asList(
        new Asset("ETH","Ether",NATIVE,"Ethereum mainnet"),
        new Asset("WETH","Wrapped Ether",DexRouter.WETH,"Ethereum mainnet"),
        new Asset("USDC","USD Coin",DexRouter.USDG,"Ethereum mainnet"),
        new Asset("USDT","Tether USD","0xdac17f958d2ee523a2206206994597c13d831ec7","Ethereum mainnet"),
        new Asset("WBTC","Wrapped Bitcoin","0x2260fac5e5542a773aa44fbcfedf7c193bc2c599","Ethereum mainnet")
    )):Collections.unmodifiableList(Arrays.asList(
        new Asset("ETH","Ether",NATIVE,"Native currency"),
        new Asset("WETH","Wrapped Ether","0x0Bd7D308f8E1639FAb988df18A8011f41EAcAD73","Robinhood core token"),
        new Asset("USDG","Global Dollar","0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168","Robinhood core token"),
        new Asset("USDC","USD Coin","0x80e0e24718dbFcad49ECAA6F1e6C89A190586cA8","Bridged from Ethereum"),
        new Asset("USDT","Tether USD","0xE246BC49b0598d7Cd9f0eAD48B885034f1254380","Bridged from Ethereum"),
        new Asset("WBTC","Wrapped BTC","0x6bac06600D220Ac5Ac281AD1f504D2Cf0F90F6e6","Bridged from Ethereum"),
        new Asset("TSLA","Tesla","0x322F0929c4625eD5bAd873c95208D54E1c003b2d","Robinhood stock token"),
        new Asset("NVDA","NVIDIA","0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC","Robinhood stock token"),
        new Asset("AAPL","Apple","0xaF3D76f1834A1d425780943C99Ea8A608f8a93f9","Robinhood stock token"),
        new Asset("MSFT","Microsoft","0xe93237C50D904957Cf27E7B1133b510C669c2e74","Robinhood stock token"),
        new Asset("AMZN","Amazon","0x12f190a9F9d7D37a250758b26824B97CE941bF54","Robinhood stock token"),
        new Asset("GOOGL","Alphabet Class A","0x2e0847E8910a9732eB3fb1bb4b70a580ADAD4FE3","Robinhood stock token"),
        new Asset("META","Meta Platforms","0xc0D6457C16Cc70d6790Dd43521C899C87ce02f35","Robinhood stock token"),
        new Asset("SPY","SPDR S&P 500 ETF Trust","0x117cc2133c37B721F49dE2A7a74833232B3B4C0C","Robinhood stock token"),
        new Asset("GH0ST","GH0ST","0x2eb2849cDE7957b86d0dFD4B59e450a9F9D15559","GH0ST project token")
    ));
    static Asset find(String address){
        for(Asset asset:ALL)if(asset.address.equalsIgnoreCase(address))return asset;
        return null;
    }
    static boolean reserved(String symbol){
        for(Asset asset:ALL)if(asset.ticker.equalsIgnoreCase(symbol))return true;
        return false;
    }
    private SwapTokens(){}
}
