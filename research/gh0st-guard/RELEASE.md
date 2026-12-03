# GH0ST Guard on Robinhood

Guard is a native ETH payment vault. Each outgoing payment requires the vault owner's EIP-712 signature and an SLH-DSA-SHA2-128s signature on the same instruction. The contract checks both and enforces the recipient list, spending limits, sequence number and expiry. A sponsor can submit the signed instruction and pay gas.

## Mainnet release

The deployment review creates one public factory on Robinhood Chain (4663). Its constructor deploys the shared SLH-DSA verifier. The deployment sends zero ETH into either contract. Vaults are created separately by their owners, who choose recipients and limits and supply their own second public key.

The public interface is intended for [gh0st.fyi/guard](https://gh0st.fyi/guard/). A deployment receipt and runtime-code checks identify an active installation. Source code or a gas simulation alone does not establish one.

## Before funding a vault

Keep independent backups of both signing keys. The contract fixes the keys, recipients, verifier and spending limits when the vault is created. Losing a key can permanently lock the ETH. Anyone can send native ETH to the vault. ERC-20 tokens sent to its address cannot be paid out. The daily allowance resets at midnight UTC.

Use a wallet that can sign EIP-712 payments as its own address. With this factory the caller becomes the vault owner. Creating a vault through a multisig or a forwarding contract can leave it with an owner that cannot supply the required ECDSA signature.

The contracts and browser signer are experimental. A site or device that controls both signing operations can approve any payment the vault's policy permits. Separation of signing devices and independent verification of the displayed payment details matter for custody.
