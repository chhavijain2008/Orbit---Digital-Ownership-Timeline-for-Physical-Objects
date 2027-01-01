const { ethers } = require('hardhat');
const { expect } = require('chai');

const h = (s) => ethers.id(s);
const T = { NONE: 0, INVOICE: 1, REPAIR: 2, CONDITION: 3, OWNERSHIP: 4, RESEARCH: 5 };

describe('ORBITLifecycleRegistry', () => {
  let c, admin, other;
  const reverts = async (p, name) => {
    try { await p; } catch (e) { expect(String(e.message)).to.include(name); return; }
    expect.fail(`expected ${name}`);
  };
  beforeEach(async () => {
    [admin, other] = await ethers.getSigners();
    c = await (await ethers.getContractFactory('ORBITLifecycleRegistry')).deploy();
    await c.registerProduct(h('p1'), h('identity'));
  });

  it('registers once', async () => {
    expect((await c.getProductDetails(h('p1'))).identityHash).to.equal(h('identity'));
    await reverts(c.registerProduct(h('p1'), h('other')), 'AlreadyRegistered');
    await reverts(c.registerProduct(h('p2'), ethers.ZeroHash), 'EmptyValue');
  });
  it('appends, chains and verifies records', async () => {
    await c.addRecord(h('p1'), h('r1'), T.REPAIR, h('a'));
    await c.addRecord(h('p1'), h('r2'), T.REPAIR, h('b'));
    expect(await c.getProductHistory(h('p1'))).to.deep.equal([h('r1'), h('r2')]);
    expect((await c.getRecord(h('r2'))).previousId).to.equal(h('r1'));
    expect(await c.verifyRecord(h('p1'), h('r1'), h('a'))).to.equal(true);
    expect(await c.verifyRecord(h('p1'), h('r1'), h('changed'))).to.equal(false);
    expect(await c.verifyRecord(h('p2'), h('r1'), h('a'))).to.equal(false);
  });
  it('never overwrites and validates input', async () => {
    await c.addRecord(h('p1'), h('r1'), T.INVOICE, h('a'));
    await reverts(c.addRecord(h('p1'), h('r1'), T.INVOICE, h('b')), 'AlreadyRegistered');
    await reverts(c.addRecord(h('nope'), h('r9'), T.INVOICE, h('a')), 'UnknownProduct');
    await reverts(c.addRecord(h('p1'), h('r9'), T.NONE, h('a')), 'InvalidRecordType');
  });
  it('records ownership transfers', async () => {
    const tx = await c.addOwnershipTransfer(h('p1'), h('o1'), h('a'));
    const names = (await tx.wait()).logs.map((l) => c.interface.parseLog(l).name);
    expect(names).to.deep.equal(['RecordAdded', 'OwnershipTransferred']);
    expect((await c.getRecord(h('o1'))).actor).to.equal(admin.address);
  });
  it('enforces access control', async () => {
    await reverts(c.connect(other).registerProduct(h('p3'), h('x')), 'NotAuthorized');
    await reverts(c.connect(other).addRecord(h('p1'), h('r5'), T.REPAIR, h('x')), 'NotAuthorized');
    await reverts(c.connect(other).setRegistrar(other.address, true), 'OwnableUnauthorizedAccount');
    await c.setRegistrar(other.address, true);
    await reverts(c.connect(other).addRecord(h('p1'), h('r5'), T.REPAIR, h('x')), 'NotAuthorized');
  });
});
