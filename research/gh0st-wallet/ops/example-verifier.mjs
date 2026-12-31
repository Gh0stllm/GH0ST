import {paymentDigest} from '../core/payment.mjs';
import {slh_dsa_sha2_128s as slh} from '@noble/post-quantum/slh-dsa.js';
import {getBytes} from 'ethers';
export function checkExample(example, changed) {
  const payment={...example.payment};
  if(changed)payment.amount=(BigInt(payment.amount)*2n).toString();
  const digest=paymentDigest(payment);
  return {digest,valid:slh.verify(getBytes(example.signature),getBytes(digest),getBytes(example.publicKey))};
}
