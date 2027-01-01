import fs from 'fs';
import path from 'path';
import solc from 'solc';

const contracts = [
  { file: 'ORBITPassport.sol', name: 'ORBITPassport', artifact: 'ORBITPassportArtifact.json' },
  { file: 'ORBITRecoveryEscrow.sol', name: 'ORBITRecoveryEscrow', artifact: 'ORBITRecoveryEscrowArtifact.json' },
  { file: 'ORBITReputationSBT.sol', name: 'ORBITReputationSBT', artifact: 'ORBITReputationSBTArtifact.json' },
  { file: 'ORBITMultiSigVault.sol', name: 'ORBITMultiSigVault', artifact: 'ORBITMultiSigVaultArtifact.json' },
];

const sources: Record<string, { content: string }> = {};
for (const c of contracts) {
  const fullPath = path.resolve(process.cwd(), 'contracts', c.file);
  sources[c.file] = { content: fs.readFileSync(fullPath, 'utf8') };
}

function findImports(importPath: string) {
  try {
    if (importPath.startsWith('@openzeppelin/')) {
      const fullPath = path.resolve(process.cwd(), 'node_modules', importPath);
      if (fs.existsSync(fullPath)) {
        return { contents: fs.readFileSync(fullPath, 'utf8') };
      }
    }
    const localPath = path.resolve(process.cwd(), 'contracts', importPath);
    if (fs.existsSync(localPath)) {
      return { contents: fs.readFileSync(localPath, 'utf8') };
    }
    return { error: 'File not found: ' + importPath };
  } catch (err: any) {
    return { error: err.message };
  }
}

const input = {
  language: 'Solidity',
  sources,
  settings: {
    optimizer: {
      enabled: true,
      runs: 200,
    },
    outputSelection: {
      '*': {
        '*': ['abi', 'evm.bytecode'],
      },
    },
  },
};

console.log('Compiling ORBIT smart contracts with OpenZeppelin...');
const output = JSON.parse(solc.compile(JSON.stringify(input), { import: findImports }));

if (output.errors) {
  let hasFatal = false;
  for (const error of output.errors) {
    console.log(error.formattedMessage);
    if (error.severity === 'error') hasFatal = true;
  }
  if (hasFatal) {
    process.exit(1);
  }
}

const outDir = path.resolve(process.cwd(), 'src/blockchain');
if (!fs.existsSync(outDir)) {
  fs.mkdirSync(outDir, { recursive: true });
}

for (const c of contracts) {
  const compiled = output.contracts[c.file][c.name];
  fs.writeFileSync(
    path.resolve(outDir, c.artifact),
    JSON.stringify({ abi: compiled.abi, bytecode: compiled.evm.bytecode.object }, null, 2)
  );
  console.log(`Saved ${c.name} artifact (${c.artifact}): ${compiled.abi.length} entries`);
}

console.log('All 4 ORBIT smart contracts successfully compiled!');

