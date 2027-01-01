# ORBIT Lifecycle Passport

## Run it
```
npm install
npm run demo        # local chain + contract + app on http://localhost:3000 (no wallet, no faucet)
npm test            # end-to-end, contract and existing tests
```
Put `TINYFISH_API_KEY` in `.env` to enable research. Phone QR scanning: set `PUBLIC_BASE_URL=http://<your-laptop-ip>:3000`.

### Public testnet (Sepolia, matching the existing wallet code; Amoy also works)
1. `.env`: `LIFECYCLE_RPC_URL`, `LIFECYCLE_PRIVATE_KEY` (a throwaway, funded test wallet).
2. `npm run registry:deploy`, copy the printed `LIFECYCLE_CONTRACT_ADDRESS` into `.env`.
3. `npm run dev`.

## Demo script
1. Open a product → **Blockchain Passport & QR** → Register (new registrations do this automatically).
2. Add the invoice. 3. Run research. 4. Add a repair. 5. Create a transfer code.
6. Scan the QR / open its link in another browser, enter the code, accept.
7. On the local chain, press **Demo: alter this record**: the mismatch warning appears. **Restore** undoes it.

## Architecture
- Off-chain: `.orbit-data/` (JSON database + documents). Never served by the web server.
- On-chain: `contracts/ORBITLifecycleRegistry.sol`: ids and SHA-256 fingerprints, append-only.
- Each fingerprint covers a canonical (sorted-key) JSON plus file hashes and a random salt.
- Verification recomputes from stored data and file bytes and compares with the contract; deleted records are detected too.
- The existing ERC-721, escrow, reputation and multisig contracts are untouched. No new token.
- Design references to cite: W3C Verifiable Credentials, GS1 Digital Link. Neither is implemented; no standards compliance is claimed.

## Trust model and limits (tell judges)
- A match means "unchanged since registration", not authentic or true. Nothing is manufacturer-confirmed.
- The server signs transactions and recomputes hashes, so users trust the server for that. The chain shows if stored data later differs.
- Owner access = a key kept in the owner's browser (or a signed-in wallet). Lose it and there is no recovery.
- Anyone can register a product they do not own; first registration of an ORBIT object wins.
- File storage is a single-server JSON database: back up `.orbit-data/`, and use a real database before production.
- The local chain resets on restart, so each `npm run demo` starts an empty passport database.
- Sales made through the existing Transfer/Marketplace screens do not move passport ownership; use the passport tab.
- The older app screens keep their own data in the browser/Firestore and are not covered by this verification.
