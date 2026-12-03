import assert from 'node:assert/strict';
import test from 'node:test';
import {reviewedOwnerMint} from '../owner-mint.mjs';
import {projectToken} from './project-token.mjs';

test('an independently named OpenZeppelin token with an initial supply fits the reviewed role handoff',()=>{
  const code='0x'+projectToken().evm.deployedBytecode.object;
  assert.equal(reviewedOwnerMint(code),true);
  const changedCode='0x00'+code.slice(4);
  assert.equal(reviewedOwnerMint(changedCode),false);
  assert.equal(reviewedOwnerMint(code.slice(0,-8)+'00110034'),false);
});

test('a project with another owner-only operation needs review',()=>{
  const extra='function retire(uint256 amount) external onlyOwner { _burn(msg.sender,amount); }';
  assert.equal(reviewedOwnerMint('0x'+projectToken(extra).evm.deployedBytecode.object),false);
});
