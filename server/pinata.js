// Private document backup on IPFS. Files are AES-256-GCM encrypted before they leave ORBIT.
// Keep the encryption key server-side; never expose it through VITE_ variables.
import crypto from 'node:crypto';

const PINATA_ENDPOINT = 'https://api.pinata.cloud/pinning/pinFileToIPFS';
const gatewayBase = (process.env.PINATA_GATEWAY_URL || 'https://gateway.pinata.cloud/ipfs').replace(/\/$/, '');

function readEncryptionKey() {
  const raw = String(process.env.ORBIT_DOCUMENT_ENCRYPTION_KEY || '').trim();
  if (!/^[a-f0-9]{64}$/i.test(raw)) return null;
  return Buffer.from(raw, 'hex');
}

export function createPinata() {
  const jwt = String(process.env.PINATA_JWT || '').trim();
  const encryptionKey = readEncryptionKey();
  const configured = Boolean(jwt && encryptionKey);

  return {
    configured,
    async pinPrivateFile(buffer, { name, mime, passportId, recordType }) {
      if (!configured) return null;
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey, iv);
      const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
      const authTag = cipher.getAuthTag();
      const form = new FormData();
      form.append('file', new Blob([encrypted], { type: 'application/octet-stream' }), `${name}.orbit.enc`);
      form.append('pinataMetadata', JSON.stringify({
        name: `ORBIT-${passportId}-${name}`,
        keyvalues: { application: 'ORBIT', passportId, recordType, encrypted: 'AES-256-GCM' },
      }));
      const response = await fetch(PINATA_ENDPOINT, {
        method: 'POST',
        headers: { Authorization: `Bearer ${jwt}` },
        body: form,
        signal: AbortSignal.timeout(45000),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.IpfsHash) {
        const detail = result.error?.details || result.error || result.message || `HTTP ${response.status}`;
        throw new Error(`Pinata upload failed: ${String(detail).slice(0, 240)}`);
      }
      return {
        cid: result.IpfsHash,
        gatewayUrl: `${gatewayBase}/${result.IpfsHash}`,
        encrypted: true,
        iv: iv.toString('hex'),
        authTag: authTag.toString('hex'),
        algorithm: 'aes-256-gcm',
      };
    },
    async retrievePrivateFile(file) {
      if (!configured || !file?.ipfs?.cid || !file.ipfs.iv || !file.ipfs.authTag) return null;
      const response = await fetch(`${gatewayBase}/${encodeURIComponent(file.ipfs.cid)}`, {
        signal: AbortSignal.timeout(30000),
      });
      if (!response.ok) throw new Error(`IPFS retrieval failed (${response.status}).`);
      const encrypted = Buffer.from(await response.arrayBuffer());
      const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey, Buffer.from(file.ipfs.iv, 'hex'));
      decipher.setAuthTag(Buffer.from(file.ipfs.authTag, 'hex'));
      return Buffer.concat([decipher.update(encrypted), decipher.final()]);
    },
  };
}
