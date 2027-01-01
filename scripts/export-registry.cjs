// Compiles the registry with Hardhat and writes the ABI/bytecode the server uses.
const fs = require('node:fs');
const hre = require('hardhat');
(async () => {
  await hre.run('compile', { quiet: true });
  const { abi, bytecode } = await hre.artifacts.readArtifact('ORBITLifecycleRegistry');
  fs.writeFileSync('server/registryArtifact.json', JSON.stringify({ abi, bytecode }));
})().catch((e) => { console.error(e); process.exit(1); });
