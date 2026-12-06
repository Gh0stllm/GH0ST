package fyi.gh0st.wallet;

import java.math.BigDecimal;
import java.math.BigInteger;

final class SwapAmounts {
    static final int[] PRESETS={25,50,75,100};

    static BigInteger part(BigInteger balance,int percent){
        Payment.check(balance.signum()>=0&&(percent==25||percent==50||percent==75||percent==100),"Choose a balance shortcut.");
        return balance.multiply(BigInteger.valueOf(percent)).divide(BigInteger.valueOf(100));
    }
    static String decimal(BigInteger units,int decimals){
        return new BigDecimal(units,decimals).stripTrailingZeros().toPlainString();
    }
    static String input(String text){
        String amount=text.trim();
        return amount.startsWith(".")?"0"+amount:amount;
    }
    private SwapAmounts(){}
}
