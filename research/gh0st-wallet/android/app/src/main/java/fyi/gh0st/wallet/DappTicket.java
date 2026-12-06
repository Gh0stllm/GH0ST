package fyi.gh0st.wallet;

/** A foreground request belongs to its original document or WalletConnect session. */
final class DappTicket {
    interface Reply{ boolean valid();void success(String hash);void error(int code,String reason); }
    final String origin;final boolean browser;private final Reply reply;
    private volatile boolean open=true;
    DappTicket(String origin,boolean browser,Reply reply){this.origin=origin;this.browser=browser;this.reply=reply;}
    boolean valid(){return open&&reply.valid();}
    void success(String hash){if(open){open=false;if(reply.valid())reply.success(hash);else reply.error(4100,"Connection changed. Check Activity for the submitted transaction.");}}
    void error(int code,String reason){if(open){open=false;reply.error(code,reason);}}
}
