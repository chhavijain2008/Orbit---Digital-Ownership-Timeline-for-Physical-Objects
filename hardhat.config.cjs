require('@nomicfoundation/hardhat-ethers');
const path = require('node:path');
const { subtask } = require('hardhat/config');
const { TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD } = require('hardhat/builtin-tasks/task-names');

// Use the solc npm package already in the project (no compiler download needed).
const solc = require('solc');
const SOLC_VERSION = solc.version().split('+')[0];
subtask(TASK_COMPILE_SOLIDITY_GET_SOLC_BUILD, async () => ({
  compilerPath: path.join(path.dirname(require.resolve('solc/package.json')), 'soljson.js'),
  isSolcJs: true,
  version: SOLC_VERSION,
  longVersion: solc.version(),
}));

module.exports = {
  solidity: { version: SOLC_VERSION, settings: { viaIR: true, optimizer: { enabled: true, runs: 200 }, evmVersion: 'cancun' } },
  paths: { sources: './contracts', tests: './test', artifacts: './.hardhat/artifacts', cache: './.hardhat/cache' },
};
