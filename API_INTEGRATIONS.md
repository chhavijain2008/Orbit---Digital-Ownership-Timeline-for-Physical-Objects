# ORBIT API integrations

## Added in this update

### Alchemy Sepolia RPC
- Set `ALCHEMY_SEPOLIA_RPC_URL` to your Alchemy Sepolia HTTPS endpoint.
- The lifecycle passport server uses `LIFECYCLE_RPC_URL` first, then `ALCHEMY_SEPOLIA_RPC_URL`, then `SEPOLIA_RPC_URL`.
- Set `VITE_SEPOLIA_RPC_URL` to a restricted Alchemy Sepolia endpoint if you also want the browser wallet/read provider to use Alchemy. Browser-exposed keys are public; restrict them in Alchemy.
- Existing MetaMask signing and ethers.js code are preserved.

### Pinata / IPFS encrypted evidence backup
1. Create a Pinata JWT and set `PINATA_JWT`.
2. Generate a 32-byte encryption key: `node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"`.
3. Set the output as `ORBIT_DOCUMENT_ENCRYPTION_KEY`. Keep it server-side and back it up securely. Never use a `VITE_` prefix.
4. Optionally set `PINATA_GATEWAY_URL` to your Pinata dedicated gateway base URL, ending in `/ipfs`.

When both the JWT and valid 64-character hex encryption key are configured, newly attached invoice/repair evidence is encrypted with AES-256-GCM and uploaded to Pinata. ORBIT continues keeping the original in its private local data directory for fast authenticated downloads and integrity checks. If the local copy is unavailable, the authenticated download route retrieves the encrypted IPFS object and decrypts it server-side. Existing records are not migrated automatically.

IPFS CIDs point to ciphertext, not plaintext. The encryption key and per-file IV/authentication tag are stored only in ORBIT's private passport data. Losing the encryption key makes IPFS backups unrecoverable. Do not expose the key or JWT to frontend code.

## Health checks
`GET /api/health` now reports `alchemyConfigured` and `pinataConfigured` booleans. `/api/passports/config` reports `ipfsConfigured`. These flags indicate environment configuration, not proof that a remote provider is reachable; actual uploads and RPC calls verify connectivity.

## Notes
- No additional npm packages are required; the implementation uses Node's built-in `fetch`, `FormData`, `Blob` and `crypto`.
- The existing Firebase, MetaMask, Sepolia contracts, TinyFish and Gemini integrations are unchanged.
- Alchemy is an RPC endpoint, not a separate wallet or signer. The lifecycle signer remains server-side in `LIFECYCLE_PRIVATE_KEY`.
